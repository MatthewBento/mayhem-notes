"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { buildNote, buildOfferNotes } = require("../src/shared/facts");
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

test("Jinx notes are the effect and the overall pick rate", () => {
  const note = noteFor("Jinx", "Salvation");
  const text = note.lines.join(" ");
  assert.equal(note.label, "");
  assert.equal(note.badge, "");
  assert.match(text, /50%/);
  assert.match(text, /shockwave/i);
  assert.match(text, /Picked in 13\.64% of games, up 0\.43 points since patch 26\.23/);
  assert.doesNotMatch(text, forbidden);
  assert.doesNotMatch(text, plumbing);
  assert.equal(note.lines.length <= 3, true);
});

test("notes do not turn a published combo into a rating", () => {
  const note = noteFor("Brand", "Infernal Conduit");
  const text = `${note.label} ${note.lines.join(" ")}`;
  assert.equal(note.label, "");
  assert.match(text, /Burn/i);
  assert.doesNotMatch(text, plumbing);
  assert.doesNotMatch(text, /\bgod\b/i);
});

test("a shared combo is not written into the note", () => {
  const jeweled = catalog.list.find((entry) => entry.name === "Jeweled Gauntlet").augmentId;
  const missile = catalog.list.find((entry) => entry.name === "Magic Missile").augmentId;
  const withPair = buildOfferNotes({
    names: [{ augmentId: missile }],
    catalogById: catalog.byId,
    championId: "Brand",
    championName: "Brand",
    combos,
    taken: [{ augmentId: jeweled }],
    comparedPatch: compared,
  });
  const text = withPair[0].lines.join(" ");
  assert.doesNotMatch(text, /combo|Tagged|Listed/);
  assert.match(text, /Picked in/);
  assert.equal(noteFor("Brand", "Jeweled Gauntlet").label, "");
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
