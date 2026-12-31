"use strict";

const fs = require("fs");
const path = require("path");

const CACHE_LIMIT = 60;

function cacheFile(userDataDir) {
  return path.join(userDataDir, "history-game-cache.json");
}

function readStore(userDataDir) {
  try {
    const parsed = JSON.parse(fs.readFileSync(cacheFile(userDataDir), "utf8"));
    return parsed && typeof parsed.games === "object" ? parsed.games : {};
  } catch (_error) {
    return {};
  }
}

function writeStore(userDataDir, games) {
  fs.mkdirSync(userDataDir, { recursive: true });
  const file = cacheFile(userDataDir);
  const temp = `${file}.${process.pid}.tmp`;
  const keys = Object.keys(games);
  const trimmed =
    keys.length <= CACHE_LIMIT
      ? games
      : Object.fromEntries(
          keys
            .sort((a, b) => (games[b]?.savedAt || 0) - (games[a]?.savedAt || 0))
            .slice(0, CACHE_LIMIT)
            .map((key) => [key, games[key]]),
        );
  fs.writeFileSync(temp, JSON.stringify({ games: trimmed }, null, 2));
  fs.renameSync(temp, file);
}

function getCachedGame(userDataDir, gameId) {
  const id = String(gameId || "").trim();
  if (!id) return null;
  const row = readStore(userDataDir)[id];
  return row && row.payload ? row.payload : null;
}

function putCachedGame(userDataDir, gameId, payload) {
  const id = String(gameId || "").trim();
  if (!id || !payload) return;
  const games = readStore(userDataDir);
  games[id] = { savedAt: Date.now(), payload };
  writeStore(userDataDir, games);
}

function deleteCachedGame(userDataDir, gameId) {
  const id = String(gameId || "").trim();
  if (!id) return;
  const games = readStore(userDataDir);
  if (!games || !Object.prototype.hasOwnProperty.call(games, id)) return;
  delete games[id];
  writeStore(userDataDir, games);
}

module.exports = {
  CACHE_LIMIT,
  deleteCachedGame,
  getCachedGame,
  putCachedGame,
  readStore,
};