"use strict";

const { parseLcuMatchHistory, parseNormalizedHistory, HISTORY_LIMIT } = require("../shared/matchHistory");

const CACHE_TTL_MS = 8 * 60 * 1000;
const MAX_CONCURRENCY = 3;

function createLobbyHistory(options = {}) {
  const cache = new Map();
  const inflight = new Map();
  const ttl = Number(options.ttlMs) > 0 ? Number(options.ttlMs) : CACHE_TTL_MS;
  const concurrency = Number(options.concurrency) > 0 ? Number(options.concurrency) : MAX_CONCURRENCY;
  const now = typeof options.now === "function" ? options.now : () => Date.now();

  function cached(puuid) {
    const row = cache.get(puuid);
    if (!row) return null;
    if (now() - row.fetchedAt > ttl) {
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
        const payload = await options.readMatchHistory(auth, puuid);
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
        const reason = statusCode === 429 ? "History unavailable · client busy" : "History unavailable";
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

  async function refresh(auth, players, champByNumeric) {
    const visible = (players || []).filter((player) => player && player.puuid && !player.hidden && !player.anonymous);
    const histories = {};
    await mapPool(visible, async (player) => {
      histories[player.puuid] = await loadOne(auth, player, champByNumeric);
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

  return { refresh, seed, snapshot, cached, CACHE_TTL_MS: ttl, MAX_CONCURRENCY: concurrency };
}

module.exports = {
  CACHE_TTL_MS,
  MAX_CONCURRENCY,
  createLobbyHistory,
};
