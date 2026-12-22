"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { parseOpggBuild } = require("../src/shared/buildParser");
const { uniqueStarterItems, uniqueStarterIds, withFinalBuild } = require("../src/shared/itemBuild");
const { buildItemSet } = require("../src/main/lcuWriter");
const {
  filterLiveBuilds,
  liveFunBuildsForMode,
  livePanels,
  liveGuideModel,
  allowsMayhemLiveData,
} = require("../src/shared/liveGuide");

const root = path.join(__dirname, "..");

test("Summoner's Rift and Standard ARAM live builds exclude Mayhem Fun Builds", () => {
  const mixed = [
    { slug: "standard", name: "Standard" },
    { slug: "core-2", name: "Core 2" },
    { slug: "on-hit-poison", name: "On-Hit Poison", funBuildId: "singed-ethereal-weapon-812" },
  ];
  assert.deepEqual(
    filterLiveBuilds("custom-sr", mixed).map((row) => row.slug),
    ["standard", "core-2"],
  );
  assert.deepEqual(
    filterLiveBuilds("sr", mixed).map((row) => row.slug),
    ["standard", "core-2"],
  );
  assert.deepEqual(
    filterLiveBuilds("aram", mixed).map((row) => row.slug),
    ["standard", "core-2"],
  );
  assert.deepEqual(
    filterLiveBuilds("custom-aram", mixed).map((row) => row.slug),
    ["standard", "core-2"],
  );
  assert.equal(liveFunBuildsForMode("custom-sr", { builds: mixed }), null);
  assert.equal(liveFunBuildsForMode("aram", { builds: mixed }), null);
  assert.equal(allowsMayhemLiveData("custom-sr"), false);
  assert.equal(allowsMayhemLiveData("aram"), false);

  const yi = JSON.parse(fs.readFileSync(path.join(root, "fixtures/desktop-yi-build.json"), "utf8"));
  const model = liveGuideModel({ build: yi, live: { inGame: true, level: 4, abilities: { Q: 1, W: 1, E: 1, R: 0 } } });
  assert.equal(model.mayhem, false);
  assert.equal(model.funActive, false);
  assert.equal(model.liveFunBuilds, null);
  assert.ok(model.builds.every((choice) => !choice.funBuildId));
  assert.doesNotMatch(JSON.stringify(model), /arammayhem|Fun Build|Ethereal Weapon/i);
  assert.deepEqual(
    model.starters.map((item) => item.name),
    ["Gustwalker Hatchling", "Health Potion"],
  );
});

test("ARAM Mayhem live guide includes researched Fun Builds", () => {
  const mixed = [
    { slug: "standard", name: "Standard" },
    { slug: "on-hit-poison", name: "On-Hit Poison", funBuildId: "singed-ethereal-weapon-812" },
  ];
  assert.equal(filterLiveBuilds("mayhem", mixed).length, 2);
  assert.ok(liveFunBuildsForMode("mayhem", { championName: "Singed", builds: mixed }));
  const singed = JSON.parse(fs.readFileSync(path.join(root, "fixtures/desktop-build.json"), "utf8"));
  const model = liveGuideModel({
    build: singed,
    live: { inGame: true, level: 4, abilities: { Q: 1, W: 1, E: 1, R: 0 } },
  });
  assert.equal(model.mayhem, true);
  assert.equal(model.showRunes, false);
  assert.equal(model.funActive, true);
  assert.ok(model.builds.some((choice) => choice.slug === "standard"));
  assert.ok(model.builds.some((choice) => choice.funBuildId));
  assert.ok(model.otherFunBuilds.length >= 1);
});

test("starter items are deduplicated by id and name", () => {
  const parsed = parseOpggBuild(fs.readFileSync(path.join(root, "fixtures/opgg/jinx-sr.html"), "utf8"));
  assert.deepEqual(parsed.items.starter, [1086, 2003, 1055]);

  const dupes = uniqueStarterItems([
    { id: 1102, name: "Gustwalker Hatchling" },
    { id: 1102, name: "Gustwalker Hatchling" },
    { id: 1106, name: "Gustwalker Hatchling" },
    { id: 2003, name: "Health Potion" },
  ]);
  assert.deepEqual(
    dupes.map((item) => item.name),
    ["Gustwalker Hatchling", "Health Potion"],
  );
  assert.deepEqual(uniqueStarterIds([1102, 1102, 2003]), [1102, 2003]);

  const decorated = withFinalBuild({ starter: [1102, 1102, 2003], core: [6672], boots: [3006] });
  assert.deepEqual(
    decorated.starter.map((item) => item.id),
    [1102, 2003],
  );

  const set = buildItemSet({
    champId: 11,
    buildSlug: "standard",
    items: { starter: [1102, 1102, 2003], final: [6672, 6676, 3036, 3006, 6333, 3026] },
  });
  assert.deepEqual(
    set.blocks.find((block) => block.type === "Starters").items.map((item) => item.id),
    ["1102", "2003"],
  );
});

test("Live Game view switching keeps Build Guide and Players apart", () => {
  assert.deepEqual(livePanels("guide"), { view: "guide", showGuide: true, showPlayers: false });
  assert.deepEqual(livePanels("players"), { view: "players", showGuide: false, showPlayers: true });
  assert.deepEqual(livePanels(""), { view: "guide", showGuide: true, showPlayers: false });
  const html = fs.readFileSync(path.join(root, "src/renderer/desktop.html"), "utf8");
  assert.match(html, /data-live-view="guide"/);
  assert.match(html, /data-live-view="players"/);
  assert.match(html, /id="live-guide"/);
  assert.match(html, /id="live-players"/);
  assert.doesNotMatch(html, /id="live-fun-builds"/);
  assert.doesNotMatch(html, /type="checkbox"/);
});

test("desktop UI bundles Plus Jakarta Sans and JetBrains Mono and uses custom switches", () => {
  const css = fs.readFileSync(path.join(root, "src/renderer/desktop.css"), "utf8");
  const html = fs.readFileSync(path.join(root, "src/renderer/desktop.html"), "utf8");
  assert.match(css, /Plus Jakarta Sans/);
  assert.match(css, /JetBrains Mono/);
  assert.match(css, /plus-jakarta-sans-latin-400\.woff2/);
  assert.match(css, /jetbrains-mono-latin-400\.woff2/);
  assert.doesNotMatch(css, /Segoe UI/);
  assert.ok(fs.existsSync(path.join(root, "src/renderer/fonts/plus-jakarta-sans-latin-400.woff2")));
  assert.ok(fs.existsSync(path.join(root, "src/renderer/fonts/plus-jakarta-sans-latin-700.woff2")));
  assert.ok(fs.existsSync(path.join(root, "src/renderer/fonts/jetbrains-mono-latin-500.woff2")));
  assert.match(html, /role="switch"/);
  assert.match(html, /League Client Writes/);
  assert.match(html, /Data Management/);
  assert.match(html, /Fun Builds and ARAM Mayhem notes: arammayhem.com/);
  const js = fs.readFileSync(path.join(root, "src/renderer/desktop.js"), "utf8");
  assert.doesNotMatch(js, /Source: arammayhem/);
  assert.doesNotMatch(js, /\$\{build\.sourceLabel\}/);
});
