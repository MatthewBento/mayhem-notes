"use strict";

const { parseLcuMatchHistory, parseNormalizedHistory, HISTORY_LIMIT } = require("../shared/matchHistory");

const CACHE_TTL_MS = 8 * 60 * 1000;
const FAIL_TTL_MS = 20 * 1000;
const MAX_CONCURRENCY = 3;
const REQUEST_TIMEOUT_MS = 2600;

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

function createLobbyHistory(options = {}) {
  const cache = new Map();
  const inflight = new Map();
  const ttl = Number(options.ttlMs) > 0 ? Number(options.ttlMs) : CACHE_TTL_MS;
  const failTtl = Number(options.failTtlMs) > 0 ? Number(options.failTtlMs) : FAIL_TTL_MS;
  const concurrency = Number(options.concurrency) > 0 ? Number(options.concurrency) : MAX_CONCURRENCY;
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : REQUEST_TIMEOUT_MS;
  const now = typeof options.now === "function" ? options.now : () => Date.now();

  function cached(puuid) {
    const row = cache.get(puuid);
    if (!row) return null;
    const age = now() - row.fetchedAt;
    const limit = row.value && row.value.status === "unavailable" ? failTtl : ttl;
    if (age > limit) {
      cache.delete(puuid);
      return null;
    }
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

    const job = (async () => {
      try {
        if (!auth || typeof options.readMatchHistory !== "function") {
          const value = { status: "unavailable", reason: "History unavailable", matches: [], source: "" };
          cache.set(puuid, { fetchedAt: now(), value });
          return value;
        }
        const payload = await withTimeout(
          Promise.resolve().then(() => options.readMatchHistory(auth, puuid)),
          timeoutMs,
          "History unavailable · client timed out",
        );
        if (!payload) {
          const value = { status: "unavailable", reason: "History unavailable", matches: [], source: "lcu" };
          cache.set(puuid, { fetchedAt: now(), value });
          return value;
        }
        const matches = parseLcuMatchHistory(payload, { puuid, champByNumeric, limit: HISTORY_LIMIT });
        const value = {
          status: matches.length ? "ok" : "empty",
          reason: matches.length ? "" : "No recent games",
          matches,
          source: "lcu",
        };
        cache.set(puuid, { fetchedAt: now(), value });
        return value;
      } catch (error) {
        const statusCode = error && error.statusCode;
        const timedOut = Boolean(error && error.timedOut) || /timed out/i.test(String(error && error.message));
        const reason = statusCode === 429
          ? "History unavailable · client busy"
          : timedOut
            ? "History unavailable · client timed out"
            : "History unavailable";
        const value = { status: "unavailable", reason, matches: [], source: "lcu" };
        cache.set(puuid, { fetchedAt: now(), value });
        return value;
      } finally {
        inflight.delete(puuid);
      }
    })();
    inflight.set(puuid, job);
    return job;
  }

  async function refresh(auth, players, champByNumeric, hooks = {}) {
    const visible = (players || []).filter((player) => player && player.puuid && !player.hidden && !player.anonymous);
    const histories = {};
    await mapPool(visible, async (player) => {
      histories[player.puuid] = await loadOne(auth, player, champByNumeric);
      if (typeof hooks.onPlayer === "function") {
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
    cache.clear();
    inflight.clear();
  }

  return {
    refresh,
    seed,
    snapshot,
    cached,
    pendingPuuids,
    isFetching,
    reset,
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
  withTimeout,
  createLobbyHistory,
};
