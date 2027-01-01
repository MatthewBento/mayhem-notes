"use strict";

const { rosterChoices } = require("./roster");
const { shopBlocks } = require("./mayhemShop");
const { recipes, version, championIds } = require("../../bundled/shop.json");
const { funBuildItems, shortFunBuildName, slugify } = require("../shared/itemBuild");
const names = new Map(require("../../bundled/arammayhem/items.json").rows.map(i=>[Number(i.gameItemId),i.name.en]));
names.set(3095, "Stormrazor");
names.set(2526, "Whispering Circlet");
names.set(3119, "Winter's Approach");

// Reserve only one slot for each mutually exclusive item line.
const groups = [
  [3036,3033,6694,3302,3071], [3135,3137,8010,3302],
  [3003,3004,3119,2526], [3053,3156,6673], [3089,228002], [3157,228002],
];
function conflicts(ids, id) {
  if (ids.includes(id)) return true;
  if (recipes[id]?.[2].includes("Boots") && ids.some(i=>recipes[i]?.[2].includes("Boots"))) return true;
  return groups.some(g=>g.includes(id) && ids.some(i=>g.includes(i)));
}

function planFor(build, variants) {
  const requested = funBuildItems(build).map(i=>i.id === 3097 ? 3095 : i.id);
  const quest = requested.includes(228002) || /wooglet/i.test(build.title);
  const targets = quest ? [228002,...requested] : requested;
  // Components and Guardian starters are not final inventory slots.
  const pins = targets.filter(id=>id===228002 || recipes[id]?.[1].length && ![1042,1058,1026,3802,3070,3177].includes(id));
  if (requested.includes(3070) && !pins.some(id=>groups[2].includes(id))) pins.push(3004);
  const score = v=>v.items.final.reduce((n,i)=>n+(pins.includes(i.id)?10:0)
    +(quest && recipes[i.id]?.[2].includes("SpellDamage")?1:0),0);
  const ranked = variants.slice().sort((a,b)=>score(b)-score(a));
  const candidates = ranked.flatMap(v=>v.items.final.map(i=>i.id));
  const ids = [];
  for (const id of [...pins,...candidates]) {
    if (!conflicts(ids,id)) ids.push(id);
    if (ids.length===6) break;
  }
  if (ids.length!==6) return null;
  // Stacking purchases need time to mature, even when filling a missing slot.
  const stack = ids.findIndex(id=>[6657,3084,3119,2526,3003,3004].includes(id));
  if (!quest && stack>0) ids.unshift(...ids.splice(stack,1));
  const final = ids.map(id=>({id,gameItemId:String(id),name:names.get(id),
    icon:"https://ddragon.leagueoflegends.com/cdn/"+version+"/img/item/"+id+".png"}));
  const blocks = shopBlocks({final:ids,situational:[]},championIds[build.championId]);
  const steps = blocks.filter(b=>/^(Starting|Mana start|Core build order|Shadowflame|Quest|Finish item)/.test(b.type))
    .map(b=>b.items.map(({id,count})=>(names.get(Number(id)) || id)+(count>1?" ×"+count:"")).join(" → "));
  // Structured copy of each step so the UI can draw item icons instead of plain text.
  const stepItems = blocks.filter(b=>/^(Starting|Mana start|Core build order|Shadowflame|Quest|Finish item)/.test(b.type))
    .map(b=>b.items.map(({id,count})=>({
      id:Number(id), gameItemId:String(id), name:String(names.get(Number(id)) || id), count,
      icon:"https://ddragon.leagueoflegends.com/cdn/"+version+"/img/item/"+id+".png",
    })));
  const starter = blocks[0].items.map(({id,count})=>({
    id:Number(id), name:names.get(Number(id))+(count>1?" ×"+count:""),
    icon:"https://ddragon.leagueoflegends.com/cdn/"+version+"/img/item/"+id+".png",
  }));
  const name = shortFunBuildName(build.title,build.champion);
  return {name,steps,stepItems,slug:slugify(build.id),shopName:build.champion+" · "+name,
    funBuildId:build.id,skills:ranked[0]?.skills,skillOrder:ranked[0]?.skillOrder,
    items:{final,core:final,starter,boots:[],situational:[]}};
}

function attachPlans(index) {
  const byChampion = new Map();
  const counts = new Map();
  for (const build of Object.values(index.byId)) {
    const id = build.championId;
    if (!byChampion.has(id)) byChampion.set(id,rosterChoices(id));
    const plan = planFor(build,byChampion.get(id));
    if (!plan) continue;
    // Keep the original set UID so an existing one-row set is upgraded in place.
    const base = slugify(plan.name);
    const key = id + "/" + base;
    const count = (counts.get(key) || 0) + 1;
    counts.set(key,count);
    if (count === 1) plan.slug = base;
    else {
      plan.name += " (" + count + ")";
      plan.shopName += " (" + count + ")";
    }
    build.plan = plan;
  }
}

module.exports = {attachPlans,planFor};
