"use strict";

const { normalizeName } = require("./matchName");

function indexData(augmentsFile, descriptionsFile) {
  const effects = (descriptionsFile && descriptionsFile.byAugmentId) || {};
  const byId = {};
  const list = [];
  for (const row of augmentsFile.rows || []) {
    const text = effects[row.augmentId] || {};
    const entry = {
      augmentId: row.augmentId,
      name: row.name && row.name.en ? row.name.en : row.augmentId,
      nameKey: normalizeName(row.name && row.name.en),
      rarity: row.rarity,
      pickRate: row.pickRate,
      pickRateRank: row.pickRateRank,
      pickRateChange: row.pickRateChange,
      previousPickRate: row.previousPickRate,
      presence: row.presence,
      introducedPatch: row.introducedPatch,
      effect: text.effect || "",
      icon: text.icon || "",
      url: row.url || "",
    };
    byId[entry.augmentId] = entry;
    list.push(entry);
  }
  list.sort((a, b) => a.name.localeCompare(b.name));
  return { byId, list };
}

function championNameOf(championsFile, championId) {
  const row = (championsFile.rows || []).find((item) => item.championId === championId);
  if (!row) return championId || "";
  return (row.name && row.name.en) || championId;
}

module.exports = {
  indexData,
  championNameOf,
};
