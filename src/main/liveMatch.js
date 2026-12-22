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
const { applyRunes, applySpells, addItemSet, buildItemSet, itemSetTitle } = require("./lcuWriter");
const { slugify, shortFunBuildName, funBuildItems, asId } = require("../shared/itemBuild");
const { buildsForLiveChampion } = require("../shared/funBuilds");
const { skillPathFor } = require("../shared/skillLevel");

function createLiveMatch(options = {}) {
  const ranksByPuuid = {};
  let matchKey = "";
  let region = "";
  let catalog = options.catalog || { champions: [] };
  let lastAutoKey = "";
  let championBuild = null;
  let selectedBuildSlug = "";
  let selectedSkillId = "";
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
    selectedBuildSlug = "";
    selectedSkillId = "";
    for (const key of Object.keys(ranksByPuuid)) delete ranksByPuuid[key];
  }

  function funBuildsFor(championId, championName) {
    const funIndex = typeof options.getFunIndex === "function" ? options.getFunIndex() : options.funIndex;
    return buildsForLiveChampion(funIndex, championName, championId).filter((build) => funBuildItems(build).length);
  }

  function funBuildChoice(build) {
    const items = funBuildItems(build);
    const name = shortFunBuildName(build.title, build.champion);
    return {
      id: slugify(name),
      slug: slugify(name),
      name,
      title: build.title || name,
      pickRate: "",
      winRate: "",
      note: build.whyItWorks || "",
      sourceLabel: build.sourceLabel || "",
      sourceUrl: build.sourceUrl || "",
      funBuildId: build.id,
      items: {
        starter: [],
        boots: [],
        core: items,
        fourth: [],
        fifth: [],
        sixth: [],
        final: items.slice(0, 6),
        situational: items.slice(6),
      },
      skillPath: [],
      skillOrder: "",
      skills: [],
    };
  }

  function applySelection(base) {
    if (!base) return null;
    const builds = base.builds || [];
    if (!builds.length) return base;
    if (!selectedBuildSlug || !builds.some((build) => build.slug === selectedBuildSlug)) {
      selectedBuildSlug = builds[0].slug;
    }
    const chosen = builds.find((build) => build.slug === selectedBuildSlug) || builds[0];
    const skillOrders = base.skillOrders || [];
    if (!selectedSkillId || !skillOrders.some((row) => row.id === selectedSkillId)) {
      selectedSkillId = (skillOrders[0] && skillOrders[0].id) || "";
    }
    const skill = skillOrders.find((row) => row.id === selectedSkillId) || skillOrders[0] || null;
    const skillPath = (skill && skill.path) || chosen.skillPath || base.skillPath || [];
    const skillOrder = (skill && skill.order) || chosen.skillOrder || base.skillOrder || "";
    return {
      ...base,
      selectedBuildSlug,
      selectedSkillId,
      buildName: chosen.name,
      title: chosen.title || chosen.name,
      items: chosen.items || base.items,
      funBuildId: chosen.funBuildId || "",
      skillPath: skillPathFor({ skillPath, skills: chosen.skills || base.skills, skillOrder }),
      skillOrder,
      skills: chosen.skills || base.skills || [],
      sourceLabel: chosen.sourceLabel || base.sourceLabel,
      sourceUrl: chosen.sourceUrl || base.sourceUrl,
    };
  }

  function selectBuild(slug, skillId) {
    if (slug) selectedBuildSlug = String(slug);
    if (skillId) selectedSkillId = String(skillId);
    championBuild = applySelection(championBuild);
    lastAutoKey = "";
    return championBuild;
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
    const build = builds.find((row) => funBuildItems(row).length) || builds[0] || null;
    const page = typeof options.getChampionPage === "function" ? options.getChampionPage() : null;
    const funChoices = funBuildsFor(championId, championName).map(funBuildChoice);
    if (build) {
      const items = funBuildItems(build);
      return applySelection({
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
          core: items,
          situational: [],
          final: items.slice(0, 6),
        },
        builds: funChoices.length ? funChoices : [funBuildChoice(build)],
        funBuildId: build.id,
        skills: [],
        skillPath: [],
        skillOrders: page && page.skills && page.skills.order
          ? [{ id: "skill-1", name: "Standard", path: [], order: page.skills.order }]
          : [],
        skillOrder: (page && page.skills && page.skills.order) || "",
        allowRunes: false,
        allowSpells: false,
        message: "",
      });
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
    const funChoices = funBuildsFor(championId, championName).map(funBuildChoice);
    const externalBuilds = (loaded && loaded.builds) || [];
    championBuild = applySelection({
      ...loaded,
      mode: mode.modeKey,
      builds: [...externalBuilds, ...funChoices],
      allowRunes: Boolean(loaded && loaded.runes),
      allowSpells: Boolean(loaded && loaded.spells && loaded.spells.length === 2),
      locked: Boolean(snapshot && snapshot.locked),
      champSelect: Boolean(snapshot),
    });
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
    if (settings && settings.autoAddItemSets && (championBuild.builds || championBuild.items)) {
      try {
        const mapped = championFromId(championBuild.championId);
        const champId = (mapped && mapped.numericId) || championBuild.numericId;
        const map = modeInfo.isSr ? "SR" : modeInfo.buildMode === "aram" || modeInfo.isMayhem ? "HA" : "any";
        const choices = (championBuild.builds && championBuild.builds.length)
          ? championBuild.builds
          : [{ slug: "standard", name: "Standard", items: championBuild.items }];
        const itemSets = choices
          .map((choice) => {
            const items = choice.items || {};
            return buildItemSet({
              champId,
              buildSlug: choice.slug || slugify(choice.name),
              buildName: choice.name || "Standard",
              title: itemSetTitle(choice.name || "Standard"),
              map,
              items: {
                starter: (items.starter || []).map((item) => asId(item)).filter(Boolean),
                final: (items.final || items.core || []).map((item) => asId(item)).filter(Boolean),
                situational: (items.situational || []).map((item) => asId(item)).filter(Boolean),
              },
            });
          })
          .filter((set) => set.blocks.length);
        if (itemSets.length) {
          await addItemSet(request, { userDataDir: options.userDataDir, itemSets });
          wrote = true;
        }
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

  return { poll, setCatalog, ranksByPuuid, currentBuild, requestFor, selectBuild };
}

module.exports = {
  createLiveMatch,
};
