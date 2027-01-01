"use strict";

const POLL_INTERVALS = {
  IN_GAME_MS: 350,
  CHAMP_SELECT_WS_MS: 2500,
  CHAMP_SELECT_POLL_MS: 500,
  CLIENT_IDLE_WS_MS: 3000,
  CLIENT_IDLE_POLL_MS: 1500,
  NO_CLIENT_MS: 3000,
  PROCESS_FALLBACK_COOLDOWN_MS: 30000,
  IDLE_LIVE_CLIENT_BACKOFF_MS: 6000,
  IN_GAME_LCU_BACKOFF_MS: 3000,
};

const IN_GAME_PHASES = new Set(["InProgress", "GameStart", "Reconnect"]);

function nextPollDelayMs({ clientConnected = false, wsConnected = false, phase = "", inGame = false } = {}) {
  if (inGame || IN_GAME_PHASES.has(phase)) {
    return POLL_INTERVALS.IN_GAME_MS;
  }
  if (phase === "ChampSelect") {
    return wsConnected ? POLL_INTERVALS.CHAMP_SELECT_WS_MS : POLL_INTERVALS.CHAMP_SELECT_POLL_MS;
  }
  if (clientConnected) {
    return wsConnected ? POLL_INTERVALS.CLIENT_IDLE_WS_MS : POLL_INTERVALS.CLIENT_IDLE_POLL_MS;
  }
  return POLL_INTERVALS.NO_CLIENT_MS;
}

function shouldCheckProcessFallback(lastCheckMs, nowMs = Date.now(), cooldownMs = POLL_INTERVALS.PROCESS_FALLBACK_COOLDOWN_MS) {
  if (!lastCheckMs) return true;
  return nowMs - lastCheckMs >= cooldownMs;
}

function shouldPollLiveClientWhenIdle(lastCheckMs, nowMs = Date.now(), backoffMs = POLL_INTERVALS.IDLE_LIVE_CLIENT_BACKOFF_MS) {
  if (!lastCheckMs) return true;
  return nowMs - lastCheckMs >= backoffMs;
}

function shouldPollGameflowInGame(wsConnected, lastCheckMs, nowMs = Date.now(), backoffMs = POLL_INTERVALS.IN_GAME_LCU_BACKOFF_MS) {
  if (!wsConnected || !lastCheckMs) return true;
  return nowMs - lastCheckMs >= backoffMs;
}

module.exports = {
  POLL_INTERVALS,
  IN_GAME_PHASES,
  nextPollDelayMs,
  shouldCheckProcessFallback,
  shouldPollLiveClientWhenIdle,
  shouldPollGameflowInGame,
};
