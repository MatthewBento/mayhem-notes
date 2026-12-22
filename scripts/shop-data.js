"use strict";

// node scripts/shop-data.js item.json champion.json (Riot Data Dragon en_US)
const fs = require("fs");
const [items, champs] = process.argv.slice(2).map(p => JSON.parse(fs.readFileSync(p,"utf8")));
if (!items.version || items.version !== champs.version) throw Error("Mismatched patch");
const recipes = {};
for (const [id, item] of Object.entries(items.data)) {
  if (!item.maps[12] || !item.gold.purchasable || !item.gold.total) continue;
  const tags = item.tags.filter(t => ["Damage","SpellDamage","Boots","AttackSpeed","HealAndShieldPower"].includes(t));
  recipes[id] = [item.gold.total, (item.from || []).map(Number), tags];
}
const mana = Object.values(champs.data).filter(c => c.partype === "Mana").map(c => Number(c.key));
fs.writeFileSync("bundled/shop.json", JSON.stringify({version:items.version,mana,recipes,championIds:Object.fromEntries(Object.entries(champs.data).map(([key,c])=>[key,Number(c.key)]))})+"\n");
