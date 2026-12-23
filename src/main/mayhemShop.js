"use strict";

const { mana, recipes, version } = require("../../bundled/shop.json");
const has = (id, tag) => recipes[id]?.[2].includes(tag);
const price = id => recipes[id]?.[0];
const parts = id => recipes[id]?.[1] || [];

function style(ids) {
  const score = tag => ids.filter(id => has(id, tag)).length;
  const ap = score("SpellDamage"), ad = score("Damage");
  if (ap > ad) return "ap";
  if (ad > ap) return "ad";
  return "other";
}

function shopBlocks(items, champId) {
  const final = items.final;
  const core = final.filter(id => !has(id, "Boots"));
  if (!core.length || !recipes[core[0]]) return null;
  const blocks = [];
  function row(type, ids) {
    const entries = [];
    for (const id of ids) {
      const existing = entries.find(item => item.id === String(id));
      if (existing) existing.count++;
      else entries.push({ id: String(id), count: 1 });
    }
    if (entries.length) blocks.push({type, items: entries});
  }
  const first = core[0] === 228002 ? 3089 : core[0];
  const chapter = first === 4645 && mana.includes(Number(champId));
  const components = id => parts(id).filter(price).sort((a,b) => price(b) - price(a));
  const starter = chapter ? 3802 : parts(first).includes(3070) ? 3070 : components(first).find(id => price(id) <= 1400) ||
    (price(first) <= 1400 ? first : null);
  if (starter) {
    const pots = Math.min(5, Math.floor((1400 - price(starter)) / price(2003)));
    row(chapter ? "Mana start • separate from Shadowflame" : "Starting items • 1400g",
      [starter, ...Array(pots).fill(2003)]);
  }
  // Separate blocks keep repeated components associated with the right purchase.
  for (const [index,id] of final.slice(0,3).entries()) {
    if (id === 228002) {
      row("Quest • Deathcap", [...components(3089), 3089]);
      row("Quest • Hourglass", [...components(3157), 3157]);
      row("Quest reward • automatic", [228002]);
      continue;
    }
    if (id === first && chapter) {
      row("Shadowflame • actual recipe", [...components(id), id]);
      continue;
    }
    row("Core build order " + (index + 1), [...components(id), id]);
  }
  row("Core final build", final);
  const used = new Set(final);
  function options(label, ids) {
    const available = ids.filter(id => !used.has(id));
    row(label, available);
    available.forEach(id => used.add(id));
  }
  const type = style(core);
  if (type === "ap") {
    options("Vs high HP tanks", [6653, 4633]);
    options("Vs magic resist • choose one", [3135, 3137]);
    options("Vs healing", [3165]);
    options("Vs burst", [3157, 3102]);
  } else if (type === "ad") {
    options("Vs tanks • sustained attacks", [3153]);
    options("Vs armor • choose one", [3036, 6694]);
    options("Vs healing • replaces other Last Whisper upgrades", [3033]);
  } else {
    options("Vs physical damage", [3143, 3110]);
    options("Vs magic damage", [3065, 4401]);
    options("Vs healing on attackers", [3075]);
  }
  options("Situational", items.situational);
  if (Number(champId) !== 69) options("Boots options", [
    ...(type === "ap" ? [3020] : type === "ad" ? [3006] : []), 3158, 3047, 3111]);
  for (const [index,id] of final.entries()) {
    if (index >= 3 && components(id).length) row("Finish item " + (index + 1), [...components(id), id]);
  }
  return blocks;
}

const itemNames = new Map(require("../../bundled/arammayhem/items.json").rows
  .map(item => [Number(item.gameItemId), item.name.en]));

const fortune = [
  ["AP", [2503,3020,6653,4645,3135,3089]],
  ["Lethality", [3142,3158,6696,6694,3814,3072]],
  ["Crit", [6676,3006,3031,3036,3094,3072]],
  ["AD • sustained attacks", [6672,3006,3153,3072,3036,3031]],
];

function buildChoices(champion, choices) {
  const key = String(champion).toLowerCase().replace(/[^a-z]/g, "");
  if (key !== "missfortune") return choices;
  const extra = fortune.map(([name, ids]) => {
    const final = ids.map(id => ({id, name: itemNames.get(id) || String(id),
      icon: "https://ddragon.leagueoflegends.com/cdn/" + version + "/img/item/" + id + ".png"}));
    return {slug: "mf-" + name.split(" ")[0].toLowerCase(), name, title:name,
      sourceLabel:"Mayhem Notes • curated", items:{final, core:final, starter:[], boots:[], situational:[]}};
  });
  return [...choices, ...extra];
}

module.exports = { shopBlocks, buildChoices };
