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

const TIER_VALUE = {
  IRON: 0,
  BRONZE: 1,
  SILVER: 2,
  GOLD: 3,
  PLATINUM: 4,
  EMERALD: 5,
  DIAMOND: 6,
  MASTER: 7,
  GRANDMASTER: 8,
  CHALLENGER: 9,
};

const DIVISION_VALUE = {
  IV: 0,
  III: 1,
  II: 2,
  I: 3,
  "4": 0,
  "3": 1,
  "2": 2,
  "1": 3,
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

function queueRecord(entry) {
  const wins = Number(entry && entry.wins);
  const losses = Number(entry && entry.losses);
  return {
    wins: Number.isFinite(wins) ? wins : null,
    losses: Number.isFinite(losses) ? losses : null,
    lp: Number.isFinite(Number(entry && (entry.leaguePoints ?? entry.lp))) ? Number(entry.leaguePoints ?? entry.lp) : null,
  };
}

function rankScore(entry) {
  if (!entry || typeof entry !== "object") return null;
  const tier = String(entry.tier || entry.rankedTier || "").toUpperCase();
  if (!tier || tier === "NONE" || tier === "UNRANKED" || tier === "NA" || TIER_VALUE[tier] == null) return null;
  const lp = Number(entry.leaguePoints ?? entry.lp);
  const lpValue = Number.isFinite(lp) ? lp : 0;
  if (TIER_VALUE[tier] >= TIER_VALUE.MASTER) return TIER_VALUE[tier] * 400 + lpValue;
  const division = String(entry.division || entry.rank || entry.rankedDivision || "").toUpperCase();
  const divValue = DIVISION_VALUE[division];
  return TIER_VALUE[tier] * 400 + (divValue == null ? 0 : divValue) * 100 + lpValue;
}

function rankScoreFromLabel(text, tier) {
  const label = String(text || "").trim();
  if (!label || label === "—" || label === "Hidden" || label === "Unranked") return null;
  const parts = label.split(/\s+/);
  const tierName = String(tier || parts[0] || "").toUpperCase();
  if (TIER_VALUE[tierName] == null) return null;
  const lpMatch = label.match(/(\d+)\s*LP/i);
  const lp = lpMatch ? Number(lpMatch[1]) : 0;
  if (TIER_VALUE[tierName] >= TIER_VALUE.MASTER) return TIER_VALUE[tierName] * 400 + lp;
  const division = String(parts[1] || "").toUpperCase();
  const divValue = DIVISION_VALUE[division];
  return TIER_VALUE[tierName] * 400 + (divValue == null ? 0 : divValue) * 100 + lp;
}

function parseRankedStats(payload) {
  const soloEntry = queueEntry(payload, "RANKED_SOLO_5x5") || {};
  const flexEntry = queueEntry(payload, "RANKED_FLEX_SR") || {};
  const soloRecord = queueRecord(soloEntry);
  const flexRecord = queueRecord(flexEntry);
  return {
    solo: formatRank(soloEntry),
    flex: formatRank(flexEntry),
    soloTier: String(soloEntry.tier || soloEntry.rankedTier || "").toLowerCase(),
    flexTier: String(flexEntry.tier || flexEntry.rankedTier || "").toLowerCase(),
    soloWins: soloRecord.wins,
    soloLosses: soloRecord.losses,
    flexWins: flexRecord.wins,
    flexLosses: flexRecord.losses,
    soloLp: soloRecord.lp,
    flexLp: flexRecord.lp,
    soloScore: rankScore(soloEntry),
    flexScore: rankScore(flexEntry),
  };
}

module.exports = {
  queueEntry,
  formatRank,
  rankScore,
  rankScoreFromLabel,
  parseRankedStats,
};
