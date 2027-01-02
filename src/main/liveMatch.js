"use strict";

const { fetchLivePayload } = require("./liveClient");
const {
  findClientAuth,
  readRegion,
  readGameflow,
  readChampSelect,
  readRankedStats,
  readMatchHistory,
  readMatchHistoryGame,
  readSummonerByRiotId,
  lcuRequest,
} = require("./lcu");
const {
  interpretLiveData,
  trustLiveClientForPhase,
  shouldFetchLiveClient,
  INACTIVE_GAMEFLOW_PHASES,
} = require("../shared/liveClient");
const {
  interpretRoster,
  interpretChampSelectRoster,
  interpretGameflowRoster,
  emptyRoster,
  lcuPlayers,
  identityKey,
  identityKeys,
} = require("../shared/roster");
const { regionFromLocale } = require("../shared/region");
const { parseRankedStats } = require("../shared/ranks");
const { isHiddenPlayer, isAnonymousChampSelectPlayer, splitRiotId } = require("../shared/profiles");
const { attachLobbyScout } = require("../shared/lobbyScout");
const { resolveLastGameLookupFromList, gameRemake, parseGameParticipants, gameHasFullRoster, normalizeHistoryGamePayload } = require("../shared/lastGameLobby");
const { createLobbyHistory, withTimeout, POST_GAME_WINDOW_MS, postGameRetryDelay } = require("./lobbyHistory");
const { gamesFromPayload } = require("../shared/matchHistory");
const { readBench, readChampionOffer, createChampionPicker } = require("./championOffer");
const { PRE_GAME_LOBBY_PHASES, interpretLobbyRoster } = require("../shared/lobbyRoster");
const { detectGameMode, champSelectSnapshot } = require("../shared/gameMode");
const {
  localChampionNumericId,
  playerChampionNumericId,
  mergeChampSelectSession,
  isFreshChampSelectFetch,
  champSelectLobbyKey,
  champSelectLobbyChanged,
  champSelectSessionActive,
  reconcileGameflowSession,
} = require("../shared/champSelectSync");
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
const {
  IN_GAME_PHASES,
  shouldPollLiveClientWhenIdle,
  shouldPollGameflowInGame,
} = require("../shared/pollSchedule");

function createLiveMatch(options = {}) {
  const ranksByPuuid = {};
  const rankRetryAt = {};
  const puuidByIdentity = {};
  const fetchLive = options.fetchLivePayload || fetchLivePayload;
  const findAuth = options.findClientAuth || findClientAuth;
  const getRegion = options.readRegion || readRegion;
  const getGameflow = options.readGameflow || readGameflow;
  const getChampSelect = options.readChampSelect || readChampSelect;
  const getRankedStats = options.readRankedStats || readRankedStats;
  const getMatchHistory = options.readMatchHistory || readMatchHistory;
  const getMatchHistoryGame = options.readMatchHistoryGame || readMatchHistoryGame;
  const getSummoner = options.readSummonerByRiotId || readSummonerByRiotId;
  const lobbyHistory = createLobbyHistory({
    readMatchHistory: (auth, puuid) => getMatchHistory(auth, puuid),
    timeoutMs: options.historyTimeoutMs,
    concurrency: options.historyConcurrency,
    now: () => (typeof options.now === "function" ? options.now() : Date.now()),
  });
  let matchKey = "";
  let region = "";
  let lastAuthKey = "";
  let lastAuth = null;
  let lastGameflowAt = 0;
  let lastIdleLiveCheckAt = 0;
  let preGameLobby = null;
  let preGameLobbyAuth = "";
  const lobbySummoners = new Map();
  let catalog = options.catalog || { champions: [] };
  const syncShop = (options.createShopSync || require("./shopSync").createShopSync)({
    log: typeof options.log === "function" ? options.log : () => {},
  });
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
  // Gameflow is the source of truth for the Players view.
  // Once a game starts, its roster stays until gameflow returns to lobby or champ select.
  let activeGame = null;
  let activeGameRoster = null;
  let activeGameSelect = null;
  let activeGameFromLive = false;
  let lcuGameflowEvent = null;
  let lcuGameflowSeq = 0;
  let lastRoster = emptyRoster({ patch: options.patch || "26.24" });
  let enriching = false;
  let resolvingIds = false;
  let enrichQueued = false;
  let lastLookups = { champsByNumeric: {}, champsById: {} };
  let benchOptions = [];
  let pendingChampOffer = null;
  let champStatsIndex = null;
  let champStatsMode = "";
  let champStatsLoading = "";
  let lastBuildLive = { inGame: false };
  let lastBuildSnapshot = null;
  let lastBuildMode = detectGameMode({});
  let lastChampSelectId = 0;
  let champSelectFetchSeq = 0;
  let confirmedLocalChampionId = 0;
  let lastChampSelectLobbyKey = "";
  const LAST_GAME_MAX_RETRIES =
    Number(options.lastGameMaxRetries) > 0 ? Number(options.lastGameMaxRetries) : 4;
  const LAST_GAME_RETRY_MS =
    Number(options.lastGameRetryMs) > 0 ? Number(options.lastGameRetryMs) : 12000;
  const lastGameNow = () => (typeof options.now === "function" ? options.now() : Date.now());
  let lastGameLookup = null;
  let lastGameScopeKey = "";
  let lastGameInflight = null;
  let lastGameFetchGen = 0;
  let lastGameSettledScope = "";
  let lastGameRetryCount = 0;
  let lastGameNextRetryAt = 0;
  let historyGame = null;
  let finishedHistory = null;
  let lastGameAwaitingFinish = false;
  let lastGameFinishRetryAt = 0;

  function setCatalog(next) {
    catalog = next || catalog;
  }

  function matchGameId(key) {
    const text = String(key || "");
    if (text.startsWith("live-")) return text.slice(5);
    if (text.startsWith("load-")) return text.slice(5);
    return "";
  }

  function champIdFromMatchKey(key) {
    const text = String(key || "");
    if (!text.startsWith("select-")) return 0;
    const champId = Number(text.slice(text.lastIndexOf("-") + 1));
    return Number.isFinite(champId) && champId > 0 ? champId : 0;
  }

  function sameChampionSelectToLive(previousKey, nextKey) {
    if (!previousKey || !nextKey.startsWith("live-")) return false;
    const selectChampId = champIdFromMatchKey(previousKey);
    if (!selectChampId) return false;
    const activeChampId = confirmedLocalChampionId || lastChampSelectId || selectChampId;
    return activeChampId === selectChampId;
  }

  function resetMatch(nextKey) {
    if (nextKey === matchKey) return;
    const previous = matchKey;
    const preserveShopSync = sameChampionSelectToLive(previous, nextKey);
    matchKey = nextKey;
    if (!preserveShopSync) syncShop(null, null);
    championBuild = null;
    lastAutoKey = "";
    selectedBuildSlug = "";
    selectedSkillId = "";
    if (!nextKey) {
      benchOptions = [];
      lastChampSelectId = 0;
      confirmedLocalChampionId = 0;
      champSelectFetchSeq = 0;
      lastChampSelectLobbyKey = "";
    }
    const leftLobby = !nextKey;
    const previousGame = matchGameId(previous);
    const nextGame = matchGameId(nextKey);
    const switchedGames = Boolean(
      previousGame && nextGame && previousGame !== nextGame && previousGame !== "pending" && nextGame !== "pending",
    );
    if (leftLobby || switchedGames) {
      for (const key of Object.keys(ranksByPuuid)) delete ranksByPuuid[key];
      for (const key of Object.keys(rankRetryAt)) delete rankRetryAt[key];
      for (const key of Object.keys(puuidByIdentity)) delete puuidByIdentity[key];
      lobbyHistory.reset();
      clearLastGameState();
    }
  }

  function clearLastGameState() {
    lastGameFetchGen += 1;
    lastGameLookup = null;
    lastGameScopeKey = "";
    lastGameInflight = null;
    lastGameSettledScope = "";
    lastGameRetryCount = 0;
    lastGameNextRetryAt = 0;
    lastGameAwaitingFinish = false;
    lastGameFinishRetryAt = 0;
  }

  function trackHistoryGame(session, live) {
    const phase = session && session.phase;
    const playing = Boolean((phase && IN_GAME_PHASES.has(phase)) || (live && live.inGame));
    const idValue = sessionGameId(session);
    const id = idValue && idValue !== "pending" && idValue !== "0" ? idValue : "";

    const finish = () => {
      if (!historyGame) return;
      const ended = historyGame;
      historyGame = null;
      const baseline = new Set(
        ((lobbyHistory.snapshot()[ended.localPuuid] || {}).matches || []).map((match) => String(match.gameId)),
      );
      if (lastGameLookup && lastGameLookup.gameId) baseline.add(String(lastGameLookup.gameId));
      finishedHistory = {
        id: ended.id,
        endedAt: lastGameNow(),
        baseline,
        previousTime: ended.previousTime || 0,
      };
      lobbyHistory.finishGame(ended.id, [...ended.players]);
      clearLastGameState();
      for (const key of Object.keys(ranksByPuuid)) delete ranksByPuuid[key];
      for (const key of Object.keys(rankRetryAt)) delete rankRetryAt[key];
    };

    if (playing) {
      if (historyGame && historyGame.id && id && historyGame.id !== id) finish();
      if (!historyGame) {
        const local = localIdentity().localPuuid || (session && session.gameData && session.gameData.localPuuid) || "";
        const previousMatches = (lobbyHistory.snapshot()[local] || {}).matches || [];
        historyGame = {
          id,
          players: new Set(),
          localPuuid: local,
          previousTime: previousMatches.reduce((max, match) => Math.max(max, Number(match.gameCreation) || 0), 0),
        };
      }
      if (id) historyGame.id = id;
      const rows = [...lcuPlayers(session), ...lcuPlayers(activeGame)];
      if (lastSelectSession) rows.push(...(lastSelectSession.myTeam || []), ...(lastSelectSession.theirTeam || []));
      if (lastSession && IN_GAME_PHASES.has(lastSession.phase) && lastRoster &&
          (!sessionGameId(lastSession) || sessionGameId(lastSession) === id)) {
        rows.push(...(lastRoster.blue || []), ...(lastRoster.red || []));
      }
      for (const row of rows) {
        if (row && row.puuid) historyGame.players.add(String(row.puuid));
      }
      if (session && session.gameData && session.gameData.localPuuid) {
        historyGame.players.add(String(session.gameData.localPuuid));
      }
      if (historyGame.localPuuid) historyGame.players.add(String(historyGame.localPuuid));
      return;
    }
    // A missed gameflow read is not proof that the game ended.
    if (historyGame && phase) finish();
  }

  function finishedGameActive() {
    return Boolean(finishedHistory && lastGameNow() - finishedHistory.endedAt < POST_GAME_WINDOW_MS);
  }

  async function finishedGameRecorded(finished, payload, localPuuid, champs, readGame) {
    const games = gamesFromPayload(payload).filter((game) => game && typeof game === "object");
    let game = null;
    if (finished.id) {
      game = games.find((row) => String(row.gameId ?? row.matchId ?? "") === finished.id) || null;
    } else {
      game = games.find((row) => {
        const key = String(row.gameId ?? row.matchId ?? "");
        return key && !finished.baseline.has(key) && Number(row.gameCreation || 0) >= finished.previousTime;
      }) || null;
    }
    if (!game) return false;
    if (gameRemake(game)) return true;
    if (!gameHasFullRoster(game)) {
      const detail = normalizeHistoryGamePayload(await readGame(String(game.gameId ?? game.matchId ?? "")));
      if (!detail) return false;
      game = detail;
    }
    const participants = parseGameParticipants(game, champs);
    return participants.some((row) => row.puuid === String(localPuuid) && row.teamId != null);
  }

  function clearChampSelectCaches() {
    lastSelectSession = null;
    lastChampSelectLobbyKey = "";
    pendingChampOffer = null;
    confirmedLocalChampionId = 0;
    for (const key of Object.keys(ranksByPuuid)) delete ranksByPuuid[key];
    for (const key of Object.keys(rankRetryAt)) delete rankRetryAt[key];
    for (const key of Object.keys(puuidByIdentity)) delete puuidByIdentity[key];
    lobbyHistory.reset();
    clearLastGameState();
  }

  function adoptChampSelectSession(session) {
    if (!session) return session;
    if (champSelectLobbyChanged(lastSelectSession, session)) clearChampSelectCaches();
    const lobbyKey = champSelectLobbyKey(session);
    if (lobbyKey) lastChampSelectLobbyKey = lobbyKey;
    return session;
  }

  function rememberIdentity(player) {
    if (!player || !player.puuid) return;
    for (const key of identityKeys(player)) puuidByIdentity[key] = player.puuid;
    const fallback = identityKey(player);
    if (fallback) puuidByIdentity[fallback] = player.puuid;
  }

  function rememberRosterIdentities(roster) {
    for (const player of [...((roster && roster.blue) || []), ...((roster && roster.red) || [])]) {
      rememberIdentity(player);
    }
  }

  function scoutOptions() {
    const local = localIdentity();
    return {
      pendingPuuids: lobbyHistory.pendingPuuids(),
      resolvingIds,
      gameMode: (modeInfo && (modeInfo.gameMode || modeInfo.modeKey || modeInfo.label)) || "",
      lastGameLookup,
      localPuuid: local.localPuuid || "",
    };
  }

  function currentLastGameScope() {
    const { localPuuid } = localIdentity();
    const excludeGameId = matchGameId(matchKey);
    const lobbyKey = lastChampSelectLobbyKey || (excludeGameId ? `live:${excludeGameId}` : matchKey || "lobby");
    return {
      localPuuid: localPuuid || "",
      excludeGameId,
      scopeKey: `${localPuuid}:${lobbyKey}:${excludeGameId}`,
    };
  }

  function refreshLastGame(auth) {
    if (!auth || lastGameInflight) return;
    const scope = currentLastGameScope();
    if (!scope.localPuuid) return;
    if (lastGameScopeKey && lastGameScopeKey !== scope.scopeKey) clearLastGameState();
    lastGameScopeKey = scope.scopeKey;

    const now = lastGameNow();
    const hasLookup = Boolean(lastGameLookup && lastGameLookup.players && lastGameLookup.players.size);
    if (lastGameAwaitingFinish && finishedGameActive()) {
      if (now < lastGameFinishRetryAt) return;
    } else {
      if (hasLookup && lastGameSettledScope !== scope.scopeKey) lastGameSettledScope = scope.scopeKey;
      if (hasLookup) return;
      if (lastGameSettledScope === scope.scopeKey && lastGameRetryCount >= LAST_GAME_MAX_RETRIES) return;
      if (lastGameRetryCount > 0 && lastGameRetryCount < LAST_GAME_MAX_RETRIES && now < lastGameNextRetryAt) return;
    }

    const historyTimeout =
      Number(options.historyTimeoutMs) > 0 ? Number(options.historyTimeoutMs) : 2600;
    const scopeKey = scope.scopeKey;
    const fetchGen = lastGameFetchGen;
    const finished = finishedGameActive() ? finishedHistory : null;
    const scheduleFinishRetry = (awaiting) => {
      lastGameAwaitingFinish = Boolean(awaiting && finished);
      lastGameFinishRetryAt = lastGameAwaitingFinish
        ? lastGameNow() + postGameRetryDelay(lastGameNow() - finished.endedAt)
        : 0;
    };
    lastGameInflight = Promise.resolve()
      .then(async () => {
        const lookups = await champLookups();
        if (fetchGen !== lastGameFetchGen || currentLastGameScope().scopeKey !== scopeKey) return;
        const payload = await withTimeout(
          getMatchHistory(auth, scope.localPuuid),
          historyTimeout,
          "Last game history timed out",
        );
        if (fetchGen !== lastGameFetchGen || currentLastGameScope().scopeKey !== scopeKey) return;
        const details = new Map();
        const readGame = (gameId) => {
          const key = String(gameId);
          if (!details.has(key)) {
            details.set(key, withTimeout(
              Promise.resolve().then(() => getMatchHistoryGame(auth, gameId)),
              historyTimeout,
              "Last game detail timed out",
            ));
          }
          return details.get(key);
        };
        const champs = (lookups && lookups.champsByNumeric) || {};
        const lookup = await resolveLastGameLookupFromList(payload, {
          localPuuid: scope.localPuuid,
          excludeGameId: scope.excludeGameId,
          champByNumeric: champs,
          readGame,
        });
        let recorded = true;
        if (finished) {
          recorded = await finishedGameRecorded(finished, payload, scope.localPuuid, champs, readGame);
        }
        if (fetchGen !== lastGameFetchGen || currentLastGameScope().scopeKey !== scopeKey) return;
        scheduleFinishRetry(!recorded);
        // Keep the displayed game if a retry temporarily returns nothing.
        if (!(lastGameAwaitingFinish && !lookup && lastGameLookup)) lastGameLookup = lookup;
        if (lastGameAwaitingFinish) {
          lastGameRetryCount = 0;
          lastGameNextRetryAt = 0;
          lastGameSettledScope = "";
        } else if (lookup && lookup.players && lookup.players.size) {
          lastGameRetryCount = 0;
          lastGameNextRetryAt = 0;
          lastGameSettledScope = scopeKey;
        } else {
          lastGameRetryCount += 1;
          if (lastGameRetryCount >= LAST_GAME_MAX_RETRIES) {
            lastGameSettledScope = scopeKey;
          } else {
            lastGameNextRetryAt = lastGameNow() + LAST_GAME_RETRY_MS;
            lastGameSettledScope = "";
          }
        }
        lastRoster = decorateRoster(rebuildRosterFromCache());
        notifyLobby();
      })
      .catch(() => {
        if (fetchGen !== lastGameFetchGen || currentLastGameScope().scopeKey !== scopeKey) return;
        if (finished && (lastGameAwaitingFinish || !hasLookup)) {
          scheduleFinishRetry(true);
          return;
        }
        lastGameRetryCount += 1;
        if (lastGameRetryCount >= LAST_GAME_MAX_RETRIES) {
          lastGameSettledScope = scopeKey;
        } else {
          lastGameNextRetryAt = lastGameNow() + LAST_GAME_RETRY_MS;
          lastGameSettledScope = "";
        }
      })
      .finally(() => {
        if (fetchGen === lastGameFetchGen) lastGameInflight = null;
      });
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
      gameId: matchGameId(matchKey),
      phase: (lastSession && lastSession.phase) || "",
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
      ...(build.plan || {}),
      skillPath: build.skillPath || [],
      skillOrder: build.skillOrder || build.plan?.skillOrder || "",
      skills: build.skills || build.plan?.skills || [],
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

  const pickChampion = createChampionPicker(() => champSelect?.offer || champSelect?.bench, async (bench) => {
    const auth = await findAuth();
    if (!auth) throw new Error("League unavailable");
    const request = requestFor(auth);
    const [flow, select] = await Promise.all([getGameflow(auth), getChampSelect(auth)]);
    return { offer: bench ? readBench(flow, select) : await readChampionOffer(flow, select, request), request };
  });

  function requestFor(auth) {
    return (method, apiPath, body) => (options.lcuRequest || lcuRequest)(auth, method, apiPath, body);
  }

  function rankPlayers(roster, session) {
    const rows = [];
    const seen = new Set();
    const add = (player) => {
      const puuid = player && player.puuid;
      if (!puuid || seen.has(puuid)) return;
      seen.add(puuid);
      rows.push(player);
    };
    for (const player of lcuPlayers(session)) add(player);
    for (const player of [...((roster && roster.blue) || []), ...((roster && roster.red) || [])]) add(player);
    if (lastSelectSession) {
      for (const player of [...(lastSelectSession.myTeam || []), ...(lastSelectSession.theirTeam || [])]) add(player);
    }
    return rows;
  }

  async function refreshRanks(auth, roster, session) {
    const players = rankPlayers(roster, session);
    const now = Date.now();
    const pending = players.filter((player) => {
      const puuid = player && player.puuid;
      if (!puuid || ranksByPuuid[puuid]) return false;
      if (rankRetryAt[puuid] && rankRetryAt[puuid] > now) return false;
      if (isHiddenPlayer({ ...player, requirePuuid: false }) && !player.summonerName && !player.gameName && !player.riotId && !player.riotIdGameName) {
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
          if (payload) {
            ranksByPuuid[puuid] = parseRankedStats(payload);
            delete rankRetryAt[puuid];
            lastRoster = decorateRoster(rebuildRosterFromCache());
          } else {
            rankRetryAt[puuid] = Date.now() + 4000;
          }
        } catch (_error) {
          rankRetryAt[puuid] = Date.now() + 4000;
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

  function logTiming(label, ms) {
    if (typeof options.logTiming === "function" && Number.isFinite(ms)) options.logTiming(label, ms);
  }

  function refreshBuildInBackground(live, snapshot, mode, auth, settings) {
    const key = matchKey;
    const snapshotChampionId = Number(snapshot && snapshot.championNumericId) || 0;
    const buildStarted = Date.now();
    Promise.resolve()
      .then(async () => {
        if (options.userDataDir) await champLookups();
        if (key !== matchKey) return;
        await resolveChampionBuild(live, snapshot, mode);
        logTiming("buildArrivedMs", Date.now() - buildStarted);
        if (key !== matchKey) return;
        const activeChampionId =
          confirmedLocalChampionId ||
          Number(champSelect && champSelect.championNumericId) ||
          lastChampSelectId ||
          0;
        if (snapshotChampionId && activeChampionId && snapshotChampionId !== activeChampionId) return;
        if (!(lastLive && lastLive.inGame) && lastSelectSession && champSelect) {
          lastRoster = decorateRoster(rebuildRosterFromCache());
        }
        notifyLobby();
        await maybeAutoApply(auth, snapshot, settings);
        if (key !== matchKey) return;
        notifyLobby();
      })
      .catch(() => {
        if (key !== matchKey) return;
        if (!championBuild) championBuild = { ok: false, message: "Couldn't load a build from OP.GG" };
        notifyLobby();
      });
  }

  function sessionGameId(value) {
    const id = value && value.gameData && value.gameData.gameId;
    return id ? String(id) : "";
  }

  function sessionTeams(value) {
    const data = (value && value.gameData) || {};
    return {
      one: Array.isArray(data.teamOne) ? data.teamOne : Array.isArray(value && value.teamOne) ? value.teamOne : [],
      two: Array.isArray(data.teamTwo) ? data.teamTwo : Array.isArray(value && value.teamTwo) ? value.teamTwo : [],
    };
  }

  function rosterCount(value) {
    if (!value || value.waiting) return 0;
    return (value.blue || []).length + (value.red || []).length;
  }

  function clearActiveGame() {
    activeGame = null;
    activeGameRoster = null;
    activeGameSelect = null;
    activeGameFromLive = false;
  }

  function saveActiveGame(next, selection) {
    const oldId = sessionGameId(activeGame);
    const nextId = sessionGameId(next);
    if (activeGame && oldId && nextId && oldId !== nextId) clearActiveGame();
    if (!activeGame) {
      activeGame = { ...next };
      activeGameSelect = lastSession && lastSession.phase === "ChampSelect" && champSelectSessionActive(lastSelectSession)
        ? lastSelectSession
        : null;
      return;
    }
    const previousTeams = sessionTeams(activeGame);
    const nextTeams = sessionTeams(next);
    const merged = {
      ...activeGame,
      ...next,
      gameData: { ...(activeGame.gameData || {}), ...(next.gameData || {}) },
    };
    if (oldId && !nextId) merged.gameData.gameId = activeGame.gameData.gameId;
    merged.gameData.teamOne = nextTeams.one.length >= previousTeams.one.length ? nextTeams.one : previousTeams.one;
    merged.gameData.teamTwo = nextTeams.two.length >= previousTeams.two.length ? nextTeams.two : previousTeams.two;
    activeGame = merged;
  }

  // Preserve recovery when gameflow hangs and a different champ select has started.
  function isAnotherChampSelect(selection) {
    if (!activeGame || !champSelectSessionActive(selection)) return false;
    const currentId = sessionGameId(activeGame);
    if (currentId && selection.gameId) return String(selection.gameId) !== currentId;
    const key = (p) => String((p && (p.puuid || p.summonerId || p.summonerName || p.gameName)) || "");
    const incoming = selection.myTeam.map(key).filter(Boolean);
    if (activeGameSelect) {
      const previous = (activeGameSelect.myTeam || []).map(key).filter(Boolean);
      return Boolean(incoming.length && previous.length && incoming.some((id) => !previous.includes(id)));
    }
    const players = lcuPlayers(activeGame).filter(Boolean);
    const ids = new Set(players.map(key).filter(Boolean));
    return Boolean(incoming.length && ids.size && !incoming.some((id) => ids.has(id)));
  }

  function resolvePlayersGameflow(incoming, fresh, selection) {
    const available = Boolean(fresh && incoming && incoming.phase);
    if (available && IN_GAME_PHASES.has(incoming.phase)) {
      if (!(activeGameFromLive && incoming === activeGame)) {
        saveActiveGame(incoming, selection);
        activeGameFromLive = false;
      }
      return { gameflow: activeGame, fresh: true };
    }
    if (!activeGame) return { gameflow: incoming, fresh };
    if (available && (INACTIVE_GAMEFLOW_PHASES.has(incoming.phase) || incoming.phase === "ChampSelect")) {
      clearActiveGame();
      return { gameflow: incoming, fresh };
    }
    if (!available && isAnotherChampSelect(selection)) {
      clearActiveGame();
      return { gameflow: incoming, fresh };
    }
    if (available) return { gameflow: incoming, fresh };
    return { gameflow: activeGame, fresh: true };
  }

  function noteLcuEvent(event) {
    if (!event || event.eventType === "Delete") return;
    let next = null;
    if (event.uri === "/lol-gameflow/v1/session" && event.data && typeof event.data.phase === "string") {
      next = event.data;
    } else if (event.uri === "/lol-gameflow/v1/gameflow-phase" && typeof event.data === "string") {
      next = { phase: event.data };
    }
    if (!next || !next.phase) return;
    // Keep roster details when a phase-only event follows a full gameflow session.
    if (
      lcuGameflowEvent &&
      IN_GAME_PHASES.has(lcuGameflowEvent.phase) &&
      IN_GAME_PHASES.has(next.phase) &&
      (!sessionGameId(next) || !sessionGameId(lcuGameflowEvent) || sessionGameId(next) === sessionGameId(lcuGameflowEvent))
    ) {
      next = { ...lcuGameflowEvent, ...next, gameData: { ...(lcuGameflowEvent.gameData || {}), ...(next.gameData || {}) } };
      if (!sessionGameId(next) && sessionGameId(lcuGameflowEvent)) next.gameData.gameId = lcuGameflowEvent.gameData.gameId;
    }
    lcuGameflowEvent = next;
    lcuGameflowSeq += 1;
  }

  function decorateRoster(roster) {
    if (activeGame && lastSession && IN_GAME_PHASES.has(lastSession.phase)) {
      const gameRoster = Boolean(roster && !roster.waiting && !roster.champSelect && !roster.lobby && roster.inGame);
      if (activeGameRoster) {
        const lostOpponents = (activeGameRoster.red || []).length > 0 && !(roster && (roster.red || []).length);
        if (!gameRoster || rosterCount(roster) < rosterCount(activeGameRoster) || lostOpponents) {
          roster = activeGameRoster;
        } else {
          activeGameRoster = roster;
        }
      } else if (gameRoster && (roster.blue || []).length > 0 && (roster.red || []).length > 0) {
        activeGameRoster = roster;
      }
    }
    if (!roster || roster.waiting) return roster;
    if (roster.champSelect && lastSession?.phase !== "ChampSelect") {
      // During loading we may only have the previous picks, without a live roster yet.
      roster = { ...roster, champSelect: false, loading: true, status: "Loading" };
    }
    rememberRosterIdentities(roster);
    const scout = scoutOptions();
    // Include players waiting for a worker, before their requests are in flight.
    if (enriching) {
      for (const player of [...(roster.blue || []), ...(roster.red || [])]) {
        if (player.puuid && !player.hidden && !player.anonymous) scout.pendingPuuids.add(player.puuid);
      }
    }
    return attachLobbyScout(roster, lobbyHistory.snapshot(), scout);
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

  function localIdentity() {
    const you =
      [...((lastRoster && lastRoster.blue) || []), ...((lastRoster && lastRoster.red) || [])].find((player) => player && player.you) ||
      null;
    const selectYou =
      lastSelectSession && Array.isArray(lastSelectSession.myTeam)
        ? lastSelectSession.myTeam.find((player) => player && player.cellId === lastSelectSession.localPlayerCellId) ||
          lastSelectSession.myTeam[0]
        : null;
    return {
      localPuuid: (you && you.puuid) || (selectYou && selectYou.puuid) || "",
      localRiotId: (you && you.riotId) || "",
      localGameName: (you && you.gameName) || (selectYou && (selectYou.gameName || selectYou.riotIdGameName)) || "",
      localTagLine: (you && you.tagLine) || (selectYou && (selectYou.tagLine || selectYou.riotIdTagLine)) || "",
      localSummonerName: (selectYou && selectYou.summonerName) || "",
    };
  }

  function rememberSessionIdentities(session) {
    for (const player of lcuPlayers(session)) rememberIdentity(player);
    if (lastSelectSession) {
      for (const player of [...(lastSelectSession.myTeam || []), ...(lastSelectSession.theirTeam || [])]) {
        rememberIdentity(player);
      }
    }
  }


  function buildPreGameLobbyRoster() {
    return interpretLobbyRoster(preGameLobby, {
      region,
      patch: options.patch || "26.24",
      ranksByPuuid,
      puuidByIdentity,
      phase: (lastSession && lastSession.phase) || "Lobby",
    });
  }

  async function readPreGameLobby(auth) {
    const key = auth ? auth.port + ":" + auth.password : "";
    if (key !== preGameLobbyAuth) {
      preGameLobby = null;
      lobbySummoners.clear();
      preGameLobbyAuth = key;
    }
    if (!auth) return;
    const request = async (apiPath) => withTimeout(
      Promise.resolve().then(() => requestFor(auth)("GET", apiPath)),
      1200,
      "Lobby lookup timed out",
    );
    let lobby;
    try {
      lobby = await request("/lol-lobby/v2/lobby");
    } catch (error) {
      if (error && error.statusCode === 404) preGameLobby = null;
      return;
    }
    if (!lobby || !Array.isArray(lobby.members)) {
      preGameLobby = null;
      return;
    }
    const members = await Promise.all(lobby.members.filter(Boolean).map(async (member) => {
      if (member.gameName || member.riotId || member.summonerName) return member;
      const id = member.puuid || (member.summonerId ? String(member.summonerId) : "");
      if (!id) return member;
      let info = lobbySummoners.get(id);
      if (!info) {
        const endpoint = member.puuid
          ? "/lol-summoner/v2/summoners/puuid/" + encodeURIComponent(member.puuid)
          : "/lol-summoner/v1/summoners/" + encodeURIComponent(member.summonerId);
        try {
          info = await request(endpoint);
          if (info && typeof info === "object") lobbySummoners.set(id, info);
        } catch (_error) {
          info = null;
        }
      }
      if (!info) return member;
      return {
        ...member,
        puuid: member.puuid || info.puuid || "",
        gameName: info.gameName || "",
        tagLine: info.tagLine || "",
        summonerName: info.gameName ? "" : info.displayName || "",
      };
    }));
    preGameLobby = { ...lobby, members };
  }

  function rebuildRosterFromCache() {
    if (preGameLobby && lastSession && PRE_GAME_LOBBY_PHASES.has(lastSession.phase) && !matchKey) {
      return buildPreGameLobbyRoster();
    }
    if (!matchKey) return lastRoster;
    rememberSessionIdentities(lastSession);
    if (lastSession?.phase === "ChampSelect" && champSelectSessionActive(lastSelectSession)) {
      const champByNumeric = { ...(lastLookups.champsByNumeric || {}) };
      for (const player of [...(lastSelectSession.myTeam || []), ...(lastSelectSession.theirTeam || [])]) {
        const numericId =
          playerChampionNumericId(player, lastSelectSession) ||
          Number(player && (player.championId || player.championPickIntent)) ||
          0;
        if (numericId && !champByNumeric[numericId]) champByNumeric[numericId] = resolveChampion(numericId);
      }
      return interpretChampSelectRoster(lastSelectSession, {
        region,
        patch: options.patch || "26.24",
        ranksByPuuid,
        champByNumeric,
        gameModeLabel: modeInfo.label,
        gameModeRaw: modeInfo.gameMode,
        puuidByIdentity,
      });
    }
    if (lastLive && lastLive.inGame && lastLivePayload && trustLiveClientForPhase(lastSession, lastLive)) {
      const roster = interpretRoster(lastLivePayload, {
        region,
        patch: options.patch || "26.24",
        session: lastSession,
        ranksByPuuid,
        catalog,
        lcuReady: Boolean(clientConnected),
        puuidByIdentity,
        champByNumeric: lastLookups.champsByNumeric || {},
      });
      roster.gameMode = modeInfo.label !== "League" ? modeInfo.label : roster.gameMode;
      roster.custom = modeInfo.isCustom;
      return roster;
    }
    const gameflowRoster = interpretGameflowRoster(lastSession, {
      region,
      patch: options.patch || "26.24",
      ranksByPuuid,
      catalog,
      champByNumeric: lastLookups.champsByNumeric || {},
      resolveChampion,
      puuidByIdentity,
      gameModeLabel: modeInfo.label,
      gameModeRaw: modeInfo.gameMode,
      ...localIdentity(),
    });
    if (gameflowRoster) {
      gameflowRoster.gameMode = modeInfo.label !== "League" ? modeInfo.label : gameflowRoster.gameMode;
      gameflowRoster.custom = modeInfo.isCustom;
      return gameflowRoster;
    }
    if (lastSelectSession) {
      const champByNumeric = { ...(lastLookups.champsByNumeric || {}) };
      for (const player of [...(lastSelectSession.myTeam || []), ...(lastSelectSession.theirTeam || [])]) {
        const numericId =
          playerChampionNumericId(player, lastSelectSession) ||
          Number(player && (player.championId || player.championPickIntent)) ||
          0;
        if (numericId && !champByNumeric[numericId]) champByNumeric[numericId] = resolveChampion(numericId);
      }
      return interpretChampSelectRoster(lastSelectSession, {
        region,
        patch: options.patch || "26.24",
        ranksByPuuid,
        champByNumeric,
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
    decorateRoster(roster);
    Promise.resolve()
      .then(async () => {
        rememberSessionIdentities(lastSession);
        await resolveMissingPuuids(auth, roster);
        lastRoster = decorateRoster(rebuildRosterFromCache());
        notifyLobby();
        refreshLastGame(auth);
        await Promise.allSettled([
          refreshRanks(auth, lastRoster, lastSession),
          scoutRoster(auth, lastRoster),
        ]);
      })
      .catch(() => { /* Keep the available roster if identity resolution fails. */ })
      .finally(() => {
        enriching = false;
        resolvingIds = false;
        lastRoster = decorateRoster(rebuildRosterFromCache());
        notifyLobby();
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

  function applyChampSelectOffer(offer) {
    if (!offer || !champSelect || !modeInfo.isMayhem) return;
    const modeKey = statsModeFor(modeInfo);
    const statsIndex = champStatsMode === modeKey ? champStatsIndex : null;
    const rows = champSelectOptions({
      championNumericId: 0,
      benchChampionIds: offer.ids,
      resolveChampion,
      statsIndex,
    });
    const byId = new Map(rows.map((row) => [row.numericId, row]));
    champSelect.offer = {
      key: offer.key,
      actionKey: offer.actionKey,
      champions: offer.ids.map((id) => {
        const base = resolveChampion(id);
        const row = byId.get(id) || {};
        return {
          numericId: id,
          championId: base.championId || row.championId || "",
          name: base.name || row.championName || "",
          slug: base.slug || "",
          winRate: row.winRate || "",
          tier: row.tier || "",
          winRateLabel: row.winRateLabel || "—",
          tierLabel: row.tierLabel || "—",
          best: Boolean(row.best),
        };
      }),
    };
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
    if (pendingChampOffer) applyChampSelectOffer(pendingChampOffer);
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
        if (pendingChampOffer) applyChampSelectOffer(pendingChampOffer);
        notifyLobby();
      })
      .catch(() => {
        if (champStatsLoading === modeKey) champStatsLoading = "";
        refreshBenchOptions();
        if (pendingChampOffer) applyChampSelectOffer(pendingChampOffer);
        notifyLobby();
      });
  }

  function currentBuildSnapshot() {
    if (lastSelectSession && champSelect) return champSelectSnapshot(lastSelectSession) || champSelect;
    return lastBuildSnapshot;
  }

  function buildMatchesActiveSnapshot(snapshot) {
    const snapshotChampionId = Number(snapshot && snapshot.championNumericId) || 0;
    const activeChampionId =
      confirmedLocalChampionId ||
      Number(champSelect && champSelect.championNumericId) ||
      lastChampSelectId ||
      0;
    return !(snapshotChampionId && activeChampionId && snapshotChampionId !== activeChampionId);
  }

  async function resolveChampionBuild(live, snapshot, mode) {
    const key = matchKey;
    if (!buildMatchesActiveSnapshot(snapshot)) {
      return championBuild;
    }
    lastBuildLive = live;
    lastBuildSnapshot = snapshot;
    lastBuildMode = mode;
    const lookups = options.userDataDir ? await champLookups() : lastLookups;
    if (key !== matchKey) return championBuild;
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
      if (!buildMatchesActiveSnapshot(snapshot)) return championBuild;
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
    if (key !== matchKey) return championBuild;
    const externalBuilds = filterLiveBuilds(mode.modeKey, (loaded && loaded.builds) || []);
    const items = loaded && loaded.items
      ? { ...loaded.items, starter: uniqueStarterItems(loaded.items.starter || []) }
      : loaded && loaded.items;
    if (!buildMatchesActiveSnapshot(snapshot)) return championBuild;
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
    if (settings && (settings.autoImportRunes || settings.autoImportLoadout) && championBuild.allowRunes && championBuild.runes) {
      try {
        await applyRunes(request, championBuild.runes, { championName: championBuild.championName });
      } catch (_error) {
        /* leave the page as-is */
      }
    }
    if (
      settings &&
      (settings.autoImportSpells || settings.autoImportLoadout) &&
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

  async function readChampSelectSession(auth) {
    const fetchId = ++champSelectFetchSeq;
    const readOnce = () =>
      withTimeout(Promise.resolve().then(() => getChampSelect(auth)), 1800, "Champ select timed out");
    let session = null;
    let timedOut = false;
    try {
      session = await readOnce();
    } catch (error) {
      if (error && error.timedOut) {
        timedOut = true;
        try {
          session = await readOnce();
          timedOut = false;
        } catch (retryError) {
          timedOut = Boolean(retryError && retryError.timedOut);
        }
      }
    }
    if (!isFreshChampSelectFetch(fetchId, champSelectFetchSeq)) {
      return { session: null, fetchId, timedOut: true, stale: true };
    }
    return { session, fetchId, timedOut, stale: false };
  }

  function rememberConfirmedLocalChampion(session) {
    const championId = localChampionNumericId(session);
    if (championId > 0) confirmedLocalChampionId = championId;
    return championId;
  }

  function applyChampSelectResult(result) {
    const acceptIncoming = Boolean(result && result.session && !result.timedOut && !result.stale);
    const merged = mergeChampSelectSession({
      incoming: result && result.session,
      cached: lastSelectSession,
      confirmedChampionId: confirmedLocalChampionId,
      acceptIncoming,
    });
    if (acceptIncoming && merged) rememberConfirmedLocalChampion(merged);
    else if (merged && confirmedLocalChampionId > 0) rememberConfirmedLocalChampion(merged);
    return merged;
  }

  function localChampionFromRoster(roster) {
    if (!roster || roster.waiting) return confirmedLocalChampionId || 0;
    const you = [...(roster.blue || []), ...(roster.red || [])].find((player) => player && player.you);
    const numeric = Number(you && you.championNumericId) || 0;
    if (numeric > 0) return numeric;
    if (you && you.championId) {
      const mapped = championFromId(you.championId) || catalogChamp(you.championId);
      if (mapped && mapped.numericId) return Number(mapped.numericId);
    }
    return confirmedLocalChampionId || 0;
  }

  async function poll(pollOptions = {}) {
    const pollStarted = Date.now();
    let seenGameflowEvent = lcuGameflowSeq;
    const wsConnected = Boolean(pollOptions && pollOptions.wsConnected);
    const forceGameflow = Boolean(pollOptions && pollOptions.forceGameflow);
    const forceChampSelect = Boolean(pollOptions && pollOptions.forceChampSelect);
    let auth = null;
    let session = null;
    let freshSelect = null;
    let selectSession = lastSelectSession;
    let gameflowFresh = false;
    try {
      auth = await withTimeout(Promise.resolve().then(() => findAuth()), 2000, "League client lookup timed out");
    } catch (_error) {
      auth = null;
    }
    const nextAuthKey = auth && auth.port && auth.password ? `${auth.port}:${auth.password}` : "";
    if (nextAuthKey !== lastAuthKey) {
      lastAuthKey = nextAuthKey;
      lastGameflowAt = 0;
      if (!nextAuthKey) region = "";
    }
    lastAuth = auth;
    clientConnected = Boolean(auth);
    if (auth) {
      const fastInGame =
        !forceGameflow &&
        !forceChampSelect &&
        Boolean(lastLive && lastLive.inGame) &&
        Boolean(lastSession && IN_GAME_PHASES.has(lastSession.phase)) &&
        !shouldPollGameflowInGame(wsConnected, lastGameflowAt, pollStarted);

      if (fastInGame) {
        // The cached gameflow phase remains authoritative between gameflow reads.
        session = activeGame || lastSession;
        gameflowFresh = true;
      } else {
        const needRegion = !region;
        const skipChampSelect =
          !forceChampSelect &&
          Boolean(lastSession && IN_GAME_PHASES.has(lastSession.phase) && lastLive && lastLive.inGame);
        const regionStarted = Date.now();
        const gameflowStarted = Date.now();
        const champStarted = Date.now();
        const [regionSettled, gameflowSettled, champSettled] = await Promise.allSettled([
          needRegion
            ? withTimeout(Promise.resolve().then(() => getRegion(auth)), 1800, "Region lookup timed out")
            : Promise.resolve(null),
          withTimeout(Promise.resolve().then(() => getGameflow(auth)), 1800, "Gameflow timed out"),
          skipChampSelect ? Promise.resolve(null) : readChampSelectSession(auth),
        ]);
        if (needRegion) {
          logTiming("regionMs", Date.now() - regionStarted);
          if (regionSettled.status === "fulfilled") {
            const nextRegion = regionFromLocale(regionSettled.value);
            if (nextRegion) region = nextRegion;
          }
        }
        if (gameflowSettled.status === "fulfilled") {
          logTiming("gameflowMs", Date.now() - gameflowStarted);
          session = gameflowSettled.value;
          gameflowFresh = true;
          lastGameflowAt = Date.now();
        } else {
          logTiming("gameflowMs", Date.now() - gameflowStarted);
          session = null;
          gameflowFresh = false;
        }
        if (!skipChampSelect) {
          if (champSettled.status === "fulfilled") {
            logTiming("champSelectMs", Date.now() - champStarted);
            freshSelect = champSettled.value.session;
            const gameConfirmed = Boolean(gameflowFresh && session && IN_GAME_PHASES.has(session.phase));
            const gameRetained = Boolean(activeGame && !(gameflowFresh && session && session.phase) && !isAnotherChampSelect(freshSelect));
            if ((gameConfirmed || gameRetained) && lastSelectSession) {
              selectSession = lastSelectSession;
              freshSelect = null;
            } else {
              selectSession = applyChampSelectResult(champSettled.value);
            }
          } else {
            logTiming("champSelectMs", Date.now() - champStarted);
            selectSession = applyChampSelectResult({
              session: null,
              fetchId: champSelectFetchSeq,
              timedOut: true,
              stale: false,
            });
          }
        }
      }
    } else {
      session = null;
      selectSession = null;
    }

    // A gameflow websocket event received during this poll is newer than its earlier read.
    let latestGameflowEvent = null;
    const resolvePollGameflow = () => {
      if (seenGameflowEvent !== lcuGameflowSeq && lcuGameflowEvent) {
        seenGameflowEvent = lcuGameflowSeq;
        const event = lcuGameflowEvent;
        latestGameflowEvent = event;
        const sameGame = !sessionGameId(event) || !sessionGameId(session) || sessionGameId(event) === sessionGameId(session);
        if (session && sameGame && IN_GAME_PHASES.has(session.phase) && IN_GAME_PHASES.has(event.phase)) {
          const prev = sessionTeams(session);
          const next = sessionTeams(event);
          session = {
            ...session,
            ...event,
            gameData: {
              ...(session.gameData || {}),
              ...(event.gameData || {}),
              ...(sessionGameId(session) && !sessionGameId(event) ? { gameId: session.gameData.gameId } : {}),
              teamOne: next.one.length >= prev.one.length ? next.one : prev.one,
              teamTwo: next.two.length >= prev.two.length ? next.two : prev.two,
            },
          };
        } else {
          session = event;
        }
        gameflowFresh = true;
      }
      const resolved = resolvePlayersGameflow(session, gameflowFresh, selectSession);
      session = resolved.gameflow;
      gameflowFresh = resolved.fresh;
      if (activeGame && session && IN_GAME_PHASES.has(session.phase)) {
        if (lastSelectSession) selectSession = lastSelectSession;
        freshSelect = null;
      }
    };

    resolvePollGameflow();
    const offer = freshSelect && await withTimeout(
      readChampionOffer(session, freshSelect, requestFor(auth)), 600, "Champion options timed out",
    ).catch(() => null);
    const provisionalSession = reconcileGameflowSession({
      gameflow: session,
      gameflowFresh,
      champSelect: selectSession,
      liveTrusted: false,
      previous: lastSession,
    });
    let payload = null;
    const idleWithoutClient = !auth && !(lastLive && lastLive.inGame);
    const allowLiveFetch =
      shouldFetchLiveClient(provisionalSession, selectSession) &&
      (!idleWithoutClient || shouldPollLiveClientWhenIdle(lastIdleLiveCheckAt, pollStarted));
    if (allowLiveFetch) {
      if (idleWithoutClient) lastIdleLiveCheckAt = pollStarted;
      try {
        payload = await withTimeout(Promise.resolve().then(() => fetchLive()), 1200, "Live client timed out");
      } catch (_error) {
        payload = null;
      }
      if (!payload && lastLive && lastLive.inGame) {
        // Force a fresh gameflow check on the next poll if the game may have ended.
        lastGameflowAt = 0;
      }
    }

    resolvePollGameflow();
    const liveParsed = payload ? interpretLiveData(payload) : { inGame: false, isMayhem: false, items: [], abilities: {} };
    const livePhase = latestGameflowEvent ? session : provisionalSession;
    const liveTrusted = trustLiveClientForPhase(livePhase, liveParsed);
    const live = liveTrusted ? liveParsed : { ...liveParsed, inGame: false };
    // Detect loading when the Live Client API starts before LCU reports a gameflow phase.
    if (!activeGame && liveTrusted && !(gameflowFresh && session && session.phase)) {
      saveActiveGame(
        lastSession && IN_GAME_PHASES.has(lastSession.phase) ? lastSession : { phase: "GameStart" },
        selectSession,
      );
      activeGameFromLive = true;
      session = activeGame;
      gameflowFresh = true;
    }
    if (activeGameFromLive && !liveTrusted) {
      clearActiveGame();
      session = null;
      gameflowFresh = false;
    }
    session = reconcileGameflowSession({
      gameflow: session,
      gameflowFresh,
      champSelect: selectSession,
      liveTrusted,
      previous: lastSession,
    });
    const previousPhase = lastSession && lastSession.phase;
    const nextPhase = session && session.phase;
    trackHistoryGame(session, live);
    if (nextPhase === "ChampSelect" && INACTIVE_GAMEFLOW_PHASES.has(previousPhase)) {
      clearChampSelectCaches();
    }
    const inChampSelect = Boolean(session && session.phase === "ChampSelect" && selectSession);
    const inGamePhase = Boolean(
      session && (session.phase === "InProgress" || session.phase === "GameStart" || session.phase === "Reconnect"),
    );
    champSelect = inChampSelect ? champSelectSnapshot(selectSession) : null;
    modeInfo = detectGameMode({ gameflow: session, champSelect: inChampSelect ? selectSession : null, live });
    options.onSpellCheck?.(inChampSelect && !live.inGame ? selectSession : null, modeInfo);
    const settings = typeof options.getSettings === "function" ? options.getSettings() : {};
    lastLivePayload = liveTrusted ? payload : null;
    lastSession = session;
    const lockedToGame = Boolean(activeGame && session && IN_GAME_PHASES.has(session.phase));
    if (lockedToGame && lastSelectSession) {
      selectSession = lastSelectSession;
    } else if (selectSession) {
      selectSession = adoptChampSelectSession(selectSession);
      lastSelectSession = selectSession;
      if (session && session.phase === "ChampSelect") rememberConfirmedLocalChampion(selectSession);
    }
    rememberSessionIdentities(session);

    if (live.inGame) {
      const gameId = (session && session.gameData && session.gameData.gameId) || "pending";
      resetMatch(`live-${gameId}`);
      benchOptions = [];
      lastChampSelectId = 0;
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
          champByNumeric: lastLookups.champsByNumeric || {},
        }),
      );
      roster.gameMode = modeInfo.label !== "League" ? modeInfo.label : roster.gameMode;
      roster.custom = modeInfo.isCustom;
      lastRoster = roster;
      startEnrich(auth, roster);
      refreshBuildInBackground(live, champSelect, modeInfo, auth, settings);
      logTiming("pollMs", Date.now() - pollStarted);
      logTiming("championPublishedMs", Date.now() - pollStarted);
      return currentSnapshot();
    }

    if (inChampSelect && champSelect) {
      if (offer && modeInfo.isMayhem) {
        pendingChampOffer = offer;
        applyChampSelectOffer(offer);
      } else {
        pendingChampOffer = null;
        if (freshSelect) champSelect.bench = readBench(session, freshSelect);
      }
      const nextChampId = Number(champSelect.championNumericId) || 0;
      const championChanged = Boolean(lastChampSelectId && nextChampId && lastChampSelectId !== nextChampId);
      resetMatch(`select-${champSelect.queueId}-${nextChampId}`);
      if (championChanged) {
        championBuild = null;
        selectedBuildSlug = "";
        selectedSkillId = "";
        lastAutoKey = "";
      }
      if (nextChampId) lastChampSelectId = nextChampId;
      refreshChampStatsInBackground();
      const mapped = resolveChampion(nextChampId);
      lastLive = { ...live, inGame: false, championName: (mapped && mapped.name) || "" };
      lastBuildLive = lastLive;
      lastBuildSnapshot = champSelect;
      lastBuildMode = modeInfo;
      const champByNumeric = { ...(lastLookups.champsByNumeric || {}) };
      for (const player of [...(selectSession.myTeam || []), ...(selectSession.theirTeam || [])]) {
        const numericId =
          playerChampionNumericId(player, selectSession) ||
          Number(player && (player.championId || player.championPickIntent)) ||
          0;
        if (numericId && !champByNumeric[numericId]) champByNumeric[numericId] = resolveChampion(numericId);
      }
      lastRoster = decorateRoster(
        interpretChampSelectRoster(selectSession, {
          region,
          patch: options.patch || "26.24",
          ranksByPuuid,
          champByNumeric,
          gameModeLabel: modeInfo.label,
          gameModeRaw: modeInfo.gameMode,
          puuidByIdentity,
        }),
      );
      startEnrich(auth, lastRoster);
      refreshBuildInBackground(live, champSelect, modeInfo, auth, settings);
      logTiming("pollMs", Date.now() - pollStarted);
      logTiming("championPublishedMs", Date.now() - pollStarted);
      return currentSnapshot();
    }

    if (inGamePhase) {
      const gameId = (session && session.gameData && session.gameData.gameId) || "pending";
      resetMatch(`live-${gameId}`);
      benchOptions = [];
      lastLive = {
        ...live,
        championName: live.championName || (lastLive && lastLive.championName) || "",
      };
      const roster = decorateRoster(rebuildRosterFromCache());
      if (roster && !roster.waiting) {
        lastRoster = roster;
        startEnrich(auth, roster);
      } else if (lastRoster && !lastRoster.waiting) {
        lastRoster = decorateRoster(lastRoster);
        startEnrich(auth, lastRoster);
      } else {
        lastRoster = roster || lastRoster;
      }
      const loadingChampionId = localChampionFromRoster(lastRoster);
      const loadingChampionChanged = Boolean(
        loadingChampionId && lastChampSelectId && loadingChampionId !== lastChampSelectId,
      );
      if (loadingChampionId) {
        lastChampSelectId = loadingChampionId;
        confirmedLocalChampionId = loadingChampionId;
      }
      const mappedLoading = loadingChampionId ? resolveChampion(loadingChampionId) : null;
      if (mappedLoading && mappedLoading.name) {
        lastLive = { ...lastLive, championName: mappedLoading.name };
      }
      if (loadingChampionChanged) {
        championBuild = null;
        selectedBuildSlug = "";
        selectedSkillId = "";
        lastAutoKey = "";
      }
      const loadingSnapshot =
        champSelect ||
        (lastSelectSession && champSelectSnapshot(lastSelectSession)) ||
        (loadingChampionId ? { championNumericId: loadingChampionId } : null);
      refreshBuildInBackground(live, loadingSnapshot, modeInfo, auth, settings);
      logTiming("pollMs", Date.now() - pollStarted);
      logTiming("championPublishedMs", Date.now() - pollStarted);
      return currentSnapshot();
    }

    resetMatch("");
    lastBuildLive = live;
    lastBuildSnapshot = null;
    lastBuildMode = modeInfo;
    championBuild = null;
    champSelect = null;
    benchOptions = [];
    champStatsIndex = null;
    champStatsMode = "";
    lastSelectSession = null;
    confirmedLocalChampionId = 0;
    lastLive = live;
    lastRoster = emptyRoster({ region, patch: options.patch || "26.24" });
    if (options.readLobby && auth && session && PRE_GAME_LOBBY_PHASES.has(session.phase)) {
      await readPreGameLobby(auth);
      lastRoster = decorateRoster(buildPreGameLobbyRoster());
      if (!lastRoster.waiting) startEnrich(auth, lastRoster);
    } else {
      preGameLobby = null;
    }
    logTiming("pollMs", Date.now() - pollStarted);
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
    noteLcuEvent,
    isGameActive: () => Boolean(activeGame),
    currentAuth: () => lastAuth,
    setCatalog,
    ranksByPuuid,
    currentBuild,
    currentRoster,
    currentSnapshot,
    requestFor,
    pickChampion,
    selectBuild,
    lobbyHistory,
    localIdentity,
    rebuildChampionBuild: () => resolveChampionBuild(lastBuildLive, currentBuildSnapshot(), lastBuildMode || modeInfo),
  };
}

module.exports = {
  createLiveMatch,
};
