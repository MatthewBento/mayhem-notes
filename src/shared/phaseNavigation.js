"use strict";

function phaseFromLcuEvent(event) {
  if (!event || typeof event !== "object") return "";
  const uri = String(event.uri || "");
  if (event.eventType === "Delete") return "";
  if (uri === "/lol-gameflow/v1/gameflow-phase") {
    return typeof event.data === "string" ? event.data : "";
  }
  if (uri === "/lol-gameflow/v1/session") {
    return event.data && typeof event.data.phase === "string" ? event.data.phase : "";
  }
  if (uri === "/lol-champ-select/v1/session" && event.data && typeof event.data === "object") {
    return "ChampSelect";
  }
  return "";
}

function createPhaseNavigation() {
  let phase = "";
  let events = 0;

  function observe(next) {
    if (typeof next !== "string" || !next || next === phase) return null;
    const previous = phase;
    phase = next;
    // Leaving the queue without starting a game returns to the same lobby.
    if (next === "Lobby" && (previous === "Matchmaking" || previous === "ReadyCheck")) return null;
    if (next === "Lobby" || next === "ChampSelect") return { tab: "live", liveView: "players" };
    return null;
  }

  return {
    onEvent(event) {
      const next = phaseFromLcuEvent(event);
      if (!next) return null;
      // A late champ select update must not reopen the lobby after the game starts.
      if (
        event.uri === "/lol-champ-select/v1/session" &&
        ["GameStart", "InProgress", "Reconnect"].includes(phase)
      ) return null;
      events++;
      return observe(next);
    },
    beginPoll() {
      return events;
    },
    onPoll(next, token) {
      // Ignore a poll that started before a newer websocket event.
      if (token !== undefined && token !== events) return null;
      return observe(next);
    },
  };
}

module.exports = { phaseFromLcuEvent, createPhaseNavigation };
