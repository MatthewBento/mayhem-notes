"use strict";

const fs = require("fs");
const path = require("path");
const { loadLocalHistory, upsertLocalMatch, snapshotFromLive } = require("../shared/localHistory");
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
        if(end && typeof end==="object"){
          win=end.win;
          if(Number.isFinite(end.damage))lastLive={...lastLive,damage:end.damage};
        }else win=end;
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

  function seed(rows) {
    matches = loadLocalHistory(rows);
    return matches;
  }

  return {
    remember,
    finish,
    reset,
    seed,
    list: () => matches.slice(),
    reload: () => {
      if (options.userDataDir) matches = readHistory(options.userDataDir);
      return matches.slice();
    },
  };
}

async function readEndOfGameWin(request, details=false) {
  if (typeof request !== "function") return null;
  try {
    const block = await request("GET", "/lol-end-of-game/v1/eog-stats-block");
    if (!block || typeof block !== "object") return null;
    if(details){
      const local=block.localPlayer||block.teams?.flatMap(t=>t.players||[]).find(p=>p.isLocalPlayer||p.localPlayer);
      const stats=local?.stats||{};
      const damage=stats.totalDamageDealtToChampions??stats.TOTAL_DAMAGE_DEALT_TO_CHAMPIONS;
      return {win:await readEndOfGameWin(async()=>block)??(typeof stats.WIN==="number"?stats.WIN>0:null),damage:damage==null?null:Number(damage)};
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
