"use strict";

const { formatNumber } = require("./patch");

function rarityLabel(rarity) {
  const value = String(rarity || "").toLowerCase();
  if (value === "silver") return "Silver";
  if (value === "gold") return "Gold";
  if (value === "prismatic") return "Prismatic";
  return rarity ? String(rarity) : "";
}

function effectLines(text) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const parts = clean.match(/[^.!?]+[.!?]+/g) || [clean];
  return parts.map((part) => part.trim()).filter(Boolean).slice(0, 2);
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

/**
 * The note under one card. Effect text is the game description.
 * The pick-rate sentence is the published overall figure.
 * Combo tags and tiers are not shown.
 */
function buildNote({ augment, comparedPatch }) {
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
  const lines = effectLines(augment.effect);
  const rate = pickRateLine(augment, comparedPatch);
  if (rate) lines.push(rate);
  return {
    found: true,
    augmentId: augment.augmentId,
    name: augment.name,
    rarity: rarityLabel(augment.rarity),
    icon: augment.icon || "",
    effect: augment.effect || "",
    label: "",
    labelKind: "none",
    badge: "",
    lines: lines.slice(0, 3),
  };
}

function buildOfferNotes({ names, catalogById, comparedPatch }) {
  return names.map((entry) => {
    const augment = entry && entry.augmentId ? catalogById[entry.augmentId] : null;
    const note = buildNote({ augment, comparedPatch });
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
