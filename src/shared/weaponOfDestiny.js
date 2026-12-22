"use strict";

const { normalizeName } = require("./matchName");
const WOD = "weapon_of_destiny";

// Curated first purchases, not estimates of item win rates.
const plans = [
  ["endless_hunger", "AD and omnivamp reward extended fights.",
    "Aatrox Ambessa Belveth Briar Camille Darius Fiora Hecarim Illaoi Irelia JarvanIV Jax Kayn Kled LeeSin MasterYi MonkeyKing Naafiri Nilah Nocturne Olaf Pantheon RekSai Renekton Rengar Riven Samira Trundle Tryndamere Urgot Vi Viego Warwick XinZhao Yasuo Yone Yorick Zaahen"],
  ["blade_of_the_ruined_king", "Each stack adds attack speed, AD and life steal.",
    "Akshan Ashe Caitlyn Kaisa Kalista Kayle Kindred KogMaw Twitch Varus Vayne Yunara"],
  ["lord_dominiks_regards", "Stack armor penetration for sustained physical damage.",
    "Aphelios Corki Draven Ezreal Gangplank Graves Jhin Jinx MissFortune Quinn Senna Sivir Smolder Tristana Xayah Zeri"],
  ["serpents_fang", "Stack AD and lethality for physical burst.",
    "Jayce Khazix Lucian Pyke Qiyana Shaco Talon Zed"],
  ["heartsteel", "Every stack goes into health for frontline durability.",
    "Alistar Amumu Blitzcrank Braum Chogath DrMundo Galio Gnar KSante Leona Malphite Maokai Nautilus Nunu Ornn Poppy Rammus Rell Sejuani Shen Sion Skarner TahmKench Taric Thresh Volibear Zac"],
  ["overlords_bloodmail", "Build health and turn bonus health into attack damage.",
    "Garen Nasus Sett"],
  ["dawncore", "Stacks improve AP and healing and shielding power.",
    "Ivern Janna Karma Lulu Milio Nami Rakan Renata Seraphine Sona Soraka Yuumi"],
  ["riftmaker", "Health and AP support long fights in melee range.",
    "Gwen Lillia Mordekaiser Rumble Shyvana Singed Swain Udyr Vladimir"],
  ["shadowflame", "Stack AP and flat magic penetration for spell damage.",
    "Ahri Akali Anivia Annie AurelionSol Aurora Azir Bard Brand Cassiopeia Diana Ekko Elise Evelynn Fiddlesticks Fizz Gragas Heimerdinger Hwei Karthus Kassadin Katarina Kennen Leblanc Lissandra Locke Lux Malzahar Mel Morgana Neeko Nidalee Orianna Ryze Sylas Syndra Taliyah Teemo TwistedFate Veigar Velkoz Vex Viktor Xerath Ziggs Zilean Zoe Zyra"],
];

const planByChampion = new Map();
for (const [id, reason, champions] of plans) {
  for (const champ of champions.split(" ")) planByChampion.set(normalizeName(champ), { id, reason });
}

function createDestinyGuide(rows, champions) {
  const byId = new Map();
  const byName = new Map();
  const byKey = new Map();
  const aliases = new Map(champions.map(c => [normalizeName(c.name.en), c.championId]));
  // Some finished items are listed as components because a quest can upgrade them.
  const exceptions = new Set(["infinity_edge", "rabadons_deathcap", "wooglets_witchcap"]);
  for (const row of rows) {
    const item = { name: row.name.en, eligible: row.category === "legendary" || exceptions.has(row.itemId) };
    byId.set(Number(row.gameItemId), item);
    byName.set(normalizeName(item.name), item);
    byKey.set(row.itemId, item);
  }
  for (const [id, name] of [[3042, "Muramana"], [3040, "Seraph's Embrace"], [0, "Ultra Hydra"], [0, "Void Immolation"]]) {
    const item = { name, eligible: true };
    if (id) byId.set(id, item);
    byName.set(normalizeName(name), item);
  }

  return function destinyGuide(live, championId) {
    if (!live?.inGame || !live.isMayhem) return null;
    const unknown = { label: "Check inventory", name: "Target uncertain", detail: "Check your first eligible Legendary before picking." };
    if (live.inventoryKnown === false || !Array.isArray(live.items)) return unknown;
    const candidates = [];
    for (const raw of live.items) {
      if (!raw) continue;
      const slot = Number.isInteger(raw.slot) ? raw.slot : null;
      if (slot !== null && (slot < 0 || slot > 5)) continue;
      const item = byId.get(Number(raw.id)) || byName.get(normalizeName(raw.name));
      if (!item || item.eligible) candidates.push({ item, slot });
    }
    if (candidates.length) {
      if (candidates.length > 1 && candidates.some(c => c.slot === null)) return unknown;
      candidates.sort((a,b) => a.slot - b.slot);
      const first = candidates[0];
      if (!first.item || first.slot === candidates[1]?.slot) return unknown;
      return { label: first.slot === null ? "Upgrades" : "Upgrades · Slot " + (first.slot + 1),
        name: first.item.name, detail: candidates.length > 1
          ? "Move a different eligible item ahead of it before picking to change the target."
          : "Your first eligible Legendary is already equipped." };
    }
    const champ = aliases.get(normalizeName(championId)) || championId;
    const plan = planByChampion.get(normalizeName(champ));
    const item = plan && byKey.get(plan.id);
    if (!item?.eligible) return null;
    return { label: "Build first", name: item.name, detail: plan.reason };
  };
}

module.exports = { WOD, createDestinyGuide };
