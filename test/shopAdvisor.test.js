"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { buildShopAdvisor, detectStyle } = require("../src/shared/shopAdvisor");
const { bootDesktopPayload, liveDesktopPayload, createUiState, applyDesktopPayload } = require("../src/shared/desktopState");

test("buildShopAdvisor returns null outside game or without known inventory", () => {
  assert.equal(buildShopAdvisor({ live: { inGame: false, inventoryKnown: true, gold: 1500, items: [] } }), null);
  assert.equal(buildShopAdvisor({ live: { inGame: true, inventoryKnown: false, gold: 1500, items: [] } }), null);
});

test("buildShopAdvisor tracks owned items, component-adjusted costs, and budget-aware nextBuys", () => {
  const build = {
    buildName: "AP Poke",
    items: {
      final: [
        { id: 3020, name: "Sorcerer's Shoes" }, // 1100g (Boots 300g)
        { id: 2503, name: "Blackfire Torch" },  // 2800g (3802 Lost Chapter 1200g + 2508 Fated Ashes 900g)
        { id: 3135, name: "Void Staff" },       // 3000g (4630 + 1026)
      ],
    },
  };
  const live = {
    inGame: true,
    inventoryKnown: true,
    gold: 1000,
    items: [
      { id: 3020, count: 1 }, // Sorcerer's Shoes owned
      { id: 3802, count: 1 }, // Lost Chapter owned (1200g toward Blackfire Torch)
    ],
  };

  const advisor = buildShopAdvisor({ build, live, itemNames: { 2508: "Fated Ashes", 3802: "Lost Chapter" } });
  assert.ok(advisor);
  assert.equal(advisor.style, "AP");
  assert.equal(advisor.gold, 1000);
  assert.equal(advisor.items[0].status, "owned");
  assert.equal(advisor.items[0].remainingCost, 0);

  // Blackfire Torch: 2800 - 1200 (Lost Chapter) = 1600g remaining; gold is 1000g -> status "next", not affordable
  assert.equal(advisor.items[1].status, "next");
  assert.equal(advisor.items[1].remainingCost, 1600);
  assert.equal(advisor.items[1].affordable, false);

  // Next buy should recommend Fated Ashes (900g <= 1000g)
  assert.equal(advisor.nextBuys.length, 1);
  assert.equal(advisor.nextBuys[0].id, 2508);
  assert.equal(advisor.nextBuys[0].cost, 900);
  assert.equal(advisor.nextBuys[0].kind, "component");

  // With 1650g, Blackfire Torch completion itself becomes affordable
  const rich = buildShopAdvisor({ build, live: { ...live, gold: 1650 } });
  assert.equal(rich.items[1].status, "affordable");
  assert.equal(rich.items[1].affordable, true);
  assert.equal(rich.nextBuys.length, 1);
  assert.equal(rich.nextBuys[0].id, 2503);
  assert.equal(rich.nextBuys[0].kind, "complete");
  assert.equal(rich.nextBuys[0].cost, 1600);
});

test("buildShopAdvisor does not double-count shared components across two build items", () => {
  const build = {
    buildName: "AD Crit",
    items: {
      final: [
        { id: 3031, name: "Infinity Edge" },       // 3500g (1038 + 1037 Pickaxe 875g + 1018)
        { id: 3036, name: "Lord Dominik's Regards" }, // 3300g (3035 + 6670)
      ],
    },
  };
  const live = {
    inGame: true,
    inventoryKnown: true,
    gold: 500,
    items: [{ id: 1037, count: 1 }], // one Pickaxe (875g)
  };
  const advisor = buildShopAdvisor({ build, live });
  assert.equal(advisor.items[0].remainingCost, 3500 - 875);
  assert.equal(advisor.items[1].remainingCost, 3300);
});

test("buildShopAdvisor picks style-matched counters and clears them when covered", () => {
  const counterTips = [
    { id: "heal", title: "Healing", enemies: ["Soraka", "Vladimir"] },
    { id: "tank", title: "Tanks", enemies: ["Ornn", "Sion"] },
  ];
  const apBuild = {
    buildName: "AP Burst",
    items: { final: [{ id: 2503, name: "Blackfire Torch" }] },
  };
  const adBuild = {
    buildName: "AD Crit",
    items: { final: [{ id: 3031, name: "Infinity Edge" }] },
  };

  // AP champion with 850g and Amplifying Tome (400g) -> Oblivion Orb costs 800 - 400 = 400g (affordable!)
  const apAdvisor = buildShopAdvisor({
    build: apBuild,
    live: { inGame: true, inventoryKnown: true, gold: 450, items: [{ id: 1052, count: 1 }] },
    counterTips,
  });
  assert.equal(apAdvisor.style, "AP");
  assert.equal(apAdvisor.counters.length, 2);
  assert.equal(apAdvisor.counters[0].id, 3916); // Oblivion Orb
  assert.equal(apAdvisor.counters[0].remainingCost, 400);
  assert.equal(apAdvisor.counters[0].affordable, true);
  assert.equal(apAdvisor.counters[1].id, 3135); // Void Staff

  // AD champion gets Executioner's Calling + LDR
  const adAdvisor = buildShopAdvisor({
    build: adBuild,
    live: { inGame: true, inventoryKnown: true, gold: 800, items: [] },
    counterTips,
  });
  assert.equal(adAdvisor.style, "AD");
  assert.equal(adAdvisor.counters[0].id, 3123); // Executioner's Calling
  assert.equal(adAdvisor.counters[0].affordable, true);
  assert.equal(adAdvisor.counters[1].id, 3036); // Lord Dominik's Regards

  // Once Oblivion Orb (3916) is owned, heal counter clears even if counterTips wasn't re-filtered
  const coveredAdvisor = buildShopAdvisor({
    build: apBuild,
    live: { inGame: true, inventoryKnown: true, gold: 900, items: [{ id: 3916, count: 1 }] },
    counterTips,
  });
  assert.equal(coveredAdvisor.counters.some((c) => c.threatId === "heal"), false);
  assert.equal(coveredAdvisor.counters.length, 1);
  assert.equal(coveredAdvisor.counters[0].threatId, "tank");
});

test("desktopState carries shopAdvisor through boot and live payloads", () => {
  const sample = { active: true, gold: 1200, style: "AP", items: [], nextBuys: [], counters: [] };
  const boot = bootDesktopPayload({ shopAdvisor: sample });
  assert.deepEqual(boot.shopAdvisor, sample);
  const live = liveDesktopPayload({ shopAdvisor: sample });
  assert.deepEqual(live.shopAdvisor, sample);
  const ui = applyDesktopPayload(createUiState(), live);
  assert.deepEqual(ui.shopAdvisor, sample);
});

test("buildShopAdvisor does not recommend new purchases when all 6 inventory slots are full", () => {
  const build = {
    buildName: "AP Poke",
    items: {
      final: [
        { id: 2503, name: "Blackfire Torch" }, // needs Lost Chapter (3802, 1200g) + Fated Ashes (2508, 900g)
      ],
    },
  };
  const sixCompletedItems = [
    { id: 3020, count: 1 },
    { id: 6653, count: 1 },
    { id: 3157, count: 1 },
    { id: 3135, count: 1 },
    { id: 3089, count: 1 },
    { id: 3165, count: 1 },
  ];
  const advisor = buildShopAdvisor({
    build,
    live: { inGame: true, inventoryKnown: true, gold: 1300, items: sixCompletedItems },
  });
  assert.deepEqual(advisor.nextBuys, []);
  assert.equal(advisor.items[0].affordable, false);

  // When one of the 6 slots holds a consumed component (Amplifying Tome 1052), upgrading it into Oblivion Orb (3916) fits in 0 net slots
  const withComponent = buildShopAdvisor({
    build,
    live: {
      inGame: true,
      inventoryKnown: true,
      gold: 500,
      items: [...sixCompletedItems.slice(0, 5), { id: 1052, count: 1 }],
    },
    counterTips: [{ id: "heal", title: "Healing", enemies: ["Soraka"] }],
  });
  assert.equal(withComponent.counters[0].id, 3916);
  assert.equal(withComponent.counters[0].remainingCost, 400);
  assert.equal(withComponent.counters[0].affordable, true);
});

test("buildShopAdvisor excludes incompatible upgraded boots when upgraded boots are already equipped", () => {
  const build = {
    buildName: "AP Burst",
    items: { final: [{ id: 3020, name: "Sorcerer's Shoes" }] },
  };
  const advisor = buildShopAdvisor({
    build,
    live: {
      inGame: true,
      inventoryKnown: true,
      gold: 1500,
      items: [{ id: 3020, count: 1 }], // Sorcerer's Shoes already equipped
    },
    counterTips: [{ id: "cc", title: "Crowd control", enemies: ["Leona", "Morgana"] }],
  });
  // Must NOT recommend Mercury's Treads (3111); should fall back to Banshee's Veil (3102)
  assert.equal(advisor.counters.some((c) => c.id === 3111), false);
  assert.equal(advisor.counters.length, 1);
  assert.equal(advisor.counters[0].id, 3102);
});
