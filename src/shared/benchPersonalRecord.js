"use strict";

const { championStats } = require("./lobbyScout");

function championDescriptorFromBenchOption(option) {
  return {
    championNumericId: option && option.numericId,
    championId: (option && option.championId) || "",
    championName: (option && option.championName) || "",
  };
}

function benchPersonalRecord(benchHistory, champion) {
  if (!benchHistory) {
    return { state: "unavailable", label: "History unavailable" };
  }
  if (benchHistory.pending || benchHistory.status === "pending") {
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
  const window = Array.isArray(benchHistory.matchWindow) ? benchHistory.matchWindow : [];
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
  championDescriptorFromBenchOption,
  benchPersonalRecord,
};