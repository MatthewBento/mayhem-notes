"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const search = require("../src/shared/buildSearch");

const catalog = {
  champions: [{ name: "Jinx", buildIds: [1, 2] }, { name: "Kai’Sa" }, { name: "Miss Fortune" }],
  augments: [{ name: "Blast", description: "Mystic Punch synergy" }, { name: "Mystic Punch" }],
  trapOnlyChampions: [{ name: "Zed" }],
  trapsByChampion: { Zed: [{ title: "Trap build" }] },
  byId: { 1: { title: "Like Kaisa", items: [{ name: "Infinity Edge" }] }, 2: { items: ["Shoes"] } },
};

test("empty results clear stale detail selections in both modes", () => {
  for (const mode of ["champion", "augment"]) {
    assert.deepEqual(search(catalog, mode, "xyz", mode === "champion" ? "Jinx" : "Blast"),
      { rows: [], selected: null });
  }
});

test("names outrank mentions and support compact spelling", () => {
  assert.equal(search(catalog, "champion", "KAISA").selected, "Kai’Sa");
  assert.equal(search(catalog, "champion", "missfortune").selected, "Miss Fortune");
  assert.equal(search(catalog, "augment", "mystic").selected, "Mystic Punch");
  assert.equal(search(catalog, "augment", "mystic", "Blast").selected, "Blast");
});

test("terms can appear in any order but must match a single build", () => {
  assert.equal(search(catalog, "champion", "edge jinx").selected, "Jinx");
  assert.equal(search(catalog, "champion", "edge shoes").selected, null);
  assert.equal(search(catalog, "champion", "trap").selected, "Zed");
  assert.equal(search(catalog, "champion", " ").rows.length, 3);
});
