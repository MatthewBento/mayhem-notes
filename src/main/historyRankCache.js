"use strict";

const fs = require("fs");
const path = require("path");

const CACHE_LIMIT = 400;
const MAX_AGE_MS = 12 * 60 * 60 * 1000;

function cacheFile(userDataDir) {
  return path.join(userDataDir, "history-rank-cache.json");
}

function readRankCache(userDataDir) {
  if (!userDataDir) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(cacheFile(userDataDir), "utf8"));
    return parsed && typeof parsed.ranks === "object" && parsed.ranks ? parsed.ranks : {};
  } catch (_error) {
    return {};
  }
}

function writeRankCache(userDataDir, ranks) {
  if (!userDataDir) return;
  try {
    fs.mkdirSync(userDataDir, { recursive: true });
    const keys = Object.keys(ranks);
    const trimmed =
      keys.length <= CACHE_LIMIT
        ? ranks
        : Object.fromEntries(
            keys
              .sort((a, b) => (ranks[b]?.savedAt || 0) - (ranks[a]?.savedAt || 0))
              .slice(0, CACHE_LIMIT)
              .map((key) => [key, ranks[key]]),
          );
    const file = cacheFile(userDataDir);
    const temp = file + "." + process.pid + ".tmp";
    fs.writeFileSync(temp, JSON.stringify({ ranks: trimmed }));
    fs.renameSync(temp, file);
  } catch (_error) {
    // Cache is best effort.
  }
}

function freshRank(entry, now = Date.now()) {
  return Boolean(entry && entry.rank && now - (entry.savedAt || 0) < MAX_AGE_MS);
}

module.exports = { readRankCache, writeRankCache, freshRank, MAX_AGE_MS };
