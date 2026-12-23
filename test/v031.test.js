"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { parseOpggBuild, parseUggBuild } = require("../src/shared/buildParser");
const { assembleFinalBuild, itemSetTitle, shortFunBuildName, slugify, withFinalBuild, compactBuildName } = require("../src/shared/itemBuild");
const { buildItemSet, itemSetUid } = require("../src/main/lcuWriter");
const { nextSkillToLevel, skillHighlightState, expandMaxOrder, canRank } = require("../src/shared/skillLevel");
const { overlayHasStatusBox, overlayShouldShow } = require("../src/shared/overlayView");
const {
  readFunBuilds,
  indexFunBuilds,
  indexItems,
  championMeta,
  buildsForLiveChampion,
} = require("../src/shared/funBuilds");
const { indexData } = require("../src/shared/catalog");

const root = path.join(__dirname, "..");
const perkstyles = JSON.parse(fs.readFileSync(path.join(root, "fixtures/perkstyles.json"), "utf8"));

test("item set titles stay short and Final Build is six left-to-right slots", () => {
  assert.equal(itemSetTitle("Standard"), "MN: Standard");
  assert.equal(itemSetTitle("On-Hit Poison"), "MN: On-Hit Poison");
  assert.equal(itemSetTitle("AP Burn"), "MN: AP Burn");
  assert.equal(itemSetTitle("Core 2"), "MN: Core 2");
  assert.equal(itemSetTitle("On-Hit Poison Singed", "Singed"), "MN: On-Hit Poison");
  assert.equal(compactBuildName("Mayhem Notes: Standard"), "Standard");
  assert.doesNotMatch(itemSetTitle("Standard"), /Mayhem Notes|OP\.GG|Summoner's Rift|Custom/);

  const sr = parseOpggBuild(fs.readFileSync(path.join(root, "fixtures/opgg/jinx-sr.html"), "utf8"));
  const finalIds = assembleFinalBuild(sr.items);
  assert.equal(finalIds.length, 6);
  assert.deepEqual(finalIds.slice(0, 3), sr.items.core);
  assert.equal(finalIds[3], sr.items.boots[0]);
  assert.ok(sr.items.fourth.includes(finalIds[4]));
  assert.equal(new Set(finalIds).size, 6);

  const standard = buildItemSet({
    champId: 222,
    buildSlug: "standard",
    title: itemSetTitle("Standard"),
    map: "SR",
    items: {
      starter: sr.items.starter,
      final: finalIds,
      situational: sr.items.situational.filter((id) => !finalIds.includes(id)),
    },
  });
  assert.equal(standard.title, "MN: Standard");
  assert.equal(standard.uid, "mayhem-notes-222-standard");
  assert.deepEqual(
    standard.blocks.map((block) => block.type),
    ["Starters", "Final Build", "Situational"],
  );
  assert.deepEqual(
    standard.blocks.find((block) => block.type === "Final Build").items.map((item) => Number(item.id)),
    finalIds,
  );

  const core2 = buildItemSet({
    champId: 222,
    buildSlug: "core-2",
    title: itemSetTitle("Core 2"),
    items: { final: assembleFinalBuild({ ...sr.items, core: sr.cores[1].items }) },
  });
  assert.equal(core2.uid, itemSetUid(222, "core-2"));
  assert.equal(core2.title, "MN: Core 2");
  assert.notEqual(core2.uid, standard.uid);
});

test("multi-build item sets include OP.GG cores and researched Fun Builds", () => {
  const sr = parseOpggBuild(fs.readFileSync(path.join(root, "fixtures/opgg/jinx-sr.html"), "utf8"));
  assert.ok(sr.cores.length >= 2);
  assert.equal(sr.skillPath.length, 18);

  const ugg = parseUggBuild(JSON.parse(fs.readFileSync(path.join(root, "fixtures/ugg/jinx-sr.json"), "utf8")), {
    mode: "sr",
    role: "adc",
    perkstyles,
    region: "12",
    rank: "10",
  });
  assert.equal(ugg.skillPath.length, 18);
  assert.ok(ugg.items.fourth.length >= 1);
  const uggFinal = assembleFinalBuild(ugg.items);
  assert.ok(uggFinal.length >= 4);
  assert.ok(uggFinal.length <= 6);

  const data = readFunBuilds();
  const augments = JSON.parse(fs.readFileSync(path.join(root, "bundled/arammayhem/augments.json"), "utf8"));
  const descriptions = JSON.parse(fs.readFileSync(path.join(root, "bundled/descriptions.json"), "utf8"));
  const items = JSON.parse(fs.readFileSync(path.join(root, "bundled/arammayhem/items.json"), "utf8"));
  const champions = JSON.parse(fs.readFileSync(path.join(root, "bundled/arammayhem/champions.json"), "utf8"));
  const catalog = indexData(augments, descriptions);
  const index = indexFunBuilds(data, {
    catalogById: catalog.byId,
    catalogList: catalog.list,
    itemsByName: indexItems(items),
    champions: championMeta(champions),
  });
  const singed = buildsForLiveChampion(index, "Singed", "Singed").filter((build) => (build.items || []).some((item) => item.gameItemId));
  assert.ok(singed.length >= 1);
  const fun = singed[0];
  const funName = shortFunBuildName(fun.title, fun.champion);
  assert.equal(funName, "On-Hit Poison");
  const funSet = buildItemSet({
    champId: 27,
    buildSlug: slugify(funName),
    title: itemSetTitle(funName),
    items: {
      final: fun.items.map((item) => Number(item.gameItemId)).filter((id) => id > 0).slice(0, 6),
    },
  });
  assert.equal(funSet.title, "MN: On-Hit Poison");
  assert.equal(funSet.uid, "mayhem-notes-27-on-hit-poison");
  assert.ok(funSet.blocks.find((block) => block.type === "Final Build").items.length >= 1);
  for (const item of funSet.blocks.find((block) => block.type === "Final Build").items) {
    assert.ok(fun.items.some((row) => String(row.gameItemId) === String(item.id)));
  }

  const decorated = withFinalBuild(sr.items);
  assert.equal(decorated.final.length, 6);
});

test("next skill highlight uses the 1-18 path and hides when no point is unspent", () => {
  const path = ["Q", "W", "E", "Q", "Q", "R", "Q", "W", "Q", "W", "R", "W", "W", "E", "E", "R", "E", "E"];
  const level4 = nextSkillToLevel({
    level: 4,
    abilities: { Q: 1, W: 1, E: 1, R: 0 },
    skillPath: path,
  });
  assert.equal(level4, "Q");

  const even = skillHighlightState({
    level: 3,
    abilities: { Q: 1, W: 1, E: 1, R: 0 },
    skillPath: path,
  });
  assert.equal(even.visible, false);
  assert.equal(even.ability, null);
  assert.equal(nextSkillToLevel({ level: 3, abilities: { Q: 1, W: 1, E: 1, R: 0 }, skillPath: path }), null);

  const rAtSix = nextSkillToLevel({
    level: 6,
    abilities: { Q: 3, W: 1, E: 1, R: 0 },
    skillPath: path,
  });
  assert.equal(rAtSix, "R");
  assert.equal(canRank("R", { Q: 3, W: 1, E: 1, R: 0 }, 5), false);
  assert.equal(canRank("Q", { Q: 3, W: 1, E: 1, R: 0 }, 5), false);

  const expanded = expandMaxOrder(["Q", "W", "E"]);
  assert.equal(expanded.length, 18);
  assert.equal(expanded[5], "R");
  assert.equal(expanded[10], "R");
  assert.equal(expanded[15], "R");
  assert.equal(expanded.filter((letter) => letter === "Q").length, 5);
});

test("in-game overlay has zero floating stats-updated status box", () => {
  const html = fs.readFileSync(path.join(root, "src/renderer/overlay.html"), "utf8");
  const js = fs.readFileSync(path.join(root, "src/renderer/overlay.js"), "utf8");
  const css = fs.readFileSync(path.join(root, "src/renderer/overlay.css"), "utf8");
  assert.equal(overlayHasStatusBox(html, js), false);
  assert.doesNotMatch(html, /id="status"/);
  assert.doesNotMatch(html, /Usual build/);
  assert.doesNotMatch(js, /Stats updated/);
  assert.doesNotMatch(js, /renderStatus/);
  assert.doesNotMatch(css, /\.status/);
  assert.match(html, /skill-highlight/);
  assert.equal(overlayShouldShow({ visible: false, skillHighlight: { visible: false } }), false);
  assert.equal(overlayShouldShow({ visible: true }), true);
  assert.equal(overlayShouldShow({ skillHighlight: { visible: true, ability: "Q" } }), true);
});
