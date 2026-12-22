"use strict";

const { formatNumber } = require("./patch");
const { normalizeName } = require("./matchName");

function rarityLabel(rarity) {
  const value = String(rarity || "").toLowerCase();
  if (value === "silver") return "Silver";
  if (value === "gold") return "Gold";
  if (value === "prismatic") return "Prismatic";
  return rarity ? String(rarity) : "";
}

function sentences(text, max) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const parts = clean.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [clean];
  return parts.map((part) => part.trim()).filter(Boolean).slice(0, max);
}

function ordinal(rank) {
  const value = Number(rank);
  const teen = value % 100;
  if (teen >= 11 && teen <= 13) return `${value}th`;
  if (value % 10 === 1) return `${value}st`;
  if (value % 10 === 2) return `${value}nd`;
  if (value % 10 === 3) return `${value}rd`;
  return `${value}th`;
}

function tierKind(tier) {
  const letter = String(tier || "").toUpperCase();
  if (letter.startsWith("S") || letter.startsWith("A")) return "tier-s";
  if (letter.startsWith("B")) return "tier-b";
  if (letter.startsWith("C") || letter.startsWith("D")) return "tier-c";
  return "none";
}

function pickRateLine(augment, comparedPatch) {
  const rate = formatNumber(augment.pickRate);
  if (rate == null) return null;
  if (augment.presence === "new") {
    return `New this patch. Picked in ${rate}% of games.`;
  }
  const change = augment.pickRateChange;
  if (change == null || !comparedPatch) {
    return `Picked in ${rate}% of games.`;
  }
  const amount = formatNumber(Math.abs(change));
  const patch = `patch ${comparedPatch}`;
  if (Number(change) > 0) {
    return `Picked in ${rate}% of games, up ${amount} points since ${patch}.`;
  }
  if (Number(change) < 0) {
    return `Picked in ${rate}% of games, down ${amount} points since ${patch}.`;
  }
  return `Picked in ${rate}% of games, unchanged since ${patch}.`;
}

function pageAugmentFor(page, name) {
  const key = normalizeName(name);
  return ((page && page.augments) || []).find((entry) => normalizeName(entry.name) === key) || null;
}

function pageComboFor(page, name) {
  const key = normalizeName(name);
  const rows = ((page && page.combos) || []).filter((entry) =>
    (entry.augments || []).some((augment) => normalizeName(augment) === key),
  );
  return rows.find((entry) => entry.augments.length === 1) || rows[0] || null;
}

/**
 * The note explains the site's tier for this champion.
 * The letter is copied from the champion page. Nothing here is scored.
 * The card description is used only when the page has no tier and no write-up.
 */
function buildNote({ augment, championName, page, comparedPatch }) {
  if (!augment) {
    return {
      found: false,
      label: "",
      labelKind: "none",
      badge: "",
      lines: ["That isn't an augment name."],
      effect: "",
      rarity: "",
      icon: "",
    };
  }
  const listed = pageAugmentFor(page, augment.name);
  const combo = pageComboFor(page, augment.name);
  const who = championName || "this champion";
  const why = combo ? sentences(combo.writeup, 2) : [];
  const lines = why.slice(0, 2);
  if (listed && listed.appearance && lines.length < 2) {
    const place = listed.rank
      ? `${ordinal(listed.rank)} among ${rarityLabel(listed.rarity)} cards`
      : rarityLabel(listed.rarity);
    lines.push(`Shows up in ${listed.appearance} of ${who} games, ${place}.`);
  }
  const rate = pickRateLine(augment, comparedPatch);
  if (!lines.length) {
    if (rate) lines.push(rate);
    else lines.push(...sentences(augment.effect, 2));
  } else if (rate && lines.length < 3) {
    lines.push(rate);
  }
  return {
    found: true,
    augmentId: augment.augmentId,
    name: augment.name,
    rarity: rarityLabel(augment.rarity),
    icon: augment.icon || "",
    effect: augment.effect || "",
    tier: listed ? listed.tier : "",
    label: listed ? `${listed.tier} on ${who}` : "",
    labelKind: listed ? tierKind(listed.tier) : "none",
    badge: listed && listed.rank ? ordinal(listed.rank) : "",
    pickRate: augment.pickRate,
    appearance: listed && listed.appearance ? listed.appearance : "",
    lines: lines.filter(Boolean).slice(0, 3),
  };
}

function buildOfferNotes({ names, catalogById, championName, page, comparedPatch }) {
  return names.map((entry) => {
    const augment = entry && entry.augmentId ? catalogById[entry.augmentId] : null;
    const note = buildNote({ augment, championName, page, comparedPatch });
    return {
      ...note,
      query: entry?.query || augment?.name || "",
      name: augment?.name || entry?.query || "",
    };
  });
}

module.exports = {
  rarityLabel,
  buildNote,
  buildOfferNotes,
};
