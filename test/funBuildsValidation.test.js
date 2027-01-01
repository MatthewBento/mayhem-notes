"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const MAX_AUGMENTS_PER_GAME = 4;

const EXCLUSIVE_ITEM_GROUPS = {
  boots: ["Berserker's Greaves", "Boots of Swiftness", "Ionian Boots of Lucidity", "Mercury's Treads", "Plated Steelcaps", "Sorcerer's Shoes", "Symbiotic Soles", "Gluttonous Greaves"],
  lifeline: ["Immortal Shieldbow", "Maw of Malmortius", "Sterak's Gage", "Archangel's Staff", "Seraph's Embrace"],
  armorPen: ["Lord Dominik's Regards", "Mortal Reminder", "Serylda's Grudge", "Terminus", "Black Cleaver"],
  hydra: ["Ravenous Hydra", "Titanic Hydra", "Profane Hydra", "Stridebreaker"],
  tear: ["Manamune", "Muramana", "Archangel's Staff", "Seraph's Embrace", "Winter's Approach", "Fimbulwinter"],
  bami: ["Sunfire Aegis", "Hollow Radiance"],
  spellblade: ["Trinity Force", "Iceborn Gauntlet", "Lich Bane", "Essence Reaver"],
};

test("bundled/fun-builds.json enforces ARAM Mayhem rules, valid IDs, and structured copy", () => {
  const fb = JSON.parse(fs.readFileSync(path.join(root, "bundled/fun-builds.json"), "utf8"));
  const augs = JSON.parse(fs.readFileSync(path.join(root, "bundled/arammayhem/augments.json"), "utf8")).rows;
  const items = JSON.parse(fs.readFileSync(path.join(root, "bundled/arammayhem/items.json"), "utf8")).rows;
  const shop = JSON.parse(fs.readFileSync(path.join(root, "bundled/shop.json"), "utf8"));

  const augById = new Map(augs.map((a) => [a.augmentId, a]));
  const itemByName = new Map(items.map((i) => [i.name.en.toLowerCase(), i]));

  assert.ok(Array.isArray(fb.builds) && fb.builds.length >= 40, "Expected curated fun builds");

  const seenIds = new Set();
  for (const build of fb.builds) {
    assert.ok(!seenIds.has(build.id), `Duplicate build id: ${build.id}`);
    seenIds.add(build.id);

    // Title hygiene
    assert.ok(build.title && !/\(\d+-augment/i.test(build.title), `Slop suffix in title: ${build.title}`);

    // Augment rules: 1..4 valid live Mayhem augments
    assert.ok(Array.isArray(build.augments) && build.augments.length >= 1 && build.augments.length <= MAX_AUGMENTS_PER_GAME,
      `${build.id} has ${build.augments?.length} augments (max ${MAX_AUGMENTS_PER_GAME})`);
    const seenAugs = new Set();
    for (const a of build.augments) {
      const meta = augById.get(a.augmentId);
      assert.ok(meta, `${build.id}: unknown augmentId ${a.augmentId}`);
      assert.ok(!meta.retiredPatch, `${build.id}: retired augment ${a.augmentId}`);
      assert.ok(!seenAugs.has(a.augmentId), `${build.id}: duplicate augment ${a.augmentId}`);
      seenAugs.add(a.augmentId);
    }

    // Item rules: valid, in ARAM shop recipes, no duplicates, no mutually exclusive pairs
    const seenItems = new Set();
    for (const name of build.items || []) {
      const key = name.toLowerCase();
      const meta = itemByName.get(key);
      assert.ok(meta, `${build.id}: unknown item ${name}`);
      assert.ok(shop.recipes[meta.gameItemId], `${build.id}: item not in ARAM shop recipes: ${name}`);
      assert.ok(!seenItems.has(key), `${build.id}: duplicate item ${name}`);
      seenItems.add(key);
    }
    for (const [group, names] of Object.entries(EXCLUSIVE_ITEM_GROUPS)) {
      const low = new Set(names.map((n) => n.toLowerCase()));
      const hits = (build.items || []).filter((n) => low.has(n.toLowerCase()));
      assert.ok(hits.length <= 1, `${build.id}: mutually exclusive ${group} items: ${hits.join(", ")}`);
    }

    // Structured product-quality copy
    assert.ok(typeof build.hook === "string" && build.hook.length >= 25, `${build.id}: missing hook`);
    assert.ok(Array.isArray(build.howItWorks) && build.howItWorks.length >= 2 && build.howItWorks.length <= 4,
      `${build.id}: howItWorks must have 2-4 bullets`);
    assert.ok(Array.isArray(build.playPattern) && build.playPattern.length >= 1 && build.playPattern.length <= 3,
      `${build.id}: playPattern must have 1-3 bullets`);
    const allCopy = [build.hook, ...build.howItWorks, ...build.playPattern].join(" ");
    assert.doesNotMatch(allCopy, /\bbenefits from\b/i, `${build.id}: vague 'benefits from' wording`);
  }
});
