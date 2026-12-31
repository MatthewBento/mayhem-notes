"use strict";

const path = require("path");
const { champKey } = require("./matchHistory");

const NAME_ALIASES = {
  wukong: "MonkeyKing",
  monkeyking: "MonkeyKing",
  nunuwillump: "Nunu",
  nunuandwillump: "Nunu",
  renataglasc: "Renata",
  drmundo: "DrMundo",
  missfortune: "MissFortune",
  masteryi: "MasterYi",
  twistedfate: "TwistedFate",
  xinzhao: "XinZhao",
  ksante: "KSante",
  aurelionsol: "AurelionSol",
  jarvaniv: "JarvanIV",
  leesin: "LeeSin",
  kaisa: "Kaisa",
  belveth: "Belveth",
  chogath: "Chogath",
  velkoz: "Velkoz",
  reksai: "RekSai",
};

let maps = null;

function bundledPath(file) {
  return path.join(__dirname, "..", "..", "bundled", file);
}

function ensureMaps() {
  if (maps) return maps;
  const byNumeric = {};
  const byDdragonKey = new Set();
  const byNorm = { ...NAME_ALIASES };

  try {
    const shop = require(bundledPath("shop.json"));
    for (const [key, numeric] of Object.entries(shop.championIds || {})) {
      byNumeric[Number(numeric)] = key;
      byDdragonKey.add(key);
      byNorm[champKey(key)] = key;
    }
  } catch (_error) {
    /* optional in some test contexts */
  }

  try {
    const champions = require(bundledPath("arammayhem/champions.json"));
    for (const row of champions.rows || []) {
      const id = String(row.championId || "").trim();
      if (!id) continue;
      byNorm[champKey(id)] = id;
      const en = row.name && row.name.en;
      if (en) byNorm[champKey(en)] = id;
    }
  } catch (_error) {
    /* optional */
  }

  maps = { byNumeric, byNorm, byDdragonKey };
  return maps;
}

function resolveChampionPortraitId(input = {}) {
  const { byNumeric, byNorm, byDdragonKey } = ensureMaps();
  const rawId = String(input.championId || "").trim();
  const numeric = Number(
    input.championNumericId ||
      (rawId && /^\d+$/.test(rawId) ? Number(rawId) : Number.NaN),
  );

  if (Number.isFinite(numeric) && byNumeric[numeric]) return byNumeric[numeric];
  if (rawId && byDdragonKey.has(rawId)) return rawId;
  if (rawId) {
    const fromId = byNorm[champKey(rawId)];
    if (fromId) return fromId;
  }

  const name = String(input.championName || "").trim();
  if (name) {
    const fromName = byNorm[champKey(name)];
    if (fromName) return fromName;
  }

  return "";
}

function championPortraitUrl(patch, portraitId) {
  const id = String(portraitId || "").trim();
  if (!id) return "";
  const version = String(patch || "16.24.1").trim() || "16.24.1";
  return `https://ddragon.leagueoflegends.com/cdn/${version}/img/champion/${encodeURIComponent(id)}.png`;
}

module.exports = {
  resolveChampionPortraitId,
  championPortraitUrl,
  ensureMaps,
};