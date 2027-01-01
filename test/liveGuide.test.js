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
  const html = desktopSource();
  assert.match(html, /data-live-view="guide"/);
  assert.match(html, /data-live-view="players"/);
  assert.match(html, /id="live-guide"/);
  assert.match(html, /id="live-players"/);
  assert.doesNotMatch(html, /id="live-fun-builds"/);
  assert.doesNotMatch(html, /type="checkbox"/);
});

function desktopSource() {
  const files = [
    "src/renderer/desktop-app/index.html",
    "src/renderer/desktop-app/App.jsx",
    "src/renderer/desktop-app/styles.css",
    "src/renderer/desktop.html",
  ];
  return files
    .filter((file) => fs.existsSync(path.join(root, file)))
    .map((file) => fs.readFileSync(path.join(root, file), "utf8"))
    .join("\n");
}

test("desktop players lobby uses dense scout rows and recent form summaries", () => {
  const source = desktopSource();
  const app = fs.readFileSync(path.join(root, "src/renderer/desktop-app/App.jsx"), "utf8");
  assert.match(source, /scout-row/);
  assert.match(source, /scout-grid-head/);
  assert.match(source, /scout-panel-grid/);
  assert.match(source, /scout-cell-form/);
  assert.match(app, /scout-links-toggle/);
  assert.doesNotMatch(app, /scout-links-inline|scout-rank-wide/);
  assert.doesNotMatch(source, /form-micro/);
  assert.match(source, /scout-rank-value/);
  assert.match(source, /scout-cell-links/);
  assert.match(source, /duo-callout-bar/);
  assert.match(source, /duo-pair-mark/);
  assert.doesNotMatch(app, /Match notes|import Companion|<Companion/);
  assert.doesNotMatch(source, /lobby-status/);
});

test("desktop UI bundles Inter or Plus Jakarta Sans and uses custom switches", () => {
  const css = desktopSource();
  const html = desktopSource();
  assert.match(css, /Inter|Plus Jakarta Sans/);
  assert.doesNotMatch(css, /Segoe UI/);
  assert.ok(
    fs.existsSync(path.join(root, "src/renderer/fonts/plus-jakarta-sans-latin-400.woff2")) ||
      fs.existsSync(path.join(root, "node_modules/@fontsource/inter/files/inter-latin-400-normal.woff2")),
  );
  assert.match(html, /role="switch"/);
  assert.match(html, /arammayhem\.com/);
  assert.doesNotMatch(html, /1 · /);
  assert.doesNotMatch(html, /2 · Skill Order/);
  assert.doesNotMatch(css, /Source: arammayhem/);
});

test("both desktop settings views explain automatic imports and cleanup scope", () => {
  for (const file of ["desktop-app/App.jsx", "desktop.html"]) {
    const view = fs.readFileSync(path.join(root, "src/renderer", file), "utf8");
    assert.match(view, /Automatic imports/);
    assert.match(view, /recommended rune page in champ select/);
    assert.match(view, /before lock-in/);
    assert.match(view, /Mayhem Notes retries with just the selected build/);
    assert.match(view, /Item set cleanup/);
    assert.match(view, /personal item sets and rune pages/);
    assert.match(view, /“Blitz” as a separate word/);
  }
});

test("switching to an order-only variant clears the prior path and priority", () => {
  const build = {
    championId: "Zoe", mode: "mayhem", selectedBuildSlug: "alternate",
    skillPath: ["Q", "W", "E", "Q"], skills: ["Q", "E", "W"],
    builds: [{ slug: "standard" }, { slug: "alternate", skillOrder: "E > Q > W" }],
  };
  const live = { inGame: true, level: 4, abilities: { Q: 1, W: 1, E: 1, R: 0 } };
  const { skills } = liveGuideModel({ build, live });
  assert.deepEqual(skills.path.slice(0, 4), ["E", "Q", "W", "E"]);
  assert.equal(skills.nextAbility, "E");
  assert.equal(skills.nextColumn, 4);
  assert.equal(skills.maxOrder, "Max E \u203a Q \u203a W");
  const standard = liveGuideModel({ build: { ...build, selectedBuildSlug: "standard" }, live });
  assert.equal(standard.skills.nextAbility, "Q");
});

test("partial and malformed plans finish with legal ranks and on-time ultimates", () => {
  const { canRank } = require("../src/shared/skillLevel");
  for (const skillPath of [["Q", "W", "E", "E"], Array(18).fill("Q")]) {
    const { skills } = liveGuideModel({ build: { skillOrder: "Q > W > E", skillPath } });
    const ranks = { Q: 0, W: 0, E: 0, R: 0 };
    if (skillPath.length === 4) assert.deepEqual(skills.path.slice(0, 4), skillPath);
    skills.path.forEach((key, index) => {
      assert.ok(canRank(key, ranks, index + 1));
      assert.equal(key === "R", [6, 11, 16].includes(index + 1));
      ranks[key]++;
    });
    assert.deepEqual(ranks, { Q: 5, W: 5, E: 5, R: 3 });
  }
});

test("future picks follow spent ranks between levels without prompting early", () => {
  const live = { inGame: true, level: 6, abilities: { Q: 3, W: 2, E: 1, R: 0 } };
  const build = { skillOrder: "Q > W > E" };
  const { skills } = liveGuideModel({ build, live });
  assert.equal(skills.nextColumn, 0);
  assert.equal(skills.footer, "");
  assert.equal(skills.path[6], "R");
  const missing = liveGuideModel({ build: {}, live: { ...live, level: 7 } });
  assert.deepEqual(missing.skills.path, []);
  assert.equal(missing.skills.nextAbility, "");
});

test("desktop guide leads with the skill track and wraps in narrow panels", () => {
  const desktop = path.join(root, "src/renderer/desktop-app");
  const app = fs.readFileSync(path.join(desktop, "App.jsx"), "utf8");
  const css = fs.readFileSync(path.join(desktop, "styles.css"), "utf8");
  assert.match(app, /<SkillPlan skills=\{model.skills\} \/>\s*<article className="panel purchase-plan">/);
  assert.ok(app.includes('aria-current={skills.nextColumn === index + 1'));
  assert.match(css, /@container guide [^{]+\{\s*\.skill-track \{ grid-template-columns: repeat\(9,/);
});
