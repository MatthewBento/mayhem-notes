"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "src/renderer/overlay.html"), "utf8");
const js = fs.readFileSync(path.join(root, "src/renderer/overlay.js"), "utf8");
const css = fs.readFileSync(path.join(root, "src/renderer/overlay.css"), "utf8");

test("skill level-up overlay keeps its anchored box and badge placement", () => {
  assert.match(css, /#skill-highlight \{\s*position: absolute;\s*width: 48px;\s*height: 48px;\s*pointer-events: none;\s*\}/);
  assert.match(css, /\.skill-glow \{\s*position: absolute;\s*inset: -1px;\s*border: 2px solid #ffe089;/);
  assert.match(css, /\.skill-badge \{\s*position: absolute;\s*left: 50%;\s*bottom: calc\(150% \+ 16px\);\s*transform: translateX\(-50%\);/);
  assert.match(js, /skillEl\.style\.left = `\$\{slot\.x\}px`;/);
  assert.match(js, /skillEl\.style\.top = `\$\{slot\.y\}px`;/);
  assert.match(js, /skillEl\.style\.width = `\$\{slot\.size\}px`;/);
  assert.match(js, /skillEl\.style\.height = `\$\{slot\.size\}px`;/);
  assert.doesNotMatch(css, /@keyframes skill-(?:sheen|breathe|gleam)[\s\S]*?(?:left|top|width|height|inset)\s*:/);
});

test("skill level-up gleam is a clipped GPU sheen that runs only while shown", () => {
  assert.match(html, /class="skill-glow"><span class="skill-sheen"/);
  assert.match(html, /class="skill-badge"[\s\S]*class="skill-sheen"/);
  assert.match(js, /sheen\.className = "skill-sheen"/);
  assert.match(css, /\.skill-sheen \{\s*position: absolute;\s*inset: 0;[\s\S]*overflow: hidden;[\s\S]*pointer-events: none;/);
  assert.match(css, /transform: translate3d\(-180%, 0, 0\) skewX\(-18deg\)/);
  assert.match(css, /will-change: transform, opacity/);
  assert.match(css, /#skill-highlight:not\(\[hidden\]\) \.skill-glow \{[\s\S]*animation: skill-gleam/);
  assert.match(css, /#skill-highlight:not\(\[hidden\]\) \.skill-glow::before \{[\s\S]*animation: skill-breathe/);
  assert.match(css, /#skill-highlight:not\(\[hidden\]\) \.skill-sheen::before \{[\s\S]*animation: skill-sheen/);
  assert.match(css, /#skill-highlight\[hidden\][\s\S]*display: none !important/);
  assert.doesNotMatch(css, /(?:^|\n)\.skill-glow \{[^}]*animation:/);
  assert.doesNotMatch(css, /(?:^|\n)\.skill-sheen::before \{[^}]*animation:/);
  assert.match(css, /@keyframes skill-sheen \{[\s\S]*transform: translate3d/);
  assert.match(css, /@keyframes skill-breathe \{[\s\S]*opacity:/);
  assert.match(css, /@keyframes skill-gleam \{[\s\S]*filter: brightness/);
});

test("teammate spells require a known ally and contain only reported spell names", () => {
  const { interpretLiveData } = require("../src/shared/liveClient");
  const { publicSettings } = require("../src/shared/settings");
  assert.equal(publicSettings({}).showTeamSpells, false);
  assert.equal(publicSettings({ showTeamSpells: true }).showTeamSpells, true);
  const summonerSpells = {
    summonerSpellOne: { displayName: "Flash", cooldown: 300 },
    summonerSpellTwo: { displayName: "Mark" },
  };
  const self = { championName: "Jinx", riotId: "Me#1", team: "ORDER", summonerSpells };
  const ally = { ...self, championName: "Lux", riotId: "Ally#1" };
  const allPlayers = [self, ally, { ...ally, riotId: "Enemy#1", team: "CHAOS" },
    { ...ally, riotId: "Other#1", summonerSpells: null }];
  const read = activePlayer => interpretLiveData({ activePlayer, allPlayers }).teamSpells;
  assert.deepEqual(read({}), []);
  assert.deepEqual(read(self), [{ champion: "Lux", first: "Flash", second: "Mark" }]);
  ally.summonerSpells = { summonerSpellTwo: { displayName: "Heal" } };
  assert.deepEqual(read(self), [{ champion: "Lux", first: "", second: "Heal" }]);
});

test("the spell panel can show alone and clears during stale polls, offers and focus changes", () => {
  const { visibleTeamSpells, overlayShouldShow } = require("../src/shared/overlayView");
  const live = { inGame: true, teamSpells: [{ champion: "Lux", first: "Flash", second: "Heal" }] };
  const state = { enabled: true, focused: true, live };
  assert.equal(overlayShouldShow({ teamSpells: visibleTeamSpells(state) }), true);
  for (const change of [{ enabled: false }, { focused: false }, { missingLive: 1 },
    { visible: true }, { sim: true }, { live: { ...live, inGame: false } }]) {
    assert.deepEqual(visibleTeamSpells({ ...state, ...change }), []);
  }
  assert.equal(overlayShouldShow({ teamSpells: [] }), false);
});
