"use strict";

// Presentation helpers for the expanded History scoreboard.
// Resolves item and Mayhem augment ids to icons and names so raw numeric ids
// are never rendered, and formats KDA, damage and rank cells.

const augmentIds = require("../../bundled/mayhem-augment-ids.json");
const itemNames = require("../../bundled/item-names.json");
const descriptions = require("../../bundled/descriptions.json");

const CDRAGON = "https://raw.communitydragon.org/latest/game";
const DDRAGON = "16.24.1";

const augmentByName = new Map();
for (const [id, entry] of Object.entries(augmentIds)) {
  const key = String(entry[0] || "").trim().toLowerCase();
  if (key && !augmentByName.has(key)) augmentByName.set(key, id);
}
const slugInfo = (descriptions && descriptions.byAugmentId) || {};

function isNumericId(value) {
  return /^\d+$/.test(String(value == null ? "" : value).trim());
}

function slugKey(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function titleFromSlug(slug) {
  return String(slug || "")
    .replace(/_+/g, " ")
    .trim()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function resolveAugment(augment) {
  const raw = augment && typeof augment === "object" ? augment : { augmentId: augment };
  const id = String(raw.augmentId ?? raw.id ?? "").trim();
  const givenName = String(raw.name || "").trim();
  const givenIcon = String(raw.icon || "").trim();
  const nameIsSlug = givenName && (givenName === id || (/_/.test(givenName) && !/\s/.test(givenName)));
  let name = givenName && !isNumericId(givenName) && !nameIsSlug ? givenName : "";
  let icon = givenIcon;

  const numeric = isNumericId(id) ? id : isNumericId(givenName) ? givenName : "";
  if (numeric && augmentIds[numeric]) {
    const [mappedName, path] = augmentIds[numeric];
    if (!name) name = mappedName;
    if (!icon && path) icon = CDRAGON + path;
  }
  if (!numeric && id && !isNumericId(id)) {
    const slug = slugKey(id);
    const info = slugInfo[slug] || slugInfo[id];
    if (info) {
      if (!name) name = String(info.name || "").trim();
      if (!icon) icon = String(info.icon || "").trim();
    }
    if (!name) name = titleFromSlug(slug);
  }
  if (name && !icon) {
    const mapped = augmentByName.get(name.toLowerCase());
    if (mapped && augmentIds[mapped][1]) icon = CDRAGON + augmentIds[mapped][1];
    if (!icon) {
      const info = slugInfo[slugKey(name)];
      if (info && info.icon) icon = String(info.icon);
    }
  }
  return { name, icon, resolved: Boolean(name || icon) };
}

function itemName(item) {
  if (!item) return "";
  const given = String(item.name || "").trim();
  if (given && !isNumericId(given)) return given;
  const id = String(item.id ?? item.gameItemId ?? "").trim();
  return itemNames[id] || "";
}

function itemIconUrl(item) {
  const id = Number(item && (item.id ?? item.gameItemId));
  if (!Number.isFinite(id) || id <= 0) return "";
  return `https://ddragon.leagueoflegends.com/cdn/${DDRAGON}/img/item/${id}.png`;
}

function slotFrom(item) {
  if (item == null) return null;
  if (typeof item === "number" || typeof item === "string") {
    const id = Number(item);
    return id > 0 ? { id } : null;
  }
  const id = Number(item.id ?? item.gameItemId);
  if (!Number.isFinite(id) || id <= 0) return null;
  return { id, name: item.name || "" };
}

// Always returns 6 item slots plus a trinket slot, preserving gaps when the
// source kept slot positions (itemSlots) and otherwise packing in order.
function itemSlotsFor(player) {
  const slots = new Array(7).fill(null);
  if (player && Array.isArray(player.itemSlots) && player.itemSlots.length) {
    for (let i = 0; i < 7; i += 1) slots[i] = slotFrom(player.itemSlots[i]);
    return slots;
  }
  const items = player && Array.isArray(player.items) ? player.items : [];
  const filled = items.map(slotFrom).filter(Boolean);
  if (items.length === 7) {
    for (let i = 0; i < 7; i += 1) slots[i] = slotFrom(items[i]);
    return slots;
  }
  filled.slice(0, 6).forEach((item, index) => {
    slots[index] = item;
  });
  if (filled.length > 6) slots[6] = filled[6];
  return slots;
}

function kdaParts(player) {
  const k = player && player.kills;
  const d = player && player.deaths;
  const a = player && player.assists;
  if (k == null || d == null || a == null) return null;
  const kills = Number(k);
  const deaths = Number(d);
  const assists = Number(a);
  if (![kills, deaths, assists].every(Number.isFinite)) return null;
  const ratio = deaths === 0 ? kills + assists : (kills + assists) / deaths;
  const perfect = deaths === 0;
  const tone = perfect || ratio >= 4 ? "good" : ratio >= 2 ? "ok" : "low";
  return {
    kills,
    deaths,
    assists,
    ratio,
    perfect,
    tone,
    ratioLabel: perfect ? "Perfect" : `${ratio.toFixed(2)} KDA`,
  };
}

function formatDamage(value) {
  if (value == null || !Number.isFinite(Number(value))) return "\u2014";
  const n = Number(value);
  if (Math.abs(n) < 1000) return String(Math.round(n));
  const k = n / 1000;
  return `${k >= 100 ? Math.round(k) : k.toFixed(1)}k`;
}

function damagePercent(damage, maxDamage) {
  const d = Number(damage);
  const m = Number(maxDamage);
  if (damage == null || !Number.isFinite(d) || d <= 0) return 0;
  if (!Number.isFinite(m) || m <= 0) return 0;
  return Math.max(2, Math.min(100, Math.round((d / m) * 100)));
}

const TIER_SHORT = {
  grandmaster: "Grandmaster",
  challenger: "Challenger",
  master: "Master",
};

// Picks solo/duo, falling back to flex. Returns a compact label and tier key.
function historyRankLabel(rank) {
  if (!rank || typeof rank !== "object") return { label: "\u2014", tier: "unknown", title: "Rank unavailable", missing: true };
  const usable = (text) => {
    const value = String(text || "").trim();
    return value && value !== "\u2014" && value !== "Hidden" && value.toLowerCase() !== "unranked";
  };
  let queue = "";
  let text = "";
  let tier = "";
  if (usable(rank.solo)) {
    queue = "Solo/Duo";
    text = String(rank.solo).trim();
    tier = String(rank.soloTier || "").toLowerCase();
  } else if (usable(rank.flex)) {
    queue = "Flex";
    text = String(rank.flex).trim();
    tier = String(rank.flexTier || "").toLowerCase();
  }
  if (!text) {
    const known = rank.solo != null || rank.flex != null;
    return known
      ? { label: "Unranked", tier: "unranked", title: "Unranked in Solo/Duo and Flex", missing: false }
      : { label: "\u2014", tier: "unknown", title: "Rank unavailable", missing: true };
  }
  const lp = text.match(/\s+(\d+)\s*LP$/i);
  const compact = text.replace(/\s+\d+\s*LP$/i, "").trim();
  const tierKey = tier || compact.split(" ")[0].toLowerCase();
  const label = TIER_SHORT[tierKey] && !compact.includes(" ") ? TIER_SHORT[tierKey] : compact;
  return {
    label: queue === "Flex" ? `${label} (Flex)` : label,
    tier: tierKey,
    title: `${queue}: ${compact}${lp ? ` \u00b7 ${lp[1]} LP` : ""}`,
    missing: false,
  };
}

module.exports = {
  isNumericId,
  resolveAugment,
  itemName,
  itemIconUrl,
  itemSlotsFor,
  kdaParts,
  formatDamage,
  damagePercent,
  historyRankLabel,
};
