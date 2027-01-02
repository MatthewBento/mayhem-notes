"use strict";

const fs = require("fs");
const path = require("path");
const {
  loadLocalHistory,
  upsertLocalMatch,
  snapshotFromLive,
  mergeDetailIntoMatch,
} = require("../shared/localHistory");
const { createRecapTracker } = require("../shared/matchRecap");

function historyFile(userDataDir) {
  return path.join(userDataDir, "local-matches.json");
}

function readHistory(userDataDir) {
  try {
    return loadLocalHistory(JSON.parse(fs.readFileSync(historyFile(userDataDir), "utf8")));
  } catch (_error) {
    return [];
  }
}

function writeHistory(userDataDir, matches) {
  fs.mkdirSync(userDataDir, { recursive: true });
  const file = historyFile(userDataDir);
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify({ matches: loadLocalHistory(matches) }, null, 2));
  fs.renameSync(temp, file);
}

function createMatchRecorder(options = {}) {
  let lastLive = null;
  let lastBuild = null;
  let lastTaken = [];
  let lastMode = "";
  let lastGameId = "";
  let activeRecapGameId = "";
  let activeRecapGameTime = 0;
  let matches = options.userDataDir ? readHistory(options.userDataDir) : [];
  const recap = createRecapTracker({
    debounceMs: options.recapDebounceMs,
    now: options.now,
  });

  function reset() {
    lastLive = null;
    lastBuild = null;
    lastTaken = [];
    lastMode = "";
    lastGameId = "";
    activeRecapGameId = "";
    activeRecapGameTime = 0;
    recap.reset();
  }

  function remember(input = {}) {
    if (input.live && input.live.inGame) {
      const nextGameId = input.gameId ? String(input.gameId) : "";
      const nextTime = Number(input.live.gameTime) || 0;
      const gameChanged =
        (nextGameId && activeRecapGameId && nextGameId !== activeRecapGameId) ||
        (!nextGameId && activeRecapGameId && !lastLive) ||
        (activeRecapGameTime > 0 && nextTime + 15 < activeRecapGameTime);
      if (gameChanged) {
        recap.reset();
        lastBuild = null;
        lastTaken = [];
        lastMode = "";
      }
      lastLive = input.live;
      lastBuild = input.build || lastBuild;
      lastTaken = input.taken || lastTaken;
      lastMode = input.gameMode || lastMode;
      lastGameId = input.gameId || lastGameId;
      activeRecapGameId = nextGameId || activeRecapGameId;
      activeRecapGameTime = Math.max(gameChanged ? 0 : activeRecapGameTime, nextTime);
      recap.observe({
        items: input.live.items,
        inventoryKnown: input.live.inventoryKnown,
        taken: lastTaken,
        gameTime: input.live.gameTime,
      });
    }
  }

  async function finish(input = {}) {
    if (!lastLive || !lastLive.inGame) return matches;
    const gameId = String(input.gameId || lastGameId || "");
    const id = gameId ? `game-${gameId}` : `game-${lastLive.championName}-${Math.round(lastLive.gameTime || 0)}`;
    let win = input.win;
    const readEnd = input.readEndOfGame || options.readEndOfGame;
    if (win == null && typeof readEnd === "function") {
      try {
        const end = await readEnd();
        if (end && typeof end === "object") {
          const endGameId = end.gameId != null && end.gameId !== "" ? String(end.gameId) : "";
          const mismatched = Boolean(endGameId && gameId && endGameId !== gameId);
          if (!mismatched) {
            win = end.win;
            const patch = {};
            if (Number.isFinite(end.damage)) patch.damage = end.damage;
            if (Number.isFinite(end.kills)) patch.kills = end.kills;
            if (Number.isFinite(end.deaths)) patch.deaths = end.deaths;
            if (Number.isFinite(end.assists)) patch.assists = end.assists;
            if (Array.isArray(end.items) && end.items.length) patch.items = end.items;
            if (Number.isFinite(end.duration) && end.duration > 0) patch.gameTime = end.duration;
            if (Object.keys(patch).length) lastLive = { ...lastLive, ...patch };
          }
        } else {
          win = end;
        }
      } catch (_error) {
        win = null;
      }
    }
    const recapTimeline = recap.flush();
    const snapshot = snapshotFromLive({
      live: lastLive,
      build: lastBuild,
      taken: lastTaken,
      gameMode: lastMode,
      gameId,
      win,
      recap: recapTimeline,
    });
    if (!snapshot) return matches;
    snapshot.id = id;
    matches = upsertLocalMatch(matches, snapshot);
    if (options.userDataDir) writeHistory(options.userDataDir, matches);
    activeRecapGameId = gameId || activeRecapGameId;
    activeRecapGameTime = Math.max(activeRecapGameTime, Number(lastLive.gameTime) || 0);
    lastLive = null;
    return matches;
  }

  function updateFromDetail(gameId, detail, itemNames = {}) {
    const key = String(gameId || detail?.gameId || "").trim();
    if (!key || !detail || detail.partial) return { changed: false, match: null };
    const index = matches.findIndex(
      (row) => String(row.gameId || "") === key || row.id === `game-${key}`,
    );
    if (index < 0) return { changed: false, match: null };
    const merged = mergeDetailIntoMatch(matches[index], detail, itemNames);
    if (!merged.changed) return { changed: false, match: matches[index] };
    matches = matches.slice();
    matches[index] = merged.match;
    if (options.userDataDir) writeHistory(options.userDataDir, matches);
    return { changed: true, match: merged.match };
  }

  function seed(rows) {
    matches = loadLocalHistory(rows);
    return matches;
  }

  return {
    remember,
    finish,
    updateFromDetail,
    reset,
    seed,
    list: () => matches.slice(),
    reload: () => {
      if (options.userDataDir) matches = readHistory(options.userDataDir);
      return matches.slice();
    },
  };
}

function statNumber(stats, ...keys) {
  for (const key of keys) {
    if (stats && stats[key] != null && stats[key] !== "") {
      const value = Number(stats[key]);
      if (Number.isFinite(value)) return value;
    }
  }
  return null;
}

function eogItems(stats, local) {
  const items = [];
  if (Array.isArray(local?.items)) {
    for (const raw of local.items.slice(0, 6)) {
      const id = Number(raw?.id || raw?.itemId || raw) || 0;
      if (id > 0) items.push({ id, name: String(raw?.name || "") });
    }
  }
  if (!items.length && stats) {
    for (let slot = 0; slot < 6; slot++) {
      const id = statNumber(stats, `ITEM${slot}`, `item${slot}`) || 0;
      if (id > 0) items.push({ id, name: "" });
    }
  }
  return items;
}

async function readEndOfGameWin(request, details = false) {
  if (typeof request !== "function") return null;
  try {
    const block = await request("GET", "/lol-end-of-game/v1/eog-stats-block");
    if (!block || typeof block !== "object") return null;
    if (details) {
      const local =
        block.localPlayer ||
        block.teams?.flatMap((t) => t.players || []).find((p) => p.isLocalPlayer || p.localPlayer);
      const stats = local?.stats || {};
      const damage = statNumber(stats, "totalDamageDealtToChampions", "TOTAL_DAMAGE_DEALT_TO_CHAMPIONS");
      const kills = statNumber(stats, "kills", "CHAMPIONS_KILLED");
      const deaths = statNumber(stats, "deaths", "NUM_DEATHS");
      const assists = statNumber(stats, "assists", "ASSISTS");
      const duration = statNumber(stats, "TIME_PLAYED", "timePlayed") ?? statNumber(block, "gameLength");
      const items = eogItems(stats, local);
      const blockGameId = block.gameId ?? block.matchId ?? null;
      return {
        gameId: blockGameId != null && blockGameId !== "" ? String(blockGameId) : "",
        win: (await readEndOfGameWin(async () => block)) ?? (typeof stats.WIN === "number" ? stats.WIN > 0 : null),
        damage,
        kills,
        deaths,
        assists,
        items,
        duration,
      };
    }
    if (typeof block.localPlayer?.stats?.win === "boolean") return block.localPlayer.stats.win;
    const players = []
      .concat(block.teams || [])
      .flatMap((team) => team.players || []);
    const local = players.find((player) => player && (player.isLocalPlayer || player.localPlayer));
    if (local && typeof local.stats?.WIN === "number") return local.stats.WIN > 0;
    if (typeof block.gameEndedInEarlySurrender === "boolean" && block.gameEndedInEarlySurrender) return null;
    if (block.localPlayer && typeof block.localPlayer.win === "boolean") return block.localPlayer.win;
  } catch (_error) {
    return null;
  }
  return null;
}

module.exports = {
  createMatchRecorder,
  readHistory,
  writeHistory,
  readEndOfGameWin,
};
