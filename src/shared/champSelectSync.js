"use strict";

const {
  localChampSelectPlayer,
  activeChampionNumericId,
  benchChampionIds,
} = require("./gameMode");

function benchEnabled(session) {
  return Boolean(session && session.benchEnabled) || benchChampionIds(session).length > 0;
}

/** During ARAM bench swaps, pick intent can lead championId for a short window. */
function playerChampionNumericId(player, session) {
  if (!player) return 0;
  const championId = Number(player.championId) || 0;
  const pickIntent = Number(player.championPickIntent) || 0;
  if (benchEnabled(session) && championId > 0 && pickIntent > 0 && championId !== pickIntent) {
    return pickIntent;
  }
  if (championId > 0) return championId;
  return pickIntent;
}

function localChampionNumericId(session) {
  const player = localChampSelectPlayer(session);
  if (!player) return 0;
  return playerChampionNumericId(player, session) || activeChampionNumericId(session);
}

function patchLocalChampion(session, championNumericId) {
  if (!session || !championNumericId) return session;
  const id = Number(championNumericId) || 0;
  if (!id) return session;
  const cellId = session.localPlayerCellId;
  const myTeam = (session.myTeam || []).map((player) => {
    if (!player || player.cellId !== cellId) return player;
    return {
      ...player,
      championId: id,
      championPickIntent: id,
    };
  });
  return { ...session, myTeam };
}

function isFreshChampSelectFetch(fetchId, latestFetchId) {
  return Number(fetchId) === Number(latestFetchId);
}

/** Stable identity for a champ-select lobby instance (dodge/requeue changes teammates). */
function champSelectLobbyKey(session) {
  if (!session || !Array.isArray(session.myTeam)) return "";
  return session.myTeam
    .filter(Boolean)
    .map((player) => {
      const id = String(player.puuid || player.summonerId || player.summonerName || "").trim();
      return `${Number(player.cellId) || 0}:${id}`;
    })
    .sort()
    .join("|");
}

function champSelectLobbyChanged(cached, incoming) {
  if (!cached || !incoming) return false;
  const previous = champSelectLobbyKey(cached);
  const next = champSelectLobbyKey(incoming);
  return Boolean(previous && next && previous !== next);
}

function champSelectSessionActive(session) {
  return Boolean(session && Array.isArray(session.myTeam) && session.myTeam.length);
}

const IN_GAME_PHASES = new Set(["InProgress", "GameStart", "Reconnect"]);

/** Fresh gameflow in these phases is authoritative; do not resurrect champ select from cache. */
const IDLE_GAMEFLOW_PHASES = new Set([
  "None",
  "Lobby",
  "Matchmaking",
  "ReadyCheck",
  "PreEndOfGame",
  "EndOfGame",
  "WaitingForStats",
  "TerminatedInError",
]);

function gameflowInGamePhase(session) {
  return Boolean(session && IN_GAME_PHASES.has(session.phase));
}

/** Champ-select session wins over a timed-out or lagging gameflow read unless live client is in-game. */
function reconcileGameflowSession({ gameflow, gameflowFresh, champSelect, liveTrusted, previous }) {
  const champActive = champSelectSessionActive(champSelect);
  if (gameflowFresh && IDLE_GAMEFLOW_PHASES.has(gameflow?.phase)) {
    return gameflow;
  }
  const inGameFlow = gameflowFresh && gameflowInGamePhase(gameflow);
  if (champActive && !liveTrusted && !inGameFlow) {
    const base = gameflowFresh && gameflow ? gameflow : previous || {};
    const queueId = Number(champSelect.queueId) || 0;
    return {
      ...base,
      phase: "ChampSelect",
      gameData: {
        ...(base.gameData || {}),
        queue: {
          ...((base.gameData && base.gameData.queue) || {}),
          ...(queueId ? { id: queueId } : {}),
        },
      },
    };
  }
  if (gameflowFresh) return gameflow;
  if (liveTrusted && previous && gameflowInGamePhase(previous)) return previous;
  if (gameflow != null) return gameflow;
  return previous || null;
}

/** Prefer a confirmed local champion over a cached session when reads time out. */
function mergeChampSelectSession({
  incoming,
  cached,
  confirmedChampionId,
  acceptIncoming,
  acceptEmpty,
}) {
  if (acceptEmpty) return incoming || null;
  if (acceptIncoming && incoming) {
    if (champSelectLobbyChanged(cached, incoming)) {
      return incoming;
    }
    return incoming;
  }
  if (cached && confirmedChampionId > 0) {
    const cachedId = localChampionNumericId(cached);
    if (!cachedId || cachedId !== confirmedChampionId) {
      return patchLocalChampion(cached, confirmedChampionId);
    }
  }
  return cached || incoming || null;
}

module.exports = {
  benchEnabled,
  playerChampionNumericId,
  localChampionNumericId,
  patchLocalChampion,
  isFreshChampSelectFetch,
  champSelectLobbyKey,
  champSelectLobbyChanged,
  champSelectSessionActive,
  gameflowInGamePhase,
  IDLE_GAMEFLOW_PHASES,
  reconcileGameflowSession,
  mergeChampSelectSession,
};