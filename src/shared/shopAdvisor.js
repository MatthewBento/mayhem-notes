"use strict";

const { recipes: defaultRecipes } = require("../../bundled/shop.json");
const { enemyCounterTips } = require("./enemyCounters");

const FALLBACK_ITEM_NAMES = {
  1001: "Boots",
  1004: "Faerie Charm",
  1006: "Rejuvenation Bead",
  1011: "Giant's Belt",
  1018: "Cloak of Agility",
  1026: "Blasting Wand",
  1027: "Sapphire Crystal",
  1028: "Ruby Crystal",
  1029: "Cloth Armor",
  1031: "Chain Vest",
  1033: "Null-Magic Mantle",
  1036: "Long Sword",
  1037: "Pickaxe",
  1038: "B. F. Sword",
  1042: "Dagger",
  1043: "Recurve Bow",
  1052: "Amplifying Tome",
  1053: "Vampiric Scepter",
  1057: "Negatron Cloak",
  1058: "Needlessly Large Rod",
  2019: "Steel Sigil",
  2021: "Tunneler",
  2022: "Glowing Mote",
  2420: "Seeker's Armguard",
  2504: "Kaenic Rookern",
  3024: "Glacial Buckler",
  3033: "Mortal Reminder",
  3035: "Last Whisper",
  3036: "Lord Dominik's Regards",
  3044: "Phage",
  3047: "Plated Steelcaps",
  3067: "Kindlegem",
  3071: "Black Cleaver",
  3075: "Thornmail",
  3076: "Bramble Vest",
  3082: "Warden's Mail",
  3102: "Banshee's Veil",
  3108: "Fiendish Codex",
  3110: "Frozen Heart",
  3111: "Mercury's Treads",
  3123: "Executioner's Calling",
  3133: "Caulfield's Warhammer",
  3135: "Void Staff",
  3137: "Cryptbloom",
  3140: "Quicksilver Sash",
  3155: "Hexdrinker",
  3156: "Maw of Malmortius",
  3157: "Zhonya's Hourglass",
  3165: "Morellonomicon",
  3211: "Spectre's Cowl",
  3802: "Lost Chapter",
  3916: "Oblivion Orb",
  4630: "Blighting Jewel",
  4632: "Verdant Barrier",
  6333: "Death's Dance",
  6670: "Noonquiver",
};

const COUNTER_GROUPS = {
  heal: {
    label: "Anti-heal",
    coveredBy: [3076, 3075, 3123, 3033, 3165, 3916, 6609],
    AP: [3916, 3165],
    AD: [3123, 3033],
    TANK: [3076, 3075],
  },
  ap: {
    label: "MR",
    coveredBy: [3065, 4401, 2504, 3111, 3190, 3102, 3156],
    AP: [3102, 3111],
    AD: [3156, 3111],
    TANK: [2504, 3111],
  },
  ad: {
    label: "Armor",
    coveredBy: [3047, 3075, 3110, 3143, 6333, 3157],
    AP: [3157, 3047],
    AD: [6333, 3047],
    TANK: [3110, 3047],
  },
  tank: {
    label: "Pen",
    coveredBy: [3036, 3033, 3135, 3137, 6694, 3071],
    AP: [3135, 3137],
    AD: [3036, 3071],
    TANK: [3071, 3137],
  },
  cc: {
    label: "Tenacity",
    coveredBy: [3111, 3140, 6035, 3222, 3102],
    AP: [3111, 3102],
    AD: [3140, 3111],
    TANK: [3111, 3140],
  },
};

function itemIdOf(item) {
  return Number(item?.id || item?.itemID || item?.gameItemId || item) || 0;
}

function resolveName(id, itemNames, fallbackName) {
  const num = Number(id) || 0;
  return (
    (itemNames && (itemNames[num] || itemNames[String(num)])) ||
    fallbackName ||
    FALLBACK_ITEM_NAMES[num] ||
    (num ? `Item ${num}` : "")
  );
}

function extractFinalItems(build, explicitFinals) {
  if (Array.isArray(explicitFinals) && explicitFinals.length) return explicitFinals;
  if (!build) return [];
  if (Array.isArray(build.items?.final) && build.items.final.length) return build.items.final;
  if (Array.isArray(build.builds) && build.builds.length) {
    const selected =
      build.builds.find((row) => row && row.slug === build.selectedBuildSlug) || build.builds[0];
    if (selected) {
      if (Array.isArray(selected.items?.final) && selected.items.final.length) {
        return selected.items.final;
      }
      const fallback = ["core", "boots", "fourth", "fifth", "sixth"].flatMap(
        (key) => (selected.items?.[key] || []).slice(0, key === "core" ? 3 : 1),
      );
      if (fallback.length) return fallback;
    }
  }
  return ["core", "boots", "fourth", "fifth", "sixth"].flatMap(
    (key) => (build.items?.[key] || []).slice(0, key === "core" ? 3 : 1),
  );
}

function inventoryBag(items) {
  const bag = [];
  for (const row of Array.isArray(items) ? items : []) {
    const id = itemIdOf(row);
    if (!id) continue;
    const count = Math.max(1, Math.min(6, Number(row?.count) || 1));
    for (let i = 0; i < count; i++) bag.push(id);
  }
  return bag;
}

function consumeFromBag(bag, id) {
  const index = bag.indexOf(id);
  if (index < 0) return false;
  bag.splice(index, 1);
  return true;
}

function detectStyle(build, finalItems, liveItems, recipes) {
  const tagged = (item, tag) => {
    const recipe = recipes[itemIdOf(item)];
    return Boolean(recipe && Array.isArray(recipe[2]) && recipe[2].includes(tag));
  };
  const score = (list) =>
    (list || []).reduce(
      (sum, item) => sum + Number(tagged(item, "SpellDamage")) - Number(tagged(item, "Damage")),
      0,
    );
  const apCount =
    (liveItems || []).filter((item) => tagged(item, "SpellDamage")).length +
    (finalItems || []).filter((item) => tagged(item, "SpellDamage")).length;
  const adCount =
    (liveItems || []).filter((item) => tagged(item, "Damage")).length +
    (finalItems || []).filter((item) => tagged(item, "Damage")).length;
  const buildName = String(build?.buildName || build?.title || "");
  if (apCount === 0 && adCount === 0 && /\btank\b/i.test(buildName)) return "TANK";
  const value = score(liveItems) * 2 + score(finalItems);
  if (value > 0) return "AP";
  if (value < 0) return "AD";
  if (/\bAP\b/i.test(buildName)) return "AP";
  if (/\b(AD|crit|lethality|on-hit)\b/i.test(buildName)) return "AD";
  return "TANK";
}

function evaluateRecipe(targetId, bag, recipes, itemNames) {
  if (consumeFromBag(bag, targetId)) {
    const totalCost = recipes[targetId]?.[0] ?? 0;
    return {
      owned: true,
      totalCost,
      paid: totalCost,
      remainingCost: 0,
      consumedCount: 1,
      missing: [],
    };
  }
  const recipe = recipes[targetId];
  if (!recipe) {
    return {
      owned: false,
      totalCost: null,
      paid: 0,
      remainingCost: null,
      consumedCount: 0,
      missing: [],
    };
  }
  const totalCost = Number(recipe[0]) || 0;
  const children = Array.isArray(recipe[1]) ? recipe[1] : [];
  let paid = 0;
  let consumedCount = 0;
  const missing = [];
  for (const childId of children) {
    const child = evaluateRecipe(childId, bag, recipes, itemNames);
    paid += child.paid;
    consumedCount += child.consumedCount;
    if (!child.owned && child.remainingCost != null && child.remainingCost > 0) {
      missing.push({
        id: childId,
        name: resolveName(childId, itemNames),
        cost: child.remainingCost,
        consumedCount: child.consumedCount,
        subMissing: child.missing,
      });
    }
  }
  const remainingCost = Math.max(0, totalCost - paid);
  return {
    owned: false,
    totalCost,
    paid,
    remainingCost,
    consumedCount,
    missing,
  };
}

function canFitSlot(freeSlots, consumedCount) {
  const slotsNeeded = 1 - (Number(consumedCount) || 0);
  return slotsNeeded <= freeSlots;
}

function isUpgradedBoots(id, recipes) {
  if (!id || Number(id) === 1001) return false;
  const tags = recipes[id]?.[2];
  return Array.isArray(tags) && tags.includes("Boots");
}

function pickBudgetBuys(target, gold, freeSlots, itemNames) {
  if (!target || target.owned || target.remainingCost == null || gold == null || gold <= 0) {
    return [];
  }
  if (target.remainingCost <= gold && canFitSlot(freeSlots, target.consumedCount)) {
    return [
      {
        id: target.id,
        name: target.name,
        cost: target.remainingCost,
        kind: "complete",
      },
    ];
  }
  let budget = gold;
  let slotsLeft = freeSlots;
  const buys = [];
  function walk(nodes) {
    for (const node of nodes || []) {
      if (budget <= 0) return;
      const fits = canFitSlot(slotsLeft, node.consumedCount);
      if (node.cost > 0 && node.cost <= budget && fits) {
        buys.push({
          id: node.id,
          name: node.name || resolveName(node.id, itemNames),
          cost: node.cost,
          kind: "component",
        });
        budget -= node.cost;
        slotsLeft -= 1 - (Number(node.consumedCount) || 0);
      } else if (Array.isArray(node.subMissing) && node.subMissing.length) {
        walk(node.subMissing);
      }
    }
  }
  walk(target.missing);
  return buys.slice(0, 4);
}

function buildShopAdvisor(input = {}) {
  const live = input.live || null;
  if (!live || !live.inGame || !live.inventoryKnown) return null;

  const recipes = input.recipes || defaultRecipes || {};
  const itemNames = input.itemNames || {};
  const gold =
    live.gold != null && live.gold !== "" && Number.isFinite(Number(live.gold))
      ? Math.max(0, Math.floor(Number(live.gold)))
      : null;
  const finalItems = extractFinalItems(input.build, input.finalItems).slice(0, 6);
  const style = detectStyle(input.build, finalItems, live.items, recipes);

  const buildBag = inventoryBag(live.items);
  const freeSlots = Math.max(0, 6 - buildBag.length);
  const ownsUpgradedBoots = buildBag.some((id) => isUpgradedBoots(id, recipes));
  const rawOwned = new Set(buildBag);

  let foundNext = false;
  let nextTargetEval = null;
  const items = finalItems.map((raw) => {
    const id = itemIdOf(raw);
    const name = resolveName(id, itemNames, raw?.name);
    if (!id) {
      return {
        id: 0,
        name,
        status: "upcoming",
        remainingCost: null,
        totalCost: null,
        affordable: false,
        missingComponents: [],
      };
    }
    const evaluated = evaluateRecipe(id, buildBag, recipes, itemNames);
    if (evaluated.owned) {
      return {
        id,
        name,
        status: "owned",
        remainingCost: 0,
        totalCost: evaluated.totalCost,
        affordable: false,
        missingComponents: [],
      };
    }
    const fits = canFitSlot(freeSlots, evaluated.consumedCount);
    const affordable =
      gold != null && evaluated.remainingCost != null && evaluated.remainingCost <= gold && fits;
    let status = "upcoming";
    if (!foundNext) {
      foundNext = true;
      status = affordable ? "affordable" : "next";
      nextTargetEval = {
        id,
        name,
        owned: false,
        remainingCost: evaluated.remainingCost,
        totalCost: evaluated.totalCost,
        consumedCount: evaluated.consumedCount,
        affordable,
        missing: evaluated.missing,
      };
    } else if (affordable) {
      status = "affordable";
    }
    return {
      id,
      name,
      status,
      remainingCost: evaluated.remainingCost,
      totalCost: evaluated.totalCost,
      affordable,
      missingComponents: evaluated.missing.map((part) => ({
        id: part.id,
        name: part.name,
        cost: part.cost,
      })),
    };
  });

  const nextBuys = pickBudgetBuys(nextTargetEval, gold, freeSlots, itemNames);
  const nextTarget = nextTargetEval
    ? {
        id: nextTargetEval.id,
        name: nextTargetEval.name,
        remainingCost: nextTargetEval.remainingCost,
        totalCost: nextTargetEval.totalCost,
        affordable: nextTargetEval.affordable,
      }
    : null;

  const tips = Array.isArray(input.counterTips)
    ? input.counterTips
    : input.roster
      ? enemyCounterTips(input.roster, { items: live.items })
      : [];

  const counters = [];
  const seenCounterIds = new Set();
  for (const tip of tips) {
    const threatId = String(tip?.id || "").toLowerCase();
    const group = COUNTER_GROUPS[threatId];
    if (!group) continue;
    if (group.coveredBy.some((coveredId) => rawOwned.has(coveredId))) continue;
    const candidates = group[style] || group.TANK;
    const pickId = candidates.find(
      (candidateId) =>
        !seenCounterIds.has(candidateId) &&
        !rawOwned.has(candidateId) &&
        !(ownsUpgradedBoots && isUpgradedBoots(candidateId, recipes)),
    );
    if (!pickId) continue;
    seenCounterIds.add(pickId);
    const evalBag = inventoryBag(live.items);
    const evaluated = evaluateRecipe(pickId, evalBag, recipes, itemNames);
    const affordable =
      gold != null &&
      evaluated.remainingCost != null &&
      evaluated.remainingCost <= gold &&
      canFitSlot(freeSlots, evaluated.consumedCount);
    counters.push({
      id: pickId,
      name: resolveName(pickId, itemNames),
      threatId,
      threatLabel: group.label,
      enemies: Array.isArray(tip.enemies) ? tip.enemies.slice(0, 5) : [],
      remainingCost: evaluated.remainingCost,
      totalCost: evaluated.totalCost,
      affordable,
    });
    if (counters.length >= 4) break;
  }

  return {
    active: true,
    gold,
    dead: Boolean(live.dead),
    style,
    items,
    nextTarget,
    nextBuys,
    counters,
  };
}

module.exports = {
  buildShopAdvisor,
  detectStyle,
  COUNTER_GROUPS,
  FALLBACK_ITEM_NAMES,
};
