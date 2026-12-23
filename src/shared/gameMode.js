"use strict";

const MAYHEM_QUEUE_MIN = 2400;
const MAYHEM_QUEUE_MAX = 2999;

function queueOf(gameflow) {
  return (gameflow && gameflow.gameData && gameflow.gameData.queue) || {};
}

function mapIdOf(gameflow, champSelect) {
  const queue = queueOf(gameflow);
  const fromQueue = Number(queue.mapId);
  if (fromQueue) return fromQueue;
  const fromMap = Number(gameflow && gameflow.map && gameflow.map.id);
  if (fromMap) return fromMap;
  const fromSelect = Number(champSelect && champSelect.mapId);
  return fromSelect || 0;
}

function isCustomGame(gameflow, champSelect) {
  const queue = queueOf(gameflow);
  return Boolean(
    (gameflow && gameflow.gameData && gameflow.gameData.isCustomGame) ||
      queue.isCustom ||
      (champSelect && champSelect.isCustomGame),
  );
}

function isMayhemQueue(queueId, gameMode) {
  const mode = String(gameMode || "").toUpperCase();
  if (mode === "KIWI") return true;
  const id = Number(queueId) || 0;
  return id >= MAYHEM_QUEUE_MIN && id <= MAYHEM_QUEUE_MAX;
}

function detectGameMode(input = {}) {
  const gameflow = input.gameflow || null;
  const champSelect = input.champSelect || null;
  const live = input.live || null;
  const queue = queueOf(gameflow);
  const queueId = Number(queue.id || (champSelect && champSelect.queueId) || 0) || 0;
  const gameMode = String(queue.gameMode || (live && live.gameMode) || "").toUpperCase();
  const mapId = mapIdOf(gameflow, champSelect) || (String((live && live.mapName) || "").includes("12") ? 12 : 0);
  const custom = isCustomGame(gameflow, champSelect);
  const mayhem = Boolean((live && live.isMayhem) || isMayhemQueue(queueId, gameMode));
  const aramMap = mapId === 12 || gameMode === "ARAM" || queueId === 450 || queueId === 3200;
  const srMap = mapId === 11 || gameMode === "CLASSIC" || queueId === 3100 || queueId === 3110;

  let modeKey = "unknown";
  let buildMode = "";
  let label = "League";
  if (mayhem) {
    modeKey = "mayhem";
    buildMode = "mayhem";
    label = custom ? "Custom ARAM Mayhem" : "ARAM Mayhem";
  } else if (aramMap && !srMap) {
    modeKey = custom ? "custom-aram" : "aram";
    buildMode = "aram";
    label = custom ? "Custom ARAM" : "ARAM";
  } else if (srMap || gameMode === "CLASSIC") {
    modeKey = custom ? "custom-sr" : "sr";
    buildMode = "sr";
    label = custom ? "Custom Summoner's Rift" : "Summoner's Rift";
  } else if (aramMap) {
    modeKey = custom ? "custom-aram" : "aram";
    buildMode = "aram";
    label = custom ? "Custom ARAM" : "ARAM";
  }

  return {
    modeKey,
    buildMode,
    label,
    mapId,
    queueId,
    gameMode,
    isCustom: custom,
    isMayhem: mayhem,
    isAram: buildMode === "aram",
    isSr: buildMode === "sr",
  };
}

function localChampSelectPlayer(session) {
  if (!session || !Array.isArray(session.myTeam)) return null;
  const cellId = session.localPlayerCellId;
  return session.myTeam.find((player) => player && player.cellId === cellId) || session.myTeam[0] || null;
}

function localPickAction(session) {
  const player = localChampSelectPlayer(session);
  if (!player) return null;
  for (const turn of session.actions || []) {
    for (const action of turn || []) {
      if (action && action.actorCellId === player.cellId && action.type === "pick") return action;
    }
  }
  return null;
}

function activeChampionNumericId(session) {
  const player = localChampSelectPlayer(session);
  if (!player) return 0;
  const championId = Number(player.championId) || 0;
  const pickIntent = Number(player.championPickIntent) || 0;
  const benchOn = Boolean(session && session.benchEnabled) || benchChampionIds(session).length > 0;
  if (benchOn && championId > 0 && pickIntent > 0 && championId !== pickIntent) {
    return pickIntent;
  }
  if (championId > 0) return championId;
  if (pickIntent > 0) return pickIntent;
  const action = localPickAction(session);
  return Number(action && action.championId) || 0;
}

function isChampionLocked(session) {
  const action = localPickAction(session);
  return Boolean(action && action.completed === true);
}

function benchChampionIds(session) {
  const ids = [];
  for (const row of (session && session.benchChampions) || []) {
    const id = Number(row && (row.championId || row.championID)) || 0;
    if (id > 0 && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

function champSelectSnapshot(session) {
  const player = localChampSelectPlayer(session);
  if (!session || !player) return null;
  return {
    championNumericId: activeChampionNumericId(session),
    locked: isChampionLocked(session),
    assignedPosition: String(player.assignedPosition || "").toLowerCase(),
    spell1Id: Number(player.spell1Id) || 0,
    spell2Id: Number(player.spell2Id) || 0,
    isCustomGame: Boolean(session.isCustomGame),
    queueId: Number(session.queueId) || 0,
    localPlayerCellId: session.localPlayerCellId,
    myTeam: session.myTeam || [],
    theirTeam: session.theirTeam || [],
    benchEnabled: Boolean(session.benchEnabled) || benchChampionIds(session).length > 0,
    benchChampionIds: benchChampionIds(session),
    benchChampions: Array.isArray(session.benchChampions) ? session.benchChampions : [],
  };
}

module.exports = {
  detectGameMode,
  isCustomGame,
  isMayhemQueue,
  localChampSelectPlayer,
  localPickAction,
  activeChampionNumericId,
  isChampionLocked,
  champSelectSnapshot,
  benchChampionIds,
};
