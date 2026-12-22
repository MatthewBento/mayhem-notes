"use strict";

function versionParts(value) {
  const match = String(value || "").match(/(\d+)\.(\d+)/);
  if (!match) return null;
  return { major: Number(match[1]), minor: Number(match[2]) };
}

/**
 * arammayhem.com labels the current patch 26.24.
 * Data Dragon and the live client label that same patch 16.24.
 * Normalize the ten-year offset before comparing season and patch.
 */
function statsAreBehindGame(statsPatch, gameVersion) {
  const stats = versionParts(statsPatch);
  const game = versionParts(gameVersion);
  if (!stats || !game) return false;
  const season = game.major < 20 && stats.major >= 20 ? game.major + 10 : game.major;
  return season === stats.major ? game.minor > stats.minor : season > stats.major;
}

function formatStatsDate(isoDate) {
  const match = String(isoDate || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return isoDate || "";
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const month = months[Number(match[2]) - 1] || match[2];
  return `${month} ${Number(match[3])}`;
}

function formatNumber(value) {
  if (value == null || Number.isNaN(Number(value))) return null;
  const rounded = Math.round(Number(value) * 100) / 100;
  return String(rounded);
}

module.exports = {
  versionParts,
  statsAreBehindGame,
  formatStatsDate,
  formatNumber,
};
