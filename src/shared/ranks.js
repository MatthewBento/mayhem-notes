"use strict";

const TIER_LABEL = {
  IRON: "Iron",
  BRONZE: "Bronze",
  SILVER: "Silver",
  GOLD: "Gold",
  PLATINUM: "Platinum",
  EMERALD: "Emerald",
  DIAMOND: "Diamond",
  MASTER: "Master",
  GRANDMASTER: "Grandmaster",
  CHALLENGER: "Challenger",
};

function queueEntry(payload, queueType) {
  if (!payload || typeof payload !== "object") return null;
  if (payload.queueMap && payload.queueMap[queueType]) return payload.queueMap[queueType];
  if (payload[queueType] && typeof payload[queueType] === "object") return payload[queueType];
  const queues = Array.isArray(payload.queues) ? payload.queues : [];
  return queues.find((row) => row && (row.queueType === queueType || row.queue === queueType)) || null;
}

function formatRank(entry) {
  if (!entry || typeof entry !== "object") return "Unranked";
  const tier = String(entry.tier || entry.rankedTier || "").toUpperCase();
  if (!tier || tier === "NONE" || tier === "UNRANKED" || tier === "NA") return "Unranked";
  const label = TIER_LABEL[tier] || tier.charAt(0) + tier.slice(1).toLowerCase();
  const division = String(entry.division || entry.rank || entry.rankedDivision || "").toUpperCase();
  const lp = Number(entry.leaguePoints ?? entry.lp);
  const lpText = Number.isFinite(lp) ? ` ${lp} LP` : "";
  if (!division || division === "NA" || division === "NONE" || ["MASTER", "GRANDMASTER", "CHALLENGER"].includes(tier)) {
    return `${label}${lpText}`.trim();
  }
  return `${label} ${division}${lpText}`.trim();
}

function parseRankedStats(payload) {
  return {
    solo: formatRank(queueEntry(payload, "RANKED_SOLO_5x5")),
    flex: formatRank(queueEntry(payload, "RANKED_FLEX_SR")),
    soloTier: String((queueEntry(payload, "RANKED_SOLO_5x5") || {}).tier || "").toLowerCase(),
    flexTier: String((queueEntry(payload, "RANKED_FLEX_SR") || {}).tier || "").toLowerCase(),
  };
}

module.exports = {
  queueEntry,
  formatRank,
  parseRankedStats,
};
