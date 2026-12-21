"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { buildNote, buildOfferNotes } = require("../src/shared/facts");
const { parseBuildPage } = require("../src/shared/buildPage");
const { indexData } = require("../src/shared/catalog");
const { matchAugmentName } = require("../src/shared/matchName");
const { statsAreBehindGame, formatStatsDate } = require("../src/shared/patch");
const { interpretLiveData } = require("../src/shared/liveClient");
const { titleRegions } = require("../src/shared/layout");

const root = path.join(__dirname, "..");
const augments = JSON.parse(fs.readFileSync(path.join(root, "bundled/arammayhem/augments.json"), "utf8"));
const descriptions = JSON.parse(fs.readFileSync(path.join(root, "bundled/descriptions.json"), "utf8"));
const combos = JSON.parse(fs.readFileSync(path.join(root, "bundled/arammayhem/combos.json"), "utf8")).rows;
const catalog = indexData(augments, descriptions);
const compared = augments.meta.comparedTo.patch;

function noteFor(championId, augmentName, takenNames = []) {
  const augment = catalog.list.find((entry) => entry.name === augmentName);
  const takenIds = takenNames.map((name) => catalog.list.find((entry) => entry.name === name).augmentId);
  const rows = combos.filter(
    (row) => row.championId === championId && row.augmentIds.includes(augment.augmentId),
  );
  return buildNote({
    augment,
    championName: championId,
    comboRows: rows,
    takenIds,
    nameOf: (id) => catalog.byId[id].name,
    comparedPatch: compared,
  });
}

const forbidden = /great fit|good fit|situational|win rate|\bS tier\b|\bA tier\b|#1 on/i;
const plumbing = /No champion tag|No combo published|Tagged |Listed on|pick rate #|Marked \d|simulated game|Effect:|…|↓|@/;

test("Jinx notes without a champion page are the overall pick rate", () => {
  const note = noteFor("Jinx", "Salvation");
  const text = note.lines.join(" ");
  assert.equal(note.label, "");
  assert.equal(note.tier, "");
  assert.equal(note.badge, "");
  assert.match(text, /Picked in 13\.64% of games, up 0\.43 points since patch 26\.23/);
  assert.doesNotMatch(text, /shockwave/i);
  assert.doesNotMatch(text, forbidden);
  assert.doesNotMatch(text, plumbing);
});

test("a listed tier is the site letter, and an unlisted card has none", () => {
  const page = {
    augments: [
      { name: "Soul Siphon", rarity: "gold", tier: "S", rank: 4, appearance: "12.27%" },
      { name: "Still Here", rarity: "gold", tier: "S", rank: 6, appearance: "10.67%" },
    ],
    combos: [],
  };
  const soul = buildNote({
    augment: catalog.list.find((entry) => entry.name === "Soul Siphon"),
    championName: "Jinx",
    page,
    comparedPatch: compared,
  });
  assert.equal(soul.label, "S on Jinx");
  assert.equal(soul.badge, "4th");
  assert.match(soul.lines.join(" "), /12\.27%/);
  assert.match(soul.lines.join(" "), /Picked in 29\.3%/);
  const salvation = buildNote({
    augment: catalog.list.find((entry) => entry.name === "Salvation"),
    championName: "Jinx",
    page,
    comparedPatch: compared,
  });
  assert.equal(salvation.tier, "");
  assert.equal(salvation.label, "");
  assert.doesNotMatch(salvation.lines.join(" "), /\bS\b/);
});

test("a combo write-up is the explanation, and the card text is not repeated", () => {
  const page = {
    augments: [{ name: "Infernal Conduit", rarity: "prismatic", tier: "S", rank: 1, appearance: "19.27%" }],
    combos: [
      {
        augments: ["Infernal Conduit"],
        writeup: "Brand's best augment. A single ability stacks multiple layers of Infernal Conduit.",
      },
    ],
  };
  const note = buildNote({
    augment: catalog.list.find((entry) => entry.name === "Infernal Conduit"),
    championName: "Brand",
    page,
    comparedPatch: compared,
  });
  const text = note.lines.join(" ");
  assert.equal(note.label, "S on Brand");
  assert.match(text, /Brand's best augment/);
  assert.match(text, /stacks multiple layers/);
  assert.doesNotMatch(text, /stacking Burn/i);
  assert.doesNotMatch(text, plumbing);
});

test("name matching accepts a near miss and rejects garbage", () => {
  assert.equal(matchAugmentName("Salvatian", catalog.list).name, "Salvation");
  assert.equal(matchAugmentName("Soul Siphon", catalog.list).name, "Soul Siphon");
  assert.equal(matchAugmentName("BEES!!!", catalog.list).name, "BEES!!!");
  assert.equal(matchAugmentName("asdf", catalog.list), null);
  assert.equal(matchAugmentName("Gold", catalog.list), null);
});

test("patch staleness compares the patch number, not the 16 vs 26 label", () => {
  assert.equal(statsAreBehindGame("26.24", "16.24.1"), false);
  assert.equal(statsAreBehindGame("26.24", "16.25.1"), true);
  assert.equal(formatStatsDate("2026-12-17"), "Dec 17");
});

test("live client data recognizes ARAM Mayhem and the local player", () => {
  const parsed = interpretLiveData({
    activePlayer: {
      summonerName: "Matthew",
      abilities: { Q: { abilityLevel: 3 }, W: { abilityLevel: 1 }, E: { abilityLevel: 2 }, R: { abilityLevel: 1 } },
    },
    allPlayers: [
      { summonerName: "Someone", championName: "Ashe", level: 11, isDead: false, items: [] },
      {
        summonerName: "Matthew",
        championName: "Jinx",
        level: 7,
        isDead: true,
        items: [{ itemID: 3031, displayName: "Infinity Edge", count: 1 }],
      },
    ],
    gameData: { gameMode: "KIWI", gameTime: 700, gameVersion: "16.24.111.222" },
  });
  assert.equal(parsed.isMayhem, true);
  assert.equal(parsed.championName, "Jinx");
  assert.equal(parsed.level, 7);
  assert.equal(parsed.dead, true);
  assert.equal(parsed.items[0].name, "Infinity Edge");
  assert.equal(parsed.abilities.Q, 3);
  assert.equal(interpretLiveData({ gameData: { gameMode: "ARAM" } }).isMayhem, false);
});

test("title regions sit on the three card columns", () => {
  const regions = titleRegions();
  assert.equal(regions.length, 3);
  assert.equal(regions[0].x, 559);
  assert.equal(regions[1].x - regions[0].x, 276);
  assert.ok(regions[2].x < 1920);
});

test("the champion page parser keeps the site's letter and build", () => {
  const html = `
    <h2>Best Augments for Jinx</h2>
    <a><div class="text-rarity-gold" title="Soul Siphon">Soul Siphon</div>
      <span class="text-tier-s">S · #4</span>
      <span>Appearance rate: <span class="font-data">12.27%</span></span>
    </a>
    <h2>Augment Combos for Jinx</h2>
    <div data-combo-list></div>
    <h3>Ways to Build</h3>
    <a title="Infinity Edge"></a><a title="Runaan&#39;s Hurricane"></a>
    <span>Pick Rate <span class="font-data">6.30%</span></span>
    <span>Win Rate <span class="font-data">48.77%</span></span>
    <h2>Starting Items</h2>
    <h2>Skill Priority</h2>
    <span class="text-primary">Q&gt;E&gt;W</span>
    <span>Pick Rate <span class="font-data">36.48%</span></span>
    <span>Win Rate <span class="font-data">52.32%</span></span>
    <h2>Core Builds</h2>
  `;
  const page = parseBuildPage(html);
  assert.equal(page.augments.length, 1);
  assert.equal(page.augments[0].tier, "S");
  assert.equal(page.augments[0].rank, 4);
  assert.equal(page.augments[0].appearance, "12.27%");
  assert.deepEqual(page.build.items, ["Infinity Edge", "Runaan's Hurricane"]);
  assert.equal(page.build.winRate, "48.77%");
  assert.equal(page.skills.order, "Q > E > W");
});

test("descriptions are the effect, with numbers filled or the phrase left out", () => {
  const salvation = descriptions.byAugmentId.salvation;
  const soul = descriptions.byAugmentId.soul_siphon;
  assert.match(salvation.effect, /shockwave/i);
  assert.match(salvation.effect, /50%/);
  assert.match(soul.effect, /12%/);
  assert.match(soul.effect, /25%/);
  for (const record of Object.values(descriptions.byAugmentId)) {
    assert.doesNotMatch(record.effect, /[…↓@]|#…|\.\.\./);
    assert.doesNotMatch(record.effect, /tier|win rate|great fit/i);
  }
});
