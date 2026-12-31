"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  resolveChampionPortraitId,
  championPortraitUrl,
} = require("../src/shared/championPortrait");

test("resolveChampionPortraitId maps display names and numeric ids to ddragon keys", () => {
  const cases = [
    [{ championName: "Lee Sin" }, "LeeSin"],
    [{ championName: "Jarvan IV" }, "JarvanIV"],
    [{ championName: "Kai'Sa" }, "Kaisa"],
    [{ championName: "Bel'Veth" }, "Belveth"],
    [{ championName: "Nunu & Willump" }, "Nunu"],
    [{ championName: "Wukong" }, "MonkeyKing"],
    [{ championName: "Renata Glasc" }, "Renata"],
    [{ championName: "Dr. Mundo" }, "DrMundo"],
    [{ championNumericId: 64 }, "LeeSin"],
    [{ championNumericId: 59 }, "JarvanIV"],
    [{ championId: "Singed" }, "Singed"],
  ];
  for (const [input, expected] of cases) {
    assert.equal(resolveChampionPortraitId(input), expected, JSON.stringify(input));
  }
});

test("championPortraitUrl uses the resolved ddragon asset key", () => {
  const url = championPortraitUrl("16.24.1", "LeeSin");
  assert.equal(url, "https://ddragon.leagueoflegends.com/cdn/16.24.1/img/champion/LeeSin.png");
  assert.equal(championPortraitUrl("16.24.1", ""), "");
});