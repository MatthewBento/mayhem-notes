"use strict";

const { fetchLivePayload } = require("./liveClient");
const { findClientAuth, readRegion, readGameflow, readChampSelect, readRankedStats, lcuRequest } = require("./lcu");
const { interpretLiveData } = require("../shared/liveClient");
const { interpretRoster, interpretChampSelectRoster, emptyRoster, lcuPlayers } = require("../shared/roster");
const { regionFromLocale } = require("../shared/region");
const { parseRankedStats } = require("../shared/ranks");
const { isHiddenPlayer } = require("../shared/profiles");
const { detectGameMode, champSelectSnapshot } = require("../shared/gameMode");
const { ROLE_TO_OPGG } = require("../shared/buildParser");
const { loadExternalBuild, loadLookups, championFromNumeric, championFromId } = require("./externalBuilds");
const { applyRunes, applySpells, addItemSet, buildItemSet } = require("./lcuWriter");

function createLiveMatch(options = {}) {
  const ranksByPuuid = {};
  let matchKey = "";
  let region = "";
  let catalog = options.catalog || { champions: [] };
  let lastAutoKey = "";
  let championBuild = null;
  let clientConnected = false;
  let champSelect = null;
  let modeInfo = detectGameMode({});

  function setCatalog(next) {
    catalog = next || catalog;
  }

  function resetMatch(nextKey) {
    if (nextKey === matchKey) return;
    matchKey = nextKey;
    lastAutoKey = "";
    for (const key of Object.keys(ranksByPuuid)) delete ranksByPuuid[key];
  }

  function requestFor(auth) {
    return (method, apiPath, body) => lcuRequest(auth, method, apiPath, body);
  }

  async function refreshRanks(auth, session) {
    const players = lcuPlayers(session);
    const jobs = [];
    for (const player of players) {
      const puuid = player && player.puuid;
      if (!puuid || ranksByPuuid[puuid]) continue;
      if (isHiddenPlayer({ ...player, requirePuuid: false }) && !player.summonerName && !player.gameName && !player.riotId) {
        continue;
      }
      jobs.push(
        readRankedStats(auth, puuid).then((payload) => {
          ranksByPuuid[puuid] = payload ? parseRankedStats(payload) : { solo: "—", flex: "—", soloTier: "", flexTier: "" };
        }),
      );
    }
    if (jobs.length) await Promise.all(jobs);
  }

  function catalogChamp(championId, championName) {
    const rows = (catalog && catalog.champions) || [];
    return (
      rows.find((row) => row.championId === championId) ||
      rows.find((row) => row.name && row.name.en === championName) ||
      null
    );
  }

  function mayhemBuildFor(championId, championName) {
    const funIndex = typeof options.getFunIndex === "function" ? options.getFunIndex() : options.funIndex;
    if (!funIndex) return null;
    const champ =
      (funIndex.champions || []).find((row) => row.championId === championId || row.name === championName) || null;
    const builds = ((champ && champ.buildIds) || []).map((id) => funIndex.byId[id]).filter(Boolean);
    const build = builds[0] || null;
    const page = typeof options.getChampionPage === "function" ? options.getChampionPage() : null;
    if (build) {
      return {
        ok: true,
        mode: "mayhem",
        championId: build.championId || championId,
        championName: build.champion || championName,
        source: ((build.sources || [])[0] && build.sources[0].site) || "arammayhem.com",
        sourceLabel: build.sourceLabel || "arammayhem.com",
        sourceUrl: build.sourceUrl || "https://arammayhem.com/",
        title: build.title || "",
        whyItWorks: build.whyItWorks || "",
        runes: null,
        spells: [],
        items: {
          starter: [],
          boots: [],
          core: (build.items || []).map((item) => ({
            id: Number(item.gameItemId) || 0,
            name: item.name || "",
            icon: "",
            gameItemId: item.gameItemId || "",
          })),
          situational: [],
        },
        funBuildId: build.id,
        skills: [],
        skillOrder: (page && page.skills && page.skills.order) || "",
        allowRunes: false,
        allowSpells: false,
        message: "",
      };
    }
    if (page && page.championId === championId && page.build) {
      return {
        ok: true,
        mode: "mayhem",
        championId,
        championName,
        source: "arammayhem.com",
        sourceLabel: "arammayhem.com",
        sourceUrl: page.url || `https://arammayhem.com/build/${(catalogChamp(championId) || {}).slug || ""}/`,
        runes: null,
        spells: [],
        items: {
          starter: [],
          boots: [],
          core: (page.build.items || []).map((name) => ({ id: 0, name, icon: "" })),
          situational: [],
        },
        skills: [],
        skillOrder: (page.skills && page.skills.order) || "",
        allowRunes: false,
        allowSpells: false,
        message: "",
      };
    }
    return {
      ok: false,
      mode: "mayhem",
      championId,
      championName,
      source: "arammayhem.com",
      sourceLabel: "arammayhem.com",
      sourceUrl: `https://arammayhem.com/build/${((catalogChamp(championId) || {}).slug || String(championId || "").toLowerCase())}/`,
      runes: null,
      spells: [],
      items: { starter: [], boots: [], core: [], situational: [] },
      allowRunes: false,
      allowSpells: false,
      message: "No verified fun build is listed for this champion.",
    };
  }

  async function resolveChampionBuild(live, snapshot, mode) {
    const lookups = options.userDataDir ? await loadLookups(options.userDataDir) : { champsByNumeric: {}, champsById: {} };
    let championId = "";
    let championName = "";
    let numericId = 0;
    if (snapshot && snapshot.championNumericId) {
      numericId = snapshot.championNumericId;
      const mapped = championFromNumeric(numericId) || (lookups.champsByNumeric && lookups.champsByNumeric[numericId]);
      championId = (mapped && mapped.championId) || "";
      championName = (mapped && mapped.name) || "";
    }
    if (!championId && live && live.championName) {
      const row = catalogChamp("", live.championName) || catalogChamp(live.championName, live.championName);
      championId = (row && row.championId) || live.championName.replace(/[^A-Za-z0-9]/g, "");
      championName = (row && row.name && row.name.en) || live.championName;
      const mapped = championFromId(championId);
      numericId = (mapped && mapped.numericId) || numericId;
    }
    if (!championId && !numericId) {
      championBuild = null;
      return null;
    }
    if (mode.buildMode === "mayhem") {
      championBuild = mayhemBuildFor(championId, championName);
      return championBuild;
    }
    if (mode.buildMode !== "sr" && mode.buildMode !== "aram") {
      championBuild = null;
      return null;
    }
    const role = snapshot && snapshot.assignedPosition ? ROLE_TO_OPGG[snapshot.assignedPosition] || "" : "";
    const loaded = await loadExternalBuild(options.userDataDir, {
      championId,
      championName,
      numericId,
      slug: ((catalogChamp(championId) || {}).slug || championId || "").toLowerCase(),
      mode: mode.buildMode,
      role,
    });
    championBuild = {
      ...loaded,
      mode: mode.modeKey,
      allowRunes: Boolean(loaded && loaded.runes),
      allowSpells: Boolean(loaded && loaded.spells && loaded.spells.length === 2),
      locked: Boolean(snapshot && snapshot.locked),
      champSelect: Boolean(snapshot),
    };
    return championBuild;
  }

  async function maybeAutoApply(auth, snapshot, settings) {
    if (!auth || !championBuild || !championBuild.ok) return;
    const key = `${championBuild.championId}-${championBuild.mode}-${(championBuild.runes && championBuild.runes.selectedPerkIds.join(".")) || ""}`;
    if (key === lastAutoKey) return;
    const request = requestFor(auth);
    let wrote = false;
    if (settings && settings.autoImportRunes && championBuild.allowRunes && championBuild.runes) {
      try {
        await applyRunes(request, championBuild.runes, { championName: championBuild.championName });
        wrote = true;
      } catch (_error) {
        /* leave the page as-is */
      }
    }
    if (
      settings &&
      settings.autoImportSpells &&
      snapshot &&
      !snapshot.locked &&
      championBuild.allowSpells &&
      championBuild.spells.length === 2
    ) {
      try {
        await applySpells(
          request,
          { spell1Id: championBuild.spells[0].id, spell2Id: championBuild.spells[1].id },
          { locked: snapshot.locked },
        );
        wrote = true;
      } catch (_error) {
        /* non-fatal */
      }
    }
    if (settings && settings.autoAddItemSets && championBuild.items) {
      try {
        const mapped = championFromId(championBuild.championId);
        await addItemSet(request, {
          userDataDir: options.userDataDir,
          itemSet: buildItemSet({
            champId: (mapped && mapped.numericId) || championBuild.numericId,
            modeKey: championBuild.mode,
            funBuildId: championBuild.funBuildId,
            title: `Mayhem Notes: ${championBuild.championName} (${modeInfo.label}) - ${championBuild.sourceLabel}`,
            map: modeInfo.isSr ? "SR" : modeInfo.buildMode === "aram" || modeInfo.isMayhem ? "HA" : "any",
            items: {
              starter: (championBuild.items.starter || []).map((item) => item.id).filter(Boolean),
              boots: (championBuild.items.boots || []).map((item) => item.id).filter(Boolean),
              core: (championBuild.items.core || []).map((item) => item.id || item.gameItemId).filter(Boolean),
              situational: (championBuild.items.situational || []).map((item) => item.id).filter(Boolean),
            },
          }),
        });
        wrote = true;
      } catch (_error) {
        /* shop write failed */
      }
    }
    if (wrote || key) lastAutoKey = key;
  }

  async function poll() {
    let payload = null;
    try {
      payload = await fetchLivePayload();
    } catch (_error) {
      payload = null;
    }

    let auth = null;
    let session = null;
    let selectSession = null;
    try {
      auth = await findClientAuth();
      clientConnected = Boolean(auth);
      if (auth) {
        const locale = await readRegion(auth);
        const nextRegion = regionFromLocale(locale);
        if (nextRegion) region = nextRegion;
        session = await readGameflow(auth);
        if (session && session.phase === "ChampSelect") {
          selectSession = await readChampSelect(auth);
        }
      }
    } catch (_error) {
      auth = null;
      clientConnected = false;
    }

    const live = payload ? interpretLiveData(payload) : { inGame: false, isMayhem: false, items: [], abilities: {} };
    champSelect = champSelectSnapshot(selectSession);
    modeInfo = detectGameMode({ gameflow: session, champSelect: selectSession, live });
    const settings = typeof options.getSettings === "function" ? options.getSettings() : {};

    if (payload) {
      const gameId = (session && session.gameData && session.gameData.gameId) || live.gameTime || "live";
      resetMatch(String(gameId));
      if (auth && session) {
        try {
          await refreshRanks(auth, session);
        } catch (_error) {
          /* keep the table even if ranks fail */
        }
      }
      const roster = interpretRoster(payload, {
        region,
        patch: options.patch || "26.24",
        session,
        ranksByPuuid,
        catalog,
        lcuReady: Boolean(auth),
      });
      roster.gameMode = modeInfo.label !== "League" ? modeInfo.label : roster.gameMode;
      roster.custom = modeInfo.isCustom;
      try {
        await resolveChampionBuild(live, champSelect, modeInfo);
        await maybeAutoApply(auth, champSelect, settings);
      } catch (_error) {
        championBuild = championBuild || { ok: false, message: "Couldn't load a build from OP.GG" };
      }
      return {
        live,
        roster,
        championBuild,
        clientConnected,
        champSelect,
        mode: modeInfo,
      };
    }

    if (selectSession && champSelect) {
      resetMatch(`select-${champSelect.queueId}-${champSelect.championNumericId}`);
      if (auth) {
        try {
          await refreshRanks(auth, { gameData: { teamOne: selectSession.myTeam, teamTwo: selectSession.theirTeam } });
        } catch (_error) {
          /* ranks optional in champ select */
        }
      }
      let lookups = { champsByNumeric: {} };
      try {
        if (options.userDataDir) lookups = await loadLookups(options.userDataDir);
        await resolveChampionBuild(live, champSelect, modeInfo);
        await maybeAutoApply(auth, champSelect, settings);
      } catch (_error) {
        championBuild = { ok: false, message: "Couldn't load a build from OP.GG" };
      }
      const mapped = championFromNumeric(champSelect.championNumericId);
      return {
        live: { ...live, inGame: false, championName: (mapped && mapped.name) || "" },
        roster: interpretChampSelectRoster(selectSession, {
          region,
          patch: options.patch || "26.24",
          ranksByPuuid,
          champByNumeric: lookups.champsByNumeric || {},
          gameModeLabel: modeInfo.label,
          gameModeRaw: modeInfo.gameMode,
        }),
        championBuild,
        clientConnected,
        champSelect,
        mode: modeInfo,
      };
    }

    resetMatch("");
    championBuild = null;
    champSelect = null;
    return {
      live,
      roster: emptyRoster({ region, patch: options.patch || "26.24" }),
      championBuild: null,
      clientConnected,
      champSelect: null,
      mode: modeInfo,
    };
  }

  function currentBuild() {
    return championBuild;
  }

  return { poll, setCatalog, ranksByPuuid, currentBuild, requestFor };
}

module.exports = {
  createLiveMatch,
};
