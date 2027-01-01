"use strict";

const TIERS = {
  iron: "I",
  bronze: "B",
  silver: "S",
  gold: "G",
  platinum: "P",
  emerald: "E",
  diamond: "D",
  master: "Master",
  grandmaster: "GM",
  challenger: "Challenger",
};
const DIVISIONS = { I: "1", II: "2", III: "3", IV: "4", "1": "1", "2": "2", "3": "3", "4": "4" };

function clean(value) {
  return value == null ? "" : String(value).trim();
}

function isPrivate(player) {
  return Boolean(player && (player.hidden || player.anonymous ||
    ["Hidden", "Anonymous"].includes(clean(player.solo)) ||
    ["Hidden", "Anonymous"].includes(clean(player.flex))));
}

function isRanked(value) {
  const text = clean(value);
  return Boolean(text) && !["—", "-", "unranked", "hidden", "anonymous", "none"].includes(text.toLowerCase());
}

function compactRank(player) {
  const p = player || {};
  if (isPrivate(p)) {
    const anonymous = p.anonymous || clean(p.solo) === "Anonymous";
    const label = anonymous ? "Anonymous" : "Hidden";
    return { label, tier: "unknown", title: label, ranked: false, queue: "", lp: "" };
  }
  let queue = "";
  let text = "";
  if (isRanked(p.solo)) {
    queue = "Solo/Duo";
    text = clean(p.solo);
  } else if (isRanked(p.flex)) {
    queue = "Flex";
    text = clean(p.flex);
  }

  const detail = (name, key) => {
    const value = clean(p[key]) || "—";
    const wins = p[key + "Wins"];
    const losses = p[key + "Losses"];
    const record = isRanked(value) && Number.isFinite(wins) && Number.isFinite(losses)
      ? ` (${wins}W–${losses}L)`
      : "";
    return `${name}: ${value}${record}`;
  };
  const title = p.solo == null && p.flex == null
    ? "Rank unavailable"
    : [detail("Solo/Duo", "solo"), detail("Flex", "flex")].join("\n");

  if (!text) {
    const known = clean(p.solo).toLowerCase() === "unranked" || clean(p.flex).toLowerCase() === "unranked";
    const unavailable = [clean(p.solo), clean(p.flex)].every((v) => !v || v === "—");
    return {
      label: unavailable && !known ? "—" : "Unranked",
      tier: unavailable && !known ? "unknown" : "unranked",
      title: unavailable && !known ? "Rank unavailable" : title,
      ranked: false,
      queue: "",
      lp: "",
    };
  }

  const parts = text.split(/\s+/);
  const tier = parts[0].toLowerCase();
  const short = TIERS[tier];
  const division = DIVISIONS[String(parts[1] || "").toUpperCase()];
  const apex = ["master", "grandmaster", "challenger"].includes(tier);
  const lpMatch = text.match(/\s+(-?\d+)\s*LP$/i);
  const lp = lpMatch && !apex ? lpMatch[1] + " LP" : "";
  const base = short ? short + (!apex && division ? division : "") : text.replace(/\s+-?\d+\s*LP$/i, "");
  return {
    label: lp ? base + " " + lp : base,
    base,
    lp,
    tier,
    title,
    ranked: true,
    queue,
  };
}

module.exports = { compactRank };

if (typeof window !== "undefined") window.MayhemRankDisplay = { compactRank };
