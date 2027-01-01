"use strict";

const { parseLcuMatchHistory, parseNormalizedHistory, HISTORY_LIMIT } = require("../shared/matchHistory");

const CACHE_TTL_MS = 8 * 60 * 1000;
const FAIL_TTL_MS = 20 * 1000;
const MAX_CONCURRENCY = 3;
const REQUEST_TIMEOUT_MS = 2600;
const POST_GAME_WINDOW_MS = 15 * 60 * 1000;

function withTimeout(promise, ms, message) {
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error(message || "League client timed out");
      error.timedOut = true;
      reject(error);
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function postGameRetryDelay(elapsed) {
  if (elapsed < 60 * 1000) return 5000;
  if (elapsed < 5 * 60 * 1000) return 10000;
  return 30000;
}

function createLobbyHistory(options = {}) {
  const cache = new Map();
  const inflight = new Map();
  let generation = 0;
  let finishedGames = [];
  const ttl = Number(options.ttlMs) > 0 ? Number(options.ttlMs) : CACHE_TTL_MS;
  const failTtl = Number(options.failTtlMs) > 0 ? Number(options.failTtlMs) : FAIL_TTL_MS;
  const concurrency = Number(options.concurrency) > 0 ? Number(options.concurrency) : MAX_CONCURRENCY;
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : REQUEST_TIMEOUT_MS;
  const now = typeof options.now === "function" ? options.now : () => Date.now();

  function historyComplete(puuid, game, value) {
    if (!value || value.status === "unavailable") return false;
    const matches = Array.isArray(value.matches) ? value.matches : [];
    if (game.id) return matches.some((match) => String(match.gameId) === game.id);
    const before = game.baseline.get(puuid);
    if (before) return matches.some((match) => !before.has(String(match.gameId)));
    return now() - game.endedAt >= 60 * 1000;
  }

  function pendingGame(puuid, value) {
    for (let i = finishedGames.length - 1; i >= 0; i -= 1) {
      const game = finishedGames[i];
      if (now() - game.endedAt >= POST_GAME_WINDOW_MS) continue;
      if (game.players.size && !game.players.has(String(puuid))) continue;
      if (!historyComplete(puuid, game, value)) return game;
    }
    return null;
  }

  function cached(puuid) {
    const row = cache.get(puuid);
    if (!row) return null;
    const age = now() - row.fetchedAt;
    const limit = row.value && row.value.status === "unavailable" ? failTtl : ttl;
    if (age > limit) {
      cache.delete(puuid);
      return null;
    }
    if (row.retryAt && now() >= row.retryAt && pendingGame(puuid, row.value)) return null;
    return row.value;
  }

  async function mapPool(items, worker) {
    const list = Array.isArray(items) ? items : [];
    const results = new Array(list.length);
    let next = 0;
    async function run() {
      while (next < list.length) {
        const index = next;
        next += 1;
        results[index] = await worker(list[index], index);
      }
    }
    const workers = Array.from({ length: Math.min(concurrency, list.length) }, () => run());
    await Promise.all(workers);
    return results;
  }

  async function loadOne(auth, player, champByNumeric) {
    const puuid = player && player.puuid;
    if (!puuid) {
      return { status: "unavailable", reason: "History unavailable", matches: [], source: "" };
    }
    const hit = cached(puuid);
    if (hit) return hit;
    if (inflight.has(puuid)) return inflight.get(puuid);

    const gen = generation;
    const store = (value) => {
      if (gen !== generation) return value;
      const previous = cache.get(puuid);
      let stored = value;
      // A failed post-game retry should not erase the stats already on screen.
      if (
        value.status === "unavailable" &&
        previous &&
        previous.retryAt &&
        previous.value &&
        previous.value.status !== "unavailable"
      ) {
        stored = previous.value;
      }
      const pending = pendingGame(puuid, value);
      const fetchedAt = now();
      // Keep the original expiry if repeated retries fail.
      const row = {
        fetchedAt: stored !== value && previous ? previous.fetchedAt : fetchedAt,
        value: stored,
        retryAt: pending ? fetchedAt + postGameRetryDelay(fetchedAt - pending.endedAt) : 0,
      };
      cache.set(puuid, row);
      return stored;
    };

    const job = (async () => {
      try {
        if (!auth || typeof options.readMatchHistory !== "function") {
          return store({ status: "unavailable", reason: "History unavailable", matches: [], source: "" });
        }
        const payload = await withTimeout(
          Promise.resolve().then(() => options.readMatchHistory(auth, puuid)),
          timeoutMs,
          "History unavailable · client timed out",
        );
        if (!payload) {
          return store({ status: "unavailable", reason: "History unavailable", matches: [], source: "lcu" });
        }
        const matches = parseLcuMatchHistory(payload, { puuid, champByNumeric, limit: HISTORY_LIMIT });
        return store({
          status: matches.length ? "ok" : "empty",
          reason: matches.length ? "" : "No recent games",
          matches,
          source: "lcu",
        });
      } catch (error) {
        const statusCode = error && error.statusCode;
        const timedOut = Boolean(error && error.timedOut) || /timed out/i.test(String(error && error.message));
        const reason = statusCode === 429
          ? "History unavailable · client busy"
          : timedOut
            ? "History unavailable · client timed out"
            : "History unavailable";
        return store({ status: "unavailable", reason, matches: [], source: "lcu" });
      }
    })();
    const tracked = job.finally(() => {
      if (inflight.get(puuid) === tracked) inflight.delete(puuid);
    });
    inflight.set(puuid, tracked);
    return tracked;
  }

  async function refresh(auth, players, champByNumeric, hooks = {}) {
    const visible = (players || []).filter((player) => player && player.puuid && !player.hidden && !player.anonymous);
    const histories = {};
    const gen = generation;
    await mapPool(visible, async (player) => {
      if (gen !== generation) return;
      histories[player.puuid] = await loadOne(auth, player, champByNumeric);
      if (gen === generation && typeof hooks.onPlayer === "function") {
        try {
          hooks.onPlayer(player.puuid, histories[player.puuid]);
        } catch (_error) {
          /* renderer updates must not break scouting */
        }
      }
    });
    return histories;
  }

  function seed(puuid, history) {
    if (!puuid) return;
    const matches = parseNormalizedHistory(history, { limit: HISTORY_LIMIT });
    cache.set(puuid, {
      fetchedAt: now(),
      value: {
        status: matches.length ? "ok" : "empty",
        reason: matches.length ? "" : "No recent games",
        matches,
        source: "sim",
      },
    });
  }

  function snapshot() {
    const out = {};
    for (const [puuid, row] of cache.entries()) out[puuid] = row.value;
    return out;
  }

  function pendingPuuids() {
    return new Set(inflight.keys());
  }

  function isFetching(puuid) {
    return Boolean(puuid && inflight.has(puuid));
  }

  function reset() {
    generation += 1;
    cache.clear();
    inflight.clear();
  }

  function finishGame(id, players) {
    const baseline = new Map();
    for (const [puuid, row] of cache.entries()) {
      if (row.value && row.value.status !== "unavailable") {
        baseline.set(puuid, new Set((row.value.matches || []).map((match) => String(match.gameId))));
      }
    }
    finishedGames = finishedGames.filter((game) => now() - game.endedAt < POST_GAME_WINDOW_MS);
    finishedGames.push({ id: String(id || ""), players: new Set(players || []), endedAt: now(), baseline });
    finishedGames = finishedGames.slice(-5);
    reset();
  }

  return {
    refresh,
    seed,
    snapshot,
    cached,
    pendingPuuids,
    isFetching,
    reset,
    finishGame,
    CACHE_TTL_MS: ttl,
    MAX_CONCURRENCY: concurrency,
    REQUEST_TIMEOUT_MS: timeoutMs,
  };
}

module.exports = {
  CACHE_TTL_MS,
  FAIL_TTL_MS,
  MAX_CONCURRENCY,
  REQUEST_TIMEOUT_MS,
  POST_GAME_WINDOW_MS,
  postGameRetryDelay,
  withTimeout,
  createLobbyHistory,
};
