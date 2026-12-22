"use strict";

const snapshot = require("../../bundled/ways.json");
const {shopBlocks} = require("./mayhemShop");
const {version, recipes, championIds} = require("../../bundled/shop.json");
const champions = require("../../bundled/arammayhem/champions.json").rows;
const names = new Map(require("../../bundled/arammayhem/items.json").rows.map(i=>[Number(i.gameItemId),i.name.en]));
names.set(2526,"Whispering Circlet");
names.set(3119,"Winter's Approach");

// Local priorities. A site's champion-wide skill statistics aren't attached to item rows.
const groups = {
  QEW: "Aatrox Ambessa Mordekaiser Aurora Blitzcrank Cassiopeia Darius Diana DrMundo Ekko Elise Ezreal Fiora Galio Gragas Graves Hwei Irelia Jax Jhin KSante Kalista Karma Karthus Kayle Khazix Kled LeeSin Lissandra Naafiri Nidalee Nilah Orianna Ornn Pantheon Poppy Pyke Qiyana Quinn Rell Riven Ryze Samira Seraphine Sett Sion Smolder Swain Syndra TahmKench Taliyah Talon Thresh Trundle Varus Veigar Vi Viego Xayah XinZhao Yasuo Yone Yorick Zed Zeri Ziggs Zilean Zoe",
  QWE: "Ahri AurelionSol Lucian Akali Akshan Anivia Annie Aphelios Azir Bard Belveth Shen Braum Caitlyn Camille Chogath Corki Draven Evelynn Gangplank Gnar Gwen Hecarim Illaoi JarvanIV Jayce Jinx Kaisa Kennen Kindred Leona Lillia Locke Lux MasterYi Mel MissFortune MonkeyKing Nasus Nocturne Olaf Renekton Rengar Senna Sivir Skarner Vex Vladimir Xerath Yunara Zaahen",
  WEQ: "Alistar Brand Fiddlesticks LeBlanc Nautilus Nunu Rakan Rammus Sejuani Shaco Shyvana Sona Soraka Urgot Warwick Yuumi",
  WQE: "Ashe Briar KogMaw Malphite Morgana Nami RekSai Sylas Vayne",
  EQW: "Amumu Garen Fizz Heimerdinger Kassadin Katarina Kayn Lulu Malzahar Maokai Neeko Rumble Singed Teemo Tristana TwistedFate Twitch Velkoz Viktor Zac Zyra",
  RWE: "Udyr",
  EWQ: "Ivern Janna Milio Renata Taric Tryndamere Volibear",
};
const priorities = {};
for (const [order, list] of Object.entries(groups))
  for (const name of list.split(" ")) priorities[name.toLowerCase()] = order;

const flex = {
  azir:{ap:"WQE"}, sona:{support:"WQE"}, soraka:{support:"WQE"},
  rumble:{ap:"QEW"}, heimerdinger:{ap:"WQE"}, kayn:{ad:"QWE"},
  shen:{tank:"QEW"}, zac:{tank:"EWQ"}, nautilus:{tank:"WQE"},
  leona:{tank:"WEQ"}, draven:{ad:"QWE"}, katarina:{ad:"EQW",ap:"QEW"},
  ashe:{ap:"WQE"}, alistar:{ap:"QWE"}, amumu:{tank:"EQW"},
  blitzcrank:{tank:"QWE"}, gnar:{ap:"WQE"}, janna:{ap:"WQE"},
  karma:{support:"EQW"}, maokai:{tank:"QWE"}, malphite:{ap:"QEW",tank:"WEQ"},
  milio:{ap:"QEW"}, nasus:{ap:"EQW"}, senna:{support:"QWE"},
  shaco:{ad:"EQW"}, shyvana:{ap:"EWQ"}, sylas:{ad:"EWQ",tank:"WEQ"},
  tahmkench:{tank:"QWE"}, trundle:{ap:"EQW"}, varus:{ap:"WQE"},
  volibear:{ap:"EWQ",tank:"WQE"}, warwick:{ap:"QWE"},
  missfortune:{ap:"EQW",ad:"QWE"}, kaisa:{ap:"WQE"}, ezreal:{ap:"WEQ"},
  kogmaw:{ap:"EQW"}, twitch:{ap:"EWQ"}, lucian:{ap:"WQE"},
};

function purchase(id) {
  return ({2530:2526,3121:3119})[id] || id;
}

function rosterChoices(championId, page) {
  const champ = champions.find(c=>c.championId === championId);
  if (!champ) return [];
  const live = page?.ways?.filter(row=>row.items?.length===6 && row.items.every(i=>recipes[purchase(i)]));
  const rows = live?.length >= 2 ? live : snapshot[championId] || [];
  const key = championId.toLowerCase();
  const result = [];
  const seen = new Set();
  for (const row of rows) {
    const ids = row.items.map(purchase);
    const signature = ids.slice().sort().join("-");
    if (seen.has(signature)) continue;
    seen.add(signature);
    if (!row.core) {
      // Prefer stacking and mana items over a late capstone or boots as the opener.
      const early = [3119,2526,3003,3004,3084,6655,2503,3118,6657,3078,3153,6672,6676];
      const first = early.find(id=>ids.includes(id)) || ids.find(id=>!recipes[id]?.[2].includes("Boots") && ![3089,3135,3031,3036,3137].includes(id));
      if (first) ids.unshift(...ids.splice(ids.indexOf(first),1));
    }
    const type = row.type.split("-")[0];
    const onHit = ids.some(id=>[3124,3153,3302].includes(id));
    const order = key === "varus" && onHit ? "WQE" : flex[key]?.[type] || priorities[key];
    if (!order) continue;
    const label = row.type.split("-").map(t=>({ap:"AP",ad:"AD",tank:"Tank",hybrid:"Hybrid",support:"Support"})[t]).join("/");
    const unique = ids.find(i=>rows.every(r=>r===row || !r.items.map(purchase).includes(i)));
    const distinguishing = ids.find(i=>!result.some(c=>c.items.final.some(item=>item.id===i)));
    const detail = names.get(unique || distinguishing || ids.at(-1));
    let name = label + " · " + detail;
    if (result.some(c=>c.name===name)) name += " " + (result.length+1);
    const tile = id=>({id,name:names.get(id),icon:"https://ddragon.leagueoflegends.com/cdn/"+version+"/img/item/"+id+".png"});
    const final = ids.map(tile);
    const start = shopBlocks({final:ids,situational:[]},championIds[championId])?.[0];
    const starter = /start/i.test(start?.type) ? start.items.map(({id,count})=>{
      const item = tile(Number(id));
      if (count > 1) item.name += " ×"+count;
      return item;
    }) : [];
    result.push({name,title:name,slug:"way-"+signature,kind:"way",
      skillOrder:order.split("").join(" > "),skills:order.split(""),skillPath:[],
      sourceLabel:"arammayhem.com · "+(rows===live ? page.patch : "26.24 snapshot"),
      sourceUrl:"https://arammayhem.com/build/"+champ.slug+"/",
      note:row.core ? "Matched to a published core build." : "Estimated purchase order.",
      pickRate:row.pickRate,winRate:row.winRate,
      shopName:champ.name.en+" · "+name,items:{final,core:final,starter,boots:[],situational:[]}});
  }
  return result;
}

module.exports = { rosterChoices, priorities };
