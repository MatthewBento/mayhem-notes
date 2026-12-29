"use strict";

const { countedMatches, HISTORY_LIMIT } = require("./matchHistory");
const { championStats, MIN_FORM_GAMES } = require("./lobbyScout");

function scoutMatchWindow(matches, gameMode) {
  const recent = countedMatches(matches).slice(0, HISTORY_LIMIT);
  const mayhem = /kiwi|mayhem/i.test(gameMode || "");
  const sameMode = recent.filter((row) => row.gameMode === "KIWI" || row.queueId === 2400);
  const useMayhem = mayhem && sameMode.length >= MIN_FORM_GAMES;
  return useMayhem ? sameMode : recent;
}

function championDescriptorFromBenchOption(option) {
  return {
    championNumericId: option && option.numericId,
    championId: (option && option.championId) || "",
    championName: (option && option.championName) || "",
  };
}

function benchPersonalRecord(benchHistory, champion, gameMode) {
  if (!benchHistory || benchHistory.pending || benchHistory.status === "pending") {
    return { state: "loading", label: "Loading" };
  }
  if (
    benchHistory.status === "unavailable" ||
    benchHistory.status === "anonymous" ||
    benchHistory.status === "hidden" ||
    benchHistory.status === "error"
  ) {
    return { state: "unavailable", label: "History unavailable" };
  }
  const window = scoutMatchWindow(benchHistory.matches || [], gameMode);
  const stats = championStats(window, champion);
  if (!stats.games) {
    return { state: "empty", label: "No recent games" };
  }
  return {
    state: "record",
    label: `You ${stats.wins}W-${stats.losses}L`,
    wins: stats.wins,
    losses: stats.losses,
    games: stats.games,
  };
}

module.exports = {
  scoutMatchWindow,
  championDescriptorFromBenchOption,
  benchPersonalRecord,
};