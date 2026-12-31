"use strict";

const { champKey } = require("./matchHistory");
const shopChampionIds = require("../../bundled/shop.json").championIds;
const mayhemChampionRows = require("../../bundled/arammayhem/champions.json").rows || [];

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

const maps = (() => {
  const byNumeric = {};
  const byDdragonKey = new Set();
  const byNorm = { ...NAME_ALIASES };
  for (const [key, numeric] of Object.entries(shopChampionIds || {})) {
    byNumeric[Number(numeric)] = key;
    byDdragonKey.add(key);
    byNorm[champKey(key)] = key;
  }
  for (const row of mayhemChampionRows) {
    const id = String(row.championId || "").trim();
    if (!id) continue;
    byNorm[champKey(id)] = id;
    const en = row.name && row.name.en;
    if (en) byNorm[champKey(en)] = id;
  }
  return { byNumeric, byNorm, byDdragonKey };
})();

const bundledChampByNumeric = (() => {
  const names = new Map(
    mayhemChampionRows.map((row) => [String(row.championId || "").trim(), row.name?.en || ""]),
  );
  return Object.fromEntries(
    Object.entries(shopChampionIds || {}).map(([key, numeric]) => [
      Number(numeric),
      { championId: key, name: names.get(key) || key },
    ]),
  );
})();

function resolveChampionPortraitId(input = {}) {
  const { byNumeric, byNorm, byDdragonKey } = maps;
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
  bundledChampByNumeric,
  resolveChampionPortraitId,
  championPortraitUrl,
  maps,
};