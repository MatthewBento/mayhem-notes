"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { parseGrades, gradeOffer } = require("../src/shared/augmentGrades");
const { cardFrames } = require("../src/shared/cardFrames");
const note = name => ({ found: true, name });
const offer = ["Bolstered", "Slap Around", "Ice Cold"].map(note);
const tierRow = (name, tier) => '<tr class="augment-row is-silver"><td><span class="augment-name">' +
  name + '</span></td><td><span class="tier-pill">T' + tier + '</span></td></tr>';
const html = '<title>Seraphine ARAM Mayhem Build: Best Items, Augments (26.23)</title>' +
  tierRow("Slap Around", 1) + tierRow("Ice Cold", 2) + tierRow("Bolstered", 3);

test("Seraphine combination preserves screen order and identifies the strongest published grade", () => {
  const grades = parseGrades(html, "Seraphine", "26.24");
  const rows = gradeOffer(offer, "Seraphine", grades);
  assert.equal(rows[0].gradeSource, "AM.net · 26.23");
  const mixed = gradeOffer([offer[0], { ...offer[1], tier: "S" }, offer[2]], "Seraphine", grades);
  assert.equal(mixed[1].grade, "S");
  assert.equal(mixed[1].best, true);
  assert.deepEqual(rows.map(row => row.grade), ["C","A","B"]);
  assert.deepEqual(rows.filter(row => row.best).map(row => row.name), ["Slap Around"]);
});

test("reject another champion, wrong patch and missing data", () => {
  assert.equal(parseGrades(html, "Brand", "26.24"), null);
  assert.equal(parseGrades(html, "Seraphine", "26.25"), null);
  assert.equal(parseGrades("", "Seraphine", "26.24"), null);
  assert.ok(parseGrades(html.replace("Seraphine", "Miss Fortune"), "Miss Fortune", "26.24"));
});

test("ties, incomplete scans and inconsistent sources do not produce a top pick", () => {
  for (const grades of [
    { bolstered: { grade:"S" }, slaparound: { grade:"S" }, icecold: { grade:"D" } },
    { bolstered: { grade:"S" } },
  ]) assert.equal(gradeOffer(offer, "Seraphine", grades).some(row => row.best), false);
  const mixed = gradeOffer(offer.map(row => ({ ...row, tier:"D" })), "Seraphine", { bolstered:{grade:"S"} });
  assert.equal(mixed.some(row => row.best), false);
  assert.equal(gradeOffer(offer, "Seraphine", null)[0].grade, "");
});

test("exceptional interactions apply only to the named champion", () => {
  const cards = [note("Infernal Conduit"), note("Back To Basics")];
  const grades = { infernalconduit: { grade:"S" }, backtobasics: { grade:"B" } };
  assert.deepEqual(gradeOffer(cards, "Brand", grades).map(row => row.grade), ["S+","B"]);
  assert.deepEqual(gradeOffer(cards, "Karma", grades).map(row => row.grade), ["S","Avoid"]);
  assert.deepEqual(gradeOffer(cards, "Lux", grades).map(row => row.grade), ["S","B"]);
});

test("three centered rims yield separate title regions at multiple scales", () => {
  for (const scale of [1,2]) {
    const width = 938 * scale, height = 620 * scale;
    const bitmap = Buffer.alloc(width * height * 4);
    assert.equal(cardFrames(bitmap,width,height), null);
    for (const x of [60,356,652]) {
      for (let y = 58 * scale; y < 70 * scale; y++) {
        bitmap.fill(255, (y * width + x * scale) * 4, (y * width + (x + 225) * scale) * 4);
      }
    }
    const frame = cardFrames(bitmap,width,height);
    for (const [i,r] of frame.regions.entries()) {
      assert.ok(Math.abs(r.x + r.width/2 - (173 + i * 296) * scale) < 4);
      assert.ok(r.y < 260 * scale && r.y + r.height > 260 * scale);
    }
  }
});
