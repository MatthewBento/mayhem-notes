"use strict";

const fs = require("fs");
const path = require("path");

let cachedTraits = null;

function champKey(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function bundledTraitsPath() {
  return path.join(__dirname, "..", "..", "bundled", "champion-traits.json");
}

function loadChampionTraits(file) {
  if (!file && cachedTraits) return cachedTraits;
  const payload = JSON.parse(fs.readFileSync(file || bundledTraitsPath(), "utf8"));
  const byKey = {};
  for (const row of payload.rows || []) {
    byKey[champKey(row.championId)] = row;
    byKey[champKey(row.name)] = row;
  }
  const indexed = { ...payload, byKey };
  if (!file) cachedTraits = indexed;
  return indexed;
}

function enemyPlayers(roster) {
  if (!roster || roster.waiting) return [];
  const players = [...(roster.blue || []), ...(roster.red || [])];
  const you = players.find((player) => player.you);
  if (!you) return [];
  const enemySide = you.team === "red" ? "blue" : "red";
  return (roster[enemySide] || []).filter((player) => player && (player.championId || player.championName));
}

function traitFor(player, traits) {
  const index = traits && traits.byKey ? traits.byKey : {};
  return index[champKey(player.championId)] || index[champKey(player.championName)] || null;
}

function champsOf(players) {
  return players
    .filter((player) => player && (player.championId || player.championName))
    .map((player) => ({ championId: player.championId || "", championName: player.championName || player.championId }));
}

function namesOf(players) {
  return players.map((player) => player.championName || player.championId).filter(Boolean);
}

function damageProfile(trait) {
  if (!trait) return { ap: false, ad: false };
  let ap = Boolean(trait.ap);
  let ad = Boolean(trait.ad);
  if (ap && ad) {
    const magic = Number(trait.magic);
    const attack = Number(trait.attack);
    if (Number.isFinite(magic) && Number.isFinite(attack)) {
      if (magic > attack) ad = false;
      else if (attack > magic) ap = false;
    }
  }
  return { ap, ad };
}

function enemyCounterTips(roster, options = {}) {
  if (!roster || roster.waiting) return [];
  if (!roster.inGame && !roster.champSelect) return [];
  if (roster.champSelect && roster.enemiesKnown === false) return [];
  const enemies = enemyPlayers(roster);
  if (!enemies.length) return [];
  const traits = options.traits || loadChampionTraits();
  const owned = new Set((options.items || []).map((item) => Number(item && (item.id || item.itemID))).filter(Boolean));
  const classified = enemies.map((player) => ({ player, trait: traitFor(player, traits) }));
  const tips = [];

  const healers = classified.filter((row) => row.trait && (row.trait.dedicatedHeal || row.trait.healing));
  const dedicated = healers.filter((row) => row.trait.dedicatedHeal);
  if ((dedicated.length >= 1 || healers.length >= 2) && ![3076, 3075, 3123, 3033, 3165, 3916, 6609].some((id) => owned.has(id))) {
    tips.push({
      id: "heal",
      title: "Healing",
      enemies: namesOf(healers.map((row) => row.player)),
      enemyChampions: champsOf(healers.map((row) => row.player)),
      detail: "This enemy team has real healing. Anti-heal items cut that down: Oblivion Orb for magic damage, Executioner's Calling for physical damage.",
    });
  }

  const ap = classified.filter((row) => damageProfile(row.trait).ap);
  if (ap.length >= 3 && ![3065, 4401, 2504, 3111, 3190].some((id) => owned.has(id))) {
    tips.push({
      id: "ap",
      title: "Magic damage",
      enemies: namesOf(ap.map((row) => row.player)),
      enemyChampions: champsOf(ap.map((row) => row.player)),
      detail: "Most of this enemy team deals magic damage. Magic resist items such as Mercury's Treads or Kaenic Rookern help you stay in the fight.",
    });
  }

  const ad = classified.filter((row) => damageProfile(row.trait).ad);
  if (ad.length >= 3 && ![3047, 3075, 3110, 3143, 6333].some((id) => owned.has(id))) {
    tips.push({
      id: "ad",
      title: "Physical damage",
      enemies: namesOf(ad.map((row) => row.player)),
      enemyChampions: champsOf(ad.map((row) => row.player)),
      detail: "Most of this enemy team deals physical damage. Armor items such as Plated Steelcaps or Frozen Heart help against repeated attacks.",
    });
  }

  const tanks = classified.filter((row) => row.trait && row.trait.tank);
  if (tanks.length >= 2 && ![3036, 3033, 3135, 3137, 6694, 3071].some((id) => owned.has(id))) {
    tips.push({
      id: "tank",
      title: "Tanks",
      enemies: namesOf(tanks.map((row) => row.player)),
      enemyChampions: champsOf(tanks.map((row) => row.player)),
      detail: "Several enemies are tanks. Armor penetration, magic penetration, or Black Cleaver helps once they stack resistances.",
    });
  }

  const cc = classified.filter((row) => row.trait && row.trait.hardCc);
  if (cc.length >= 2 && ![3111, 3140, 6035, 3222].some((id) => owned.has(id))) {
    tips.push({
      id: "cc",
      title: "Crowd control",
      enemies: namesOf(cc.map((row) => row.player)),
      enemyChampions: champsOf(cc.map((row) => row.player)),
      detail: "This enemy team has multiple hard crowd-control kits. Mercury's Treads, tenacity, or Quicksilver Sash helps you recover from locks.",
    });
  }

  return tips.slice(0, 4);
}

module.exports = {
  champKey,
  loadChampionTraits,
  enemyPlayers,
  damageProfile,
  enemyCounterTips,
};
