"use strict";

const { fetchLivePayload } = require("./liveClient");
const { findClientAuth, readRegion, readGameflow, readChampSelect, readRankedStats, readMatchHistory, lcuRequest } = require("./lcu");
const { interpretLiveData } = require("../shared/liveClient");
const { interpretRoster, interpretChampSelectRoster, emptyRoster, lcuPlayers } = require("../shared/roster");
const { regionFromLocale } = require("../shared/region");
const { parseRankedStats } = require("../shared/ranks");
const { isHiddenPlayer, isAnonymousChampSelectPlayer } = require("../shared/profiles");
const { attachLobbyScout } = require("../shared/lobbyScout");
const { createLobbyHistory } = require("./lobbyHistory");
const { detectGameMode, champSelectSnapshot } = require("../shared/gameMode");
const { ROLE_TO_OPGG } = require("../shared/buildParser");
const { loadExternalBuild, loadLookups, championFromNumeric, championFromId } = require("./externalBuilds");
const { applyRunes, applySpells } = require("./lcuWriter");
const { slugify, shortFunBuildName, funBuildItems, uniqueStarterItems } = require("../shared/itemBuild");
const { filterLiveBuilds } = require("../shared/liveGuide");
const { buildsForLiveChampion } = require("../shared/funBuilds");
const { rosterChoices } = require("./roster");
const { buildChoices } = require("./mayhemShop");
const { skillPathFor } = require("../shared/skillLevel");

function createLiveMatch(options = {}) {
  const ranksByPuuid = {};
  const lobbyHistory = createLobbyHistory({
    readMatchHistory: (auth, puuid) => readMatchHistory(auth, puuid),
  });
  let matchKey = "";
  let region = "";
  let catalog = options.catalog || { champions: [] };
  const syncShop = require("./shopSync").createShopSync();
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
    syncShop(null, null);
    championBuild = null;
    lastAutoKey = "";
    selectedBuildSlug = "";
    selectedSkillId = "";
    for (const key of Object.keys(ranksByPuuid)) delete ranksByPuuid[key];
  }

  function funBuildsFor(championId, championName) {
    const funIndex = typeof options.getFunIndex === "function" ? options.getFunIndex() : options.funIndex;
    return buildsForLiveChampion(funIndex, championName, championId);
  }

  function itemsByName() {
    return typeof options.getItemsByName === "function" ? options.getItemsByName() : options.itemsByName || {};
  }

  function decorateNamedItems(names) {
    const lookup = itemsByName();
    return (names || []).map((name) => {
      const known = lookup[String(name || "").toLowerCase()] || {};
      const id = Number(known.gameItemId) || 0;
      return {
        id,
        name,
        icon: id ? `https://ddragon.leagueoflegends.com/cdn/16.24.1/img/item/${id}.png` : "",
        gameItemId: String(id || ""),
      };
    });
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
      whyItWorks: build.whyItWorks || "",
      sourceLabel: build.sourceLabel || "",
      sourceUrl: build.sourceUrl || "",
      funBuildId: build.id,
      augments: build.augments || [],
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
      skillPath: build.skillPath || [],
      skillOrder: build.skillOrder || "",
      skills: build.skills || [],
    };
  }

  function standardMayhemChoice(page, championId) {
    const names = (page && page.build && page.build.items) || [];
    const items = decorateNamedItems(names);
    const order = (page && page.skills && page.skills.order) || "";
    return {
      id: "standard",
      slug: "standard",
      name: "Standard",
      title: "Standard",
      pickRate: (page && page.build && page.build.pickRate) || "",
      winRate: (page && page.build && page.build.winRate) || "",
      note: "",
      sourceLabel: "arammayhem.com",
      sourceUrl: (page && page.url) || `https://arammayhem.com/build/${(catalogChamp(championId) || {}).slug || ""}/`,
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
      skillPath: page.skills?.path || [],
      skillOrder: order,
      skills: String(order)
        .split(/[^QWER]+/i)
        .map((part) => part.toUpperCase())
        .filter((letter) => "QWER".includes(letter)),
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
    const skill = base.mode === "mayhem" && (chosen.skillOrder || chosen.skillPath?.length)
      ? { path: chosen.skillPath, order: chosen.skillOrder }
      : skillOrders.find((row) => row.id === selectedSkillId) || skillOrders[0] || null;
    const skillPath = (skill && skill.path) || chosen.skillPath || base.skillPath || [];
    const skillOrder = (skill && skill.order) || chosen.skillOrder || base.skillOrder || "";
    const skills = chosen.skills?.length ? chosen.skills : skillOrder ? skillOrder.split(/[^QWER]+/i).filter(Boolean) : base.skills;
    return {
      ...base,
      selectedBuildSlug,
      selectedSkillId,
      buildName: chosen.name,
      title: chosen.title || chosen.name,
      items: chosen.items || base.items,
      funBuildId: chosen.funBuildId || "",
      whyItWorks: chosen.whyItWorks || chosen.note || base.whyItWorks || "",
      augments: chosen.augments || base.augments || [],
      skillPath: skillPathFor({ championId: base.championId, skillPath, skills, skillOrder }),
      skillOrder,
      skills: skills || [],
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
      if (isAnonymousChampSelectPlayer(player)) continue;
      jobs.push(
        readRankedStats(auth, puuid).then((payload) => {
          ranksByPuuid[puuid] = payload ? parseRankedStats(payload) : { solo: "—", flex: "—", soloTier: "", flexTier: "" };
        }),
      );
    }
    if (jobs.length) await Promise.all(jobs);
  }

  async function champLookups() {
    if (!options.userDataDir) return { champsByNumeric: {}, champsById: {} };
    try {
      return await loadLookups(options.userDataDir);
    } catch (_error) {
      return { champsByNumeric: {}, champsById: {} };
    }
  }

  async function scoutRoster(auth, roster) {
    if (!roster || roster.waiting) return roster;
    const players = [...(roster.blue || []), ...(roster.red || [])];
    let lookups = { champsByNumeric: {} };
    try {
      lookups = await champLookups();
      const histories = await lobbyHistory.refresh(auth, players, lookups.champsByNumeric || {});
      return attachLobbyScout(roster, histories);
    } catch (_error) {
      return attachLobbyScout(roster, lobbyHistory.snapshot());
    }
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
    const champ =
      (funIndex?.champions || []).find((row) => row.championId === championId || row.name === championName) || null;
    const builds = ((champ && champ.buildIds) || []).map((id) => funIndex.byId[id]).filter(Boolean);
    const build = builds.find((row) => funBuildItems(row).length) || builds[0] || null;
    const page = typeof options.getChampionPage === "function" ? options.getChampionPage() : null;
    const funChoices = funIndex ? funBuildsFor(championId, championName).map(funBuildChoice) : [];
    const pageReady = Boolean(page && (!page.championId || page.championId === championId));
    const ways = rosterChoices(championId, pageReady ? page : null);
    const standard = ways[0] || (pageReady && page.build ? standardMayhemChoice(page, championId) : null);
    const skillOrder = standard?.skillOrder || page?.skills?.order || "";
    const skillOrders = skillOrder ? [{ id: "skill-1", name: "Standard", path: [], order: skillOrder }] : [];
    const extras = buildChoices(championName || championId, [...(!ways.length && standard ? [standard] : []), ...funChoices]);
    const choices = [...ways, ...extras.filter(c => c.funBuildId || !ways.some(w =>
      w.items.final.every(i => c.items.final.some(j => j.id === i.id))))];
    if (choices.length) {
      return applySelection({
        ok: true,
        mode: "mayhem",
        championId: (build && build.championId) || championId,
        championName: (build && build.champion) || championName,
        source: "arammayhem.com",
        sourceLabel: (standard && standard.sourceLabel) || (build && build.sourceLabel) || "arammayhem.com",
        sourceUrl: (standard && standard.sourceUrl) || (build && build.sourceUrl) || "https://arammayhem.com/",
        title: (standard && standard.title) || (build && build.title) || "",
        whyItWorks: "",
        runes: null,
        spells: [],
        items: (standard && standard.items) || (choices[0] && choices[0].items) || { starter: [], boots: [], core: [], situational: [] },
        builds: choices,
        funBuildId: "",
        skills: (standard && standard.skills) || [],
        skillPath: [],
        skillOrders,
        skillOrder,
        allowRunes: false,
        allowSpells: false,
        message: "",
      });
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
    if (!live?.championName && snapshot && snapshot.championNumericId) {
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
      if (championBuild) championBuild.numericId = numericId || require("../../bundled/shop.json").championIds[championId];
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
    const externalBuilds = filterLiveBuilds(mode.modeKey, (loaded && loaded.builds) || []);
    const items = loaded && loaded.items
      ? { ...loaded.items, starter: uniqueStarterItems(loaded.items.starter || []) }
      : loaded && loaded.items;
    championBuild = applySelection({
      ...loaded,
      items,
      mode: mode.modeKey,
      builds: externalBuilds.map((choice) => ({
        ...choice,
        items: choice.items
          ? { ...choice.items, starter: uniqueStarterItems(choice.items.starter || []) }
          : choice.items,
      })),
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
    const request = requestFor(auth);
    const champId = championFromId(championBuild.championId)?.numericId || championBuild.numericId;
    const map = modeInfo.isSr ? "SR" : modeInfo.buildMode === "aram" || modeInfo.isMayhem ? "HA" : "any";
    championBuild.shopStatus = await syncShop(request, settings?.autoAddItemSets ? championBuild : null,
      champId, map, options.userDataDir);
    if (key === lastAutoKey) return;
    if (settings && settings.autoImportRunes && championBuild.allowRunes && championBuild.runes) {
      try {
        await applyRunes(request, championBuild.runes, { championName: championBuild.championName });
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
      } catch (_error) {
        /* non-fatal */
      }
    }
    lastAutoKey = key;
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

    if (live.inGame) {
      const gameId = (session && session.gameData && session.gameData.gameId) || "live-" + live.championName;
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
      await scoutRoster(auth, roster);
      try {
        await resolveChampionBuild(live, champSelect, modeInfo);
        await maybeAutoApply(auth, champSelect, settings);
      } catch (_error) {
        championBuild = { ok: false, message: "Couldn't load a build from OP.GG" };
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
        roster: await scoutRoster(
          auth,
          interpretChampSelectRoster(selectSession, {
            region,
            patch: options.patch || "26.24",
            ranksByPuuid,
            champByNumeric: lookups.champsByNumeric || {},
            gameModeLabel: modeInfo.label,
            gameModeRaw: modeInfo.gameMode,
          }),
        ),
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

  return { poll, setCatalog, ranksByPuuid, currentBuild, requestFor, selectBuild, lobbyHistory };
}

module.exports = {
  createLiveMatch,
};
