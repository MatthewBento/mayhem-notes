"use strict";

const { fetchLivePayload } = require("./liveClient");
const {
  findClientAuth,
  readRegion,
  readGameflow,
  readChampSelect,
  readRankedStats,
  readMatchHistory,
  readSummonerByRiotId,
  lcuRequest,
} = require("./lcu");
const { interpretLiveData } = require("../shared/liveClient");
const { interpretRoster, interpretChampSelectRoster, emptyRoster, lcuPlayers, identityKey } = require("../shared/roster");
const { regionFromLocale } = require("../shared/region");
const { parseRankedStats } = require("../shared/ranks");
const { isHiddenPlayer, isAnonymousChampSelectPlayer, splitRiotId } = require("../shared/profiles");
const { attachLobbyScout } = require("../shared/lobbyScout");
const { createLobbyHistory, withTimeout } = require("./lobbyHistory");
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
const { publishedSkills, applyPublishedSkills } = require("../shared/publishedSkills");
const { champSelectOptions, statsModeFor, indexChampStats } = require("../shared/champSelectStats");
const { loadModeStats } = require("./champSelectStats");
const { championIds } = require("../../bundled/shop.json");

function createLiveMatch(options = {}) {
  const ranksByPuuid = {};
  const puuidByIdentity = {};
  const fetchLive = options.fetchLivePayload || fetchLivePayload;
  const findAuth = options.findClientAuth || findClientAuth;
  const getRegion = options.readRegion || readRegion;
  const getGameflow = options.readGameflow || readGameflow;
  const getChampSelect = options.readChampSelect || readChampSelect;
  const getRankedStats = options.readRankedStats || readRankedStats;
  const getMatchHistory = options.readMatchHistory || readMatchHistory;
  const getSummoner = options.readSummonerByRiotId || readSummonerByRiotId;
  const lobbyHistory = createLobbyHistory({
    readMatchHistory: (auth, puuid) => getMatchHistory(auth, puuid),
    timeoutMs: options.historyTimeoutMs,
    concurrency: options.historyConcurrency,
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
  let lastLivePayload = null;
  let lastLive = { inGame: false, isMayhem: false, items: [], abilities: {} };
  let lastSession = null;
  let lastSelectSession = null;
  let lastRoster = emptyRoster({ patch: options.patch || "26.24" });
  let enriching = false;
  let resolvingIds = false;
  let enrichQueued = false;
  let lastLookups = { champsByNumeric: {}, champsById: {} };
  let benchOptions = [];
  let champStatsIndex = null;
  let champStatsMode = "";
  let champStatsLoading = "";
  let lastBuildLive = { inGame: false };
  let lastBuildSnapshot = null;
  let lastBuildMode = detectGameMode({});

  function setCatalog(next) {
    catalog = next || catalog;
  }

  function resetMatch(nextKey) {
    if (nextKey === matchKey) return;
    const previous = matchKey;
    matchKey = nextKey;
    syncShop(null, null);
    championBuild = null;
    lastAutoKey = "";
    selectedBuildSlug = "";
    selectedSkillId = "";
    if (!nextKey) benchOptions = [];
    const leftLobby = !nextKey;
    const switchedGames = previous && nextKey && !String(previous).startsWith("select-") && !String(nextKey).startsWith("select-") && previous !== nextKey;
    if (leftLobby || switchedGames) {
      for (const key of Object.keys(ranksByPuuid)) delete ranksByPuuid[key];
      for (const key of Object.keys(puuidByIdentity)) delete puuidByIdentity[key];
    }
  }

  function rememberIdentity(player) {
    if (!player || !player.puuid) return;
    const key = identityKey(player);
    if (key) puuidByIdentity[key] = player.puuid;
  }

  function rememberRosterIdentities(roster) {
    for (const player of [...((roster && roster.blue) || []), ...((roster && roster.red) || [])]) {
      rememberIdentity(player);
    }
  }

  function scoutOptions() {
    return {
      pendingPuuids: lobbyHistory.pendingPuuids(),
      resolvingIds,
      gameMode: (modeInfo && (modeInfo.gameMode || modeInfo.modeKey || modeInfo.label)) || "",
    };
  }

  function notifyLobby() {
    if (typeof options.onLobbyUpdate !== "function") return;
    try {
      options.onLobbyUpdate(currentSnapshot());
    } catch (_error) {
      /* UI push must not break scouting */
    }
  }

  function currentSnapshot() {
    return {
      live: lastLive,
      roster: lastRoster,
      championBuild,
      clientConnected,
      champSelect,
      benchOptions,
      mode: modeInfo,
    };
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
      skillPath: [],
      skillOrder: "",
      skills: [],
    };
  }

  function standardMayhemChoice(page, championId) {
    const names = (page && page.build && page.build.items) || [];
    const items = decorateNamedItems(names);
    const published = publishedSkills(page);
    const order = published.skillOrder;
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
      skillPath: published.skillPath,
      skillOrder: order,
      skills: published.skills,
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
    const pending = players.filter((player) => {
      const puuid = player && player.puuid;
      if (!puuid || ranksByPuuid[puuid]) return false;
      if (isHiddenPlayer({ ...player, requirePuuid: false }) && !player.summonerName && !player.gameName && !player.riotId) {
        return false;
      }
      if (isAnonymousChampSelectPlayer(player)) return false;
      return true;
    });
    let next = 0;
    async function worker() {
      while (next < pending.length) {
        const player = pending[next];
        next += 1;
        const puuid = player.puuid;
        try {
          const payload = await withTimeout(Promise.resolve().then(() => getRankedStats(auth, puuid)), 2000, "Ranked stats timed out");
          ranksByPuuid[puuid] = payload ? parseRankedStats(payload) : { solo: "—", flex: "—", soloTier: "", flexTier: "" };
        } catch (_error) {
          if (!ranksByPuuid[puuid]) ranksByPuuid[puuid] = { solo: "—", flex: "—", soloTier: "", flexTier: "" };
        }
        notifyLobby();
      }
    }
    await Promise.all(Array.from({ length: Math.min(3, pending.length) }, () => worker()));
  }

  async function resolveMissingPuuids(auth, roster) {
    if (!auth || !roster || roster.waiting) return;
    const players = [...(roster.blue || []), ...(roster.red || [])].filter(
      (player) => player && !player.puuid && !player.hidden && !player.anonymous && (player.riotId || player.gameName),
    );
    if (!players.length) return;
    resolvingIds = true;
    notifyLobby();
    let next = 0;
    async function worker() {
      while (next < players.length) {
        const player = players[next];
        next += 1;
        const ids = splitRiotId(player.riotId, player.gameName, player.tagLine);
        try {
          const summoner = await withTimeout(
            Promise.resolve().then(() => getSummoner(auth, ids.name, ids.tag)),
            1800,
            "Summoner lookup timed out",
          );
          if (summoner && summoner.puuid) {
            player.puuid = summoner.puuid;
            rememberIdentity({ ...player, puuid: summoner.puuid });
          }
        } catch (_error) {
          /* leave the row without a guessed identity */
        }
      }
    }
    try {
      await Promise.all(Array.from({ length: Math.min(3, players.length) }, () => worker()));
    } finally {
      resolvingIds = false;
    }
  }

  async function champLookups() {
    if (!options.userDataDir) return lastLookups;
    try {
      lastLookups = await withTimeout(loadLookups(options.userDataDir), 2500, "Champion lookups timed out");
      return lastLookups;
    } catch (_error) {
      return lastLookups;
    }
  }

  function refreshBuildInBackground(live, snapshot, mode, auth, settings) {
    const key = matchKey;
    Promise.resolve()
      .then(async () => {
        if (options.userDataDir) await champLookups();
        if (key !== matchKey) return;
        await resolveChampionBuild(live, snapshot, mode);
        if (key !== matchKey) return;
        await maybeAutoApply(auth, snapshot, settings);
        if (key !== matchKey) return;
        if (!(lastLive && lastLive.inGame) && lastSelectSession && champSelect) {
          lastRoster = decorateRoster(rebuildRosterFromCache());
        }
        notifyLobby();
      })
      .catch(() => {
        if (key !== matchKey) return;
        if (!championBuild) championBuild = { ok: false, message: "Couldn't load a build from OP.GG" };
        notifyLobby();
      });
  }

  function decorateRoster(roster) {
    if (!roster || roster.waiting) return roster;
    rememberRosterIdentities(roster);
    return attachLobbyScout(roster, lobbyHistory.snapshot(), scoutOptions());
  }

  async function scoutRoster(auth, roster) {
    if (!roster || roster.waiting) return roster;
    const players = [...(roster.blue || []), ...(roster.red || [])];
    let lookups = lastLookups;
    try {
      lookups = await champLookups();
      await lobbyHistory.refresh(auth, players, (lookups && lookups.champsByNumeric) || {}, {
        onPlayer: () => {
          lastRoster = decorateRoster(rebuildRosterFromCache());
          notifyLobby();
        },
      });
      return decorateRoster(roster);
    } catch (_error) {
      return decorateRoster(roster);
    }
  }

  function rebuildRosterFromCache() {
    if (lastLive && lastLive.inGame && lastLivePayload) {
      const roster = interpretRoster(lastLivePayload, {
        region,
        patch: options.patch || "26.24",
        session: lastSession,
        ranksByPuuid,
        catalog,
        lcuReady: Boolean(clientConnected),
        puuidByIdentity,
      });
      roster.gameMode = modeInfo.label !== "League" ? modeInfo.label : roster.gameMode;
      roster.custom = modeInfo.isCustom;
      return roster;
    }
    if (lastSelectSession && champSelect) {
      return interpretChampSelectRoster(lastSelectSession, {
        region,
        patch: options.patch || "26.24",
        ranksByPuuid,
        champByNumeric: lastLookups.champsByNumeric || {},
        gameModeLabel: modeInfo.label,
        gameModeRaw: modeInfo.gameMode,
        puuidByIdentity,
      });
    }
    return lastRoster;
  }

  function startEnrich(auth, roster) {
    if (!auth || !roster || roster.waiting) return;
    if (enriching) {
      enrichQueued = true;
      return;
    }
    enriching = true;
    const sessionForRanks = lastLive && lastLive.inGame
      ? lastSession
      : lastSelectSession
        ? { gameData: { teamOne: lastSelectSession.myTeam, teamTwo: lastSelectSession.theirTeam } }
        : lastSession;
    Promise.resolve()
      .then(async () => {
        await resolveMissingPuuids(auth, roster);
        lastRoster = decorateRoster(rebuildRosterFromCache());
        notifyLobby();
        if (sessionForRanks) await refreshRanks(auth, sessionForRanks);
        lastRoster = decorateRoster(rebuildRosterFromCache());
        notifyLobby();
        await scoutRoster(auth, lastRoster);
        lastRoster = decorateRoster(rebuildRosterFromCache());
        notifyLobby();
      })
      .catch(() => {
        lastRoster = decorateRoster(rebuildRosterFromCache() || roster);
        notifyLobby();
      })
      .finally(() => {
        enriching = false;
        resolvingIds = false;
        if (enrichQueued) {
          enrichQueued = false;
          startEnrich(auth, lastRoster);
        }
      });
  }

  function catalogChamp(championId, championName) {
    const rows = (catalog && catalog.champions) || [];
    return (
      rows.find((row) => row.championId === championId) ||
      rows.find((row) => row.name && row.name.en === championName) ||
      rows.find((row) => championId && String(row.championId || "").toLowerCase() === String(championId).toLowerCase()) ||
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
    const pageReady = Boolean(page && page.championId === championId);
    const published = publishedSkills(pageReady ? page : null);
    const ways = rosterChoices(championId, pageReady ? page : null);
    const standard = ways[0] || (pageReady && page.build ? standardMayhemChoice(page, championId) : null);
    const skillOrder = published.skillOrder || standard?.skillOrder || "";
    const skillPath = published.skillPath.length ? published.skillPath : standard?.skillPath || [];
    const skillOrders = skillOrder
      ? [{ id: "skill-1", name: "Standard", path: skillPath, order: skillOrder }]
      : [];
    const extras = buildChoices(championName || championId, [...(!ways.length && standard ? [standard] : []), ...funChoices]).map(
      (choice) => applyPublishedSkills(choice, published),
    );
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
        skills: published.skills.length ? published.skills : (standard && standard.skills) || [],
        skillPath,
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

  function resolveChampion(numericId) {
    const id = Number(numericId) || 0;
    const mapped =
      championFromNumeric(id) ||
      (lastLookups.champsByNumeric && lastLookups.champsByNumeric[id]) ||
      null;
    if (mapped) {
      return {
        numericId: id,
        championId: mapped.championId || "",
        name: mapped.name || "",
        slug: mapped.slug || String(mapped.championId || "").toLowerCase(),
      };
    }
    const fromCatalog = ((catalog && catalog.champions) || []).find((row) => Number(row.numericId) === id);
    if (fromCatalog) {
      return {
        numericId: id,
        championId: fromCatalog.championId || "",
        name: (fromCatalog.name && fromCatalog.name.en) || fromCatalog.name || "",
        slug: fromCatalog.slug || "",
      };
    }
    const championId = Object.keys(championIds).find((key) => Number(championIds[key]) === id) || "";
    const catalogRow = catalogChamp(championId, "");
    return {
      numericId: id,
      championId,
      name: (catalogRow && catalogRow.name && catalogRow.name.en) || championId,
      slug: (catalogRow && catalogRow.slug) || championId.toLowerCase(),
    };
  }

  function refreshBenchOptions() {
    const modeKey = statsModeFor(modeInfo);
    if (!champSelect || !modeKey) {
      benchOptions = [];
      return benchOptions;
    }
    benchOptions = champSelectOptions({
      championNumericId: champSelect.championNumericId,
      benchChampionIds: champSelect.benchChampionIds || [],
      resolveChampion,
      statsIndex: champStatsMode === modeKey ? champStatsIndex : null,
    });
    return benchOptions;
  }

  function refreshChampStatsInBackground() {
    const modeKey = statsModeFor(modeInfo);
    if (!champSelect || !modeKey) {
      champStatsIndex = null;
      champStatsMode = "";
      benchOptions = [];
      return;
    }
    refreshBenchOptions();
    if (champStatsMode === modeKey && champStatsIndex && (champStatsIndex.rows || []).length) return;
    if (champStatsLoading === modeKey) return;
    champStatsLoading = modeKey;
    const loader =
      options.loadChampSelectStats ||
      (options.userDataDir ? (nextMode) => loadModeStats(options.userDataDir, nextMode) : async () => indexChampStats([]));
    Promise.resolve()
      .then(() => loader(modeKey))
      .then((index) => {
        if (champStatsLoading !== modeKey) return;
        champStatsIndex = index && index.bySlug ? index : indexChampStats((index && index.rows) || index || []);
        champStatsMode = modeKey;
        champStatsLoading = "";
        refreshBenchOptions();
        notifyLobby();
      })
      .catch(() => {
        if (champStatsLoading === modeKey) champStatsLoading = "";
        refreshBenchOptions();
        notifyLobby();
      });
  }

  async function resolveChampionBuild(live, snapshot, mode) {
    lastBuildLive = live;
    lastBuildSnapshot = snapshot;
    lastBuildMode = mode;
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
    if (!championId && numericId) {
      const mapped = resolveChampion(numericId);
      championId = (mapped && mapped.championId) || "";
      championName = (mapped && mapped.name) || championName;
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
      payload = await withTimeout(Promise.resolve().then(() => fetchLive()), 1200, "Live client timed out");
    } catch (_error) {
      payload = null;
    }

    let auth = null;
    let session = lastSession;
    let selectSession = lastSelectSession;
    try {
      auth = await withTimeout(Promise.resolve().then(() => findAuth()), 2000, "League client lookup timed out");
    } catch (_error) {
      auth = null;
    }
    clientConnected = Boolean(auth);
    if (auth) {
      try {
        const locale = await withTimeout(Promise.resolve().then(() => getRegion(auth)), 1800, "Region lookup timed out");
        const nextRegion = regionFromLocale(locale);
        if (nextRegion) region = nextRegion;
      } catch (_error) {
        /* keep the last known region */
      }
      try {
        session = await withTimeout(Promise.resolve().then(() => getGameflow(auth)), 1800, "Gameflow timed out");
      } catch (_error) {
        session = lastSession;
      }
      try {
        if (session && session.phase === "ChampSelect") {
          selectSession = await withTimeout(
            Promise.resolve().then(() => getChampSelect(auth)),
            1800,
            "Champ select timed out",
          );
        } else if (payload || (session && (session.phase === "InProgress" || session.phase === "GameStart" || session.phase === "Reconnect"))) {
          selectSession = null;
        }
      } catch (_error) {
        selectSession = session && session.phase === "ChampSelect" ? lastSelectSession : null;
      }
    } else {
      session = null;
      selectSession = null;
    }

    const live = payload ? interpretLiveData(payload) : { inGame: false, isMayhem: false, items: [], abilities: {} };
    champSelect = champSelectSnapshot(selectSession);
    modeInfo = detectGameMode({ gameflow: session, champSelect: selectSession, live });
    const settings = typeof options.getSettings === "function" ? options.getSettings() : {};
    lastLivePayload = payload;
    lastSession = session;
    lastSelectSession = selectSession;

    if (live.inGame) {
      const gameId = (session && session.gameData && session.gameData.gameId) || "live-" + live.championName;
      resetMatch(`live-${gameId}-${live.championName || ""}`);
      benchOptions = [];
      lastLive = live;
      const roster = decorateRoster(
        interpretRoster(payload, {
          region,
          patch: options.patch || "26.24",
          session,
          ranksByPuuid,
          catalog,
          lcuReady: Boolean(auth),
          puuidByIdentity,
        }),
      );
      roster.gameMode = modeInfo.label !== "League" ? modeInfo.label : roster.gameMode;
      roster.custom = modeInfo.isCustom;
      lastRoster = roster;
      startEnrich(auth, roster);
      refreshBuildInBackground(live, champSelect, modeInfo, auth, settings);
      return currentSnapshot();
    }

    if (selectSession && champSelect) {
      resetMatch(`select-${champSelect.queueId}-${champSelect.championNumericId}`);
      refreshChampStatsInBackground();
      const mapped = resolveChampion(champSelect.championNumericId);
      lastLive = { ...live, inGame: false, championName: (mapped && mapped.name) || "" };
      lastRoster = decorateRoster(
        interpretChampSelectRoster(selectSession, {
          region,
          patch: options.patch || "26.24",
          ranksByPuuid,
          champByNumeric: lastLookups.champsByNumeric || {},
          gameModeLabel: modeInfo.label,
          gameModeRaw: modeInfo.gameMode,
          puuidByIdentity,
        }),
      );
      startEnrich(auth, lastRoster);
      refreshBuildInBackground(live, champSelect, modeInfo, auth, settings);
      return currentSnapshot();
    }

    resetMatch("");
    championBuild = null;
    champSelect = null;
    benchOptions = [];
    champStatsIndex = null;
    champStatsMode = "";
    lastLive = live;
    lastRoster = emptyRoster({ region, patch: options.patch || "26.24" });
    return currentSnapshot();
  }

  function currentBuild() {
    return championBuild;
  }

  function currentRoster() {
    return lastRoster;
  }

  return {
    poll,
    setCatalog,
    ranksByPuuid,
    currentBuild,
    currentRoster,
    currentSnapshot,
    requestFor,
    selectBuild,
    lobbyHistory,
    rebuildChampionBuild: () => resolveChampionBuild(lastBuildLive, lastBuildSnapshot, lastBuildMode),
  };
}

module.exports = {
  createLiveMatch,
};
