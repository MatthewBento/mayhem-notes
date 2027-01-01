"use strict";

const fs = require("fs");
const path = require("path");
const { getCachedGame, putCachedGame, deleteCachedGame, readStore } = require("./historyGameCache");
const {
  isValidHistoryGame,
  shapeMatchHistoryGame,
  shapeFallbackFromMatch,
  localHintFromMatch,
} = require("../shared/historyGameDetail");
const { bundledChampByNumeric } = require("../shared/championPortrait");
const { parseRankedStats } = require("../shared/ranks");
const { readRankCache, writeRankCache, freshRank } = require("./historyRankCache");

function simFixturePath(gameId) {
  const root = path.join(__dirname, "..", "..");
  const rich = path.join(root, "fixtures/lcu/match-history-game-rich.json");
  if (String(gameId) === "991001" && fs.existsSync(rich)) return rich;
  const slim = path.join(root, "fixtures/lcu/match-history-game-77001.json");
  if (String(gameId) === "991002" && fs.existsSync(slim)) return slim;
  return "";
}

async function loadSimFixture(gameId) {
  const file = simFixturePath(gameId);
  if (!file) return null;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (_error) {
    return null;
  }
}

function createHistoryGameService(options = {}) {
  const {
    userDataDir,
    simDesktop,
    readAuth = async () => null,
    readGame = async () => null,
    readLocalPuuid = async () => "",
    readChampByNumeric = () => bundledChampByNumeric,
    readRankedStats = null,
    simRanks = null,
  } = options;

  const memoryRanks = new Map();

  function playersOf(detail) {
    if (!detail) return [];
    return [].concat(detail.ally?.players || [], detail.enemy?.players || []);
  }

  function stripPuuids(detail) {
    for (const player of playersOf(detail)) delete player.puuid;
    return detail;
  }

  // Adds current solo/flex ranks per player. Never throws: when the League
  // client is offline, cached ranks are used and the rest stay unknown.
  async function attachRanks(detail) {
    const players = playersOf(detail);
    if (!players.length) return detail;
    if (simDesktop && simRanks) {
      for (const player of players) {
        const rank = simRanks[player.puuid] || simRanks[player.riotId] || null;
        if (rank) player.rank = rank;
      }
      return stripPuuids(detail);
    }
    const disk = readRankCache(userDataDir);
    let dirty = false;
    let auth;
    const authOnce = async () => {
      if (auth === undefined) {
        try {
          auth = readRankedStats ? await readAuth() : null;
        } catch (_error) {
          auth = null;
        }
      }
      return auth;
    };
    const lookup = async (puuid) => {
      if (memoryRanks.has(puuid)) return memoryRanks.get(puuid);
      if (freshRank(disk[puuid])) {
        memoryRanks.set(puuid, disk[puuid].rank);
        return disk[puuid].rank;
      }
      const client = await authOnce();
      if (!client) return disk[puuid]?.rank || null;
      try {
        const payload = await readRankedStats(client, puuid);
        if (!payload) return disk[puuid]?.rank || null;
        const rank = parseRankedStats(payload);
        memoryRanks.set(puuid, rank);
        disk[puuid] = { rank, savedAt: Date.now() };
        dirty = true;
        return rank;
      } catch (_error) {
        return disk[puuid]?.rank || null;
      }
    };
    const puuids = [...new Set(players.map((player) => player.puuid).filter(Boolean))];
    const found = new Map();
    await Promise.all(
      puuids.map(async (puuid) => {
        const rank = await lookup(puuid);
        if (rank) found.set(puuid, rank);
      }),
    );
    if (dirty) writeRankCache(userDataDir, disk);
    for (const player of players) {
      const rank = player.puuid ? found.get(player.puuid) : null;
      if (rank) {
        player.rank = {
          solo: rank.solo,
          flex: rank.flex,
          soloTier: rank.soloTier,
          flexTier: rank.flexTier,
        };
      }
    }
    return stripPuuids(detail);
  }

  async function withRanks(result) {
    if (result && result.detail) {
      try {
        await attachRanks(result.detail);
      } catch (_error) {
        stripPuuids(result.detail);
      }
    }
    return result;
  }

  async function fetchGameDetail(input = {}) {
    const gameId = String(input.gameId || "").trim();
    const match = input.match && typeof input.match === "object" ? input.match : null;
    const hint = { ...localHintFromMatch(match), puuid: String(input.puuid || "").trim() };
    if (!hint.puuid) {
      try {
        hint.puuid = String(await readLocalPuuid()) || "";
      } catch (_error) {
        hint.puuid = "";
      }
    }

    const fallback = () => ({
      ok: Boolean(shapeFallbackFromMatch(match)),
      source: "fallback",
      detail: shapeFallbackFromMatch(match),
      error: gameId ? "League client unavailable for this game." : "",
    });

    if (!gameId) {
      return withRanks(fallback());
    }

    let champByNumeric = bundledChampByNumeric;
    let championsLoaded = false;
    const loadChampions = async () => {
      if (!championsLoaded) {
        championsLoaded = true;
        try {
          champByNumeric = { ...bundledChampByNumeric, ...(await readChampByNumeric()) };
        } catch (_error) {
          champByNumeric = bundledChampByNumeric;
        }
      }
      return champByNumeric;
    };
    const shape = async (payload) =>
      shapeMatchHistoryGame(payload, { gameId, localHint: hint, champByNumeric: await loadChampions() });

    let raw = userDataDir ? getCachedGame(userDataDir, gameId) : null;
    let detail = raw && isValidHistoryGame(raw) ? await shape(raw) : null;
    if (userDataDir && !detail) {
      const games = readStore(userDataDir);
      if (games && Object.prototype.hasOwnProperty.call(games, gameId)) {
        deleteCachedGame(userDataDir, gameId);
      }
      raw = null;
    }
    let source = raw ? "cache" : "";

    if (!raw && simDesktop) {
      raw = await loadSimFixture(gameId);
      if (raw) {
        source = "sim";
        detail = await shape(raw);
      }
    }

    if (!raw) {
      const auth = await readAuth();
      if (!auth) {
        const result = fallback();
        if (!result.detail) result.error = "League client is not running.";
        return withRanks(result);
      }
      try {
        raw = await readGame(auth, gameId);
        source = "lcu";
      } catch (_error) {
        const result = fallback();
        result.error = "Could not load this game from the League client.";
        return withRanks(result);
      }
      detail = isValidHistoryGame(raw) ? await shape(raw) : null;
      if (userDataDir && detail) {
        putCachedGame(userDataDir, gameId, raw);
      }
    }

    if (!detail) {
      const result = fallback();
      result.error = result.detail ? "" : "Match data was incomplete.";
      return withRanks(result);
    }

    return withRanks({ ok: true, source, detail, error: "" });
  }

  return { fetchGameDetail };
}

module.exports = {
  createHistoryGameService,
  loadSimFixture,
};
