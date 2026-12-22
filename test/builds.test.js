"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { parseOpggBuild, parseUggBuild, championSlug, opggBuildUrl } = require("../src/shared/buildParser");
const { detectGameMode, champSelectSnapshot } = require("../src/shared/gameMode");
const { DEFAULT_SETTINGS, normalizeSettings } = require("../src/shared/settings");
const {
  applyRunes,
  mergeItemSets,
  stripMayhemItemSets,
  buildItemSet,
} = require("../src/main/lcuWriter");
const {
  bootDesktopPayload,
  liveDesktopPayload,
  createUiState,
  applyDesktopPayload,
} = require("../src/shared/desktopState");
const {
  readFunBuilds,
  indexFunBuilds,
  indexItems,
  championMeta,
  funBuildCallout,
  buildsForLiveChampion,
} = require("../src/shared/funBuilds");
const { indexData } = require("../src/shared/catalog");
const { buildOfferNotes } = require("../src/shared/facts");

const root = path.join(__dirname, "..");
const perkstyles = JSON.parse(fs.readFileSync(path.join(root, "fixtures/perkstyles.json"), "utf8"));

test("parses OP.GG Summoner's Rift and ARAM builds from real fixtures", () => {
  const sr = parseOpggBuild(fs.readFileSync(path.join(root, "fixtures/opgg/jinx-sr.html"), "utf8"));
  assert.ok(sr);
  assert.equal(sr.source, "OP.GG");
  assert.equal(sr.runes.primaryStyleId, 8000);
  assert.equal(sr.runes.subStyleId, 8300);
  assert.deepEqual(sr.runes.selectedPerkIds, [8008, 8009, 9103, 8017, 8321, 8313, 5005, 5008, 5011]);
  assert.deepEqual(sr.spells, [4, 21]);
  assert.deepEqual(sr.items.starter, [1086, 2003, 1055, 2003]);
  assert.equal(sr.items.boots[0], 3006);
  assert.deepEqual(sr.items.core, [2523, 3085, 3031]);
  assert.ok(sr.items.situational.includes(3036));
  assert.deepEqual(sr.skills, ["Q", "W", "E"]);

  const aram = parseOpggBuild(fs.readFileSync(path.join(root, "fixtures/opgg/jinx-aram.html"), "utf8"));
  assert.ok(aram);
  assert.equal(aram.runes.primaryStyleId, 8000);
  assert.equal(aram.runes.subStyleId, 8100);
  assert.deepEqual(aram.runes.selectedPerkIds, [8008, 8009, 9103, 8014, 8135, 8139, 5005, 5008, 5001]);
  assert.deepEqual(aram.spells, [4, 6]);
  assert.ok(aram.items.starter.includes(1038));
  assert.ok(aram.items.core.includes(3032));
  assert.equal(championSlug("MonkeyKing"), "monkeyking");
  assert.equal(championSlug("Renata"), "renata");
  assert.equal(opggBuildUrl("jinx", "sr", "adc"), "https://op.gg/lol/champions/jinx/build/adc");
  assert.equal(opggBuildUrl("jinx", "aram"), "https://op.gg/lol/modes/aram/jinx/build");
});

test("reorders U.GG fallback perks into rune slot order", () => {
  const sr = parseUggBuild(JSON.parse(fs.readFileSync(path.join(root, "fixtures/ugg/jinx-sr.json"), "utf8")), {
    mode: "sr",
    role: "adc",
    perkstyles,
    region: "12",
    rank: "10",
  });
  assert.ok(sr);
  assert.equal(sr.source, "U.GG");
  assert.equal(sr.runes.primaryStyleId, 8000);
  assert.equal(sr.runes.subStyleId, 8300);
  assert.deepEqual(sr.runes.selectedPerkIds, [8008, 8009, 9103, 8017, 8321, 8313, 5005, 5008, 5011]);
  assert.deepEqual(sr.spells, [4, 21]);
  assert.ok(sr.items.starter.includes(1086));

  const aram = parseUggBuild(JSON.parse(fs.readFileSync(path.join(root, "fixtures/ugg/jinx-aram.json"), "utf8")), {
    mode: "aram",
    perkstyles,
    region: "12",
    rank: "10",
  });
  assert.ok(aram);
  assert.equal(aram.runes.selectedPerkIds.length, 9);
  assert.equal(aram.runes.selectedPerkIds[0], 8008);
  assert.deepEqual(aram.spells, [4, 6]);
});

test("detects custom Summoner's Rift and custom ARAM from isCustomGame and map", () => {
  const sr = detectGameMode({
    gameflow: JSON.parse(fs.readFileSync(path.join(root, "fixtures/lcu/custom-sr-gameflow.json"), "utf8")),
    champSelect: JSON.parse(fs.readFileSync(path.join(root, "fixtures/lcu/custom-sr-champ-select.json"), "utf8")),
  });
  assert.equal(sr.modeKey, "custom-sr");
  assert.equal(sr.buildMode, "sr");
  assert.equal(sr.isCustom, true);
  assert.equal(sr.mapId, 11);
  assert.equal(sr.queueId, 3100);
  assert.equal(sr.isMayhem, false);

  const srBlind = detectGameMode({
    gameflow: JSON.parse(fs.readFileSync(path.join(root, "fixtures/lcu/custom-sr-3110.json"), "utf8")),
  });
  assert.equal(srBlind.modeKey, "custom-sr");
  assert.equal(srBlind.queueId, 3110);

  const aram = detectGameMode({
    gameflow: JSON.parse(fs.readFileSync(path.join(root, "fixtures/lcu/custom-aram-gameflow.json"), "utf8")),
  });
  assert.equal(aram.modeKey, "custom-aram");
  assert.equal(aram.buildMode, "aram");
  assert.equal(aram.mapId, 12);
  assert.equal(aram.queueId, 3200);
  assert.equal(aram.isMayhem, false);

  const snapshot = champSelectSnapshot(
    JSON.parse(fs.readFileSync(path.join(root, "fixtures/lcu/custom-sr-champ-select.json"), "utf8")),
  );
  assert.equal(snapshot.championNumericId, 222);
  assert.equal(snapshot.assignedPosition, "bottom");
  assert.equal(snapshot.locked, false);
  assert.equal(snapshot.spell1Id, 4);

  const mayhem = detectGameMode({ live: { isMayhem: true, gameMode: "KIWI" } });
  assert.equal(mayhem.modeKey, "mayhem");
  assert.equal(mayhem.isMayhem, true);
});

test("safe rune writer updates a Mayhem Notes page and never deletes when full", async () => {
  const calls = [];
  const pages = [
    { id: 11, name: "My ADC page", isEditable: true },
    { id: 12, name: "Mayhem Notes: Jinx", isEditable: true },
    { id: 1, name: "Sorcery", isEditable: false },
  ];
  const request = async (method, apiPath, body) => {
    calls.push({ method, apiPath, body });
    if (method === "GET" && apiPath === "/lol-perks/v1/pages") return pages;
    if (method === "GET" && apiPath === "/lol-perks/v1/inventory") return { canAddCustomPage: false };
    if (method === "PUT" && apiPath === "/lol-perks/v1/pages/12") return { id: 12 };
    if (method === "PUT" && apiPath === "/lol-perks/v1/currentpage") return null;
    throw new Error(`unexpected ${method} ${apiPath}`);
  };
  const result = await applyRunes(request, {
    primaryStyleId: 8000,
    subStyleId: 8300,
    selectedPerkIds: [8008, 8009, 9103, 8017, 8313, 8321, 5005, 5008, 5011],
  }, { championName: "Jinx" });
  assert.equal(result.ok, true);
  assert.equal(calls.some((call) => call.method === "DELETE"), false);
  const current = calls.find((call) => call.apiPath === "/lol-perks/v1/currentpage");
  assert.equal(current.body, 12);
  assert.equal(typeof current.body, "number");

  const fullCalls = [];
  const full = await applyRunes(async (method, apiPath, body) => {
    fullCalls.push({ method, apiPath, body });
    if (apiPath === "/lol-perks/v1/pages") return [{ id: 11, name: "My ADC page", isEditable: true }];
    if (apiPath === "/lol-perks/v1/inventory") return { canAddCustomPage: false };
    throw new Error(`unexpected ${method} ${apiPath}`);
  }, {
    primaryStyleId: 8000,
    subStyleId: 8300,
    selectedPerkIds: [8008, 8009, 9103, 8017, 8313, 8321, 5005, 5008, 5011],
  });
  assert.equal(full.ok, false);
  assert.match(full.message, /rune pages are full/);
  assert.equal(fullCalls.some((call) => call.method === "DELETE" || call.method === "POST" || call.method === "PUT"), false);
});

test("item set merge keeps user sets and only swaps Mayhem Notes uids", () => {
  const userSets = [
    { uid: "user-jinx", title: "My Jinx" },
    { uid: "mayhem-notes-222-standard", title: "Mayhem Notes: Standard" },
    { uid: "preset-sr", title: "Sorcery" },
  ];
  const next = buildItemSet({
    champId: 222,
    buildSlug: "standard",
    title: "Mayhem Notes: Standard",
    map: "HA",
    items: { starter: [1038, 2003], final: [3032, 3085, 3031, 3006, 3036, 3033], situational: [3072] },
  });
  assert.equal(next.uid, "mayhem-notes-222-standard");
  assert.equal(next.title, "Mayhem Notes: Standard");
  assert.equal(next.blocks.find((block) => block.type === "Final Build").items.length, 6);
  const merged = mergeItemSets(userSets, next);
  assert.equal(merged.length, 3);
  assert.ok(merged.some((set) => set.uid === "user-jinx"));
  assert.ok(merged.some((set) => set.uid === "preset-sr"));
  assert.equal(merged.filter((set) => set.uid === "mayhem-notes-222-standard").length, 1);
  const cleaned = stripMayhemItemSets(merged);
  assert.deepEqual(cleaned.map((set) => set.uid), ["user-jinx", "preset-sr"]);
});

test("settings default all client writes off and persist chosen values", () => {
  const fresh = normalizeSettings(null);
  assert.equal(fresh.autoImportRunes, false);
  assert.equal(fresh.autoImportSpells, false);
  assert.equal(fresh.autoAddItemSets, false);
  assert.equal(fresh.showSkillLevelUp, true);
  assert.equal(DEFAULT_SETTINGS.autoImportRunes, false);
  const saved = normalizeSettings({
    autoImportRunes: true,
    autoImportSpells: false,
    autoAddItemSets: true,
    nudge: { x: 2, y: -4 },
  });
  assert.equal(saved.autoImportRunes, true);
  assert.equal(saved.autoImportSpells, false);
  assert.equal(saved.autoAddItemSets, true);
  assert.equal(saved.nudge.x, 2);

  const dir = fs.mkdtempSync(path.join(require("os").tmpdir(), "mayhem-settings-"));
  const file = path.join(dir, "settings.json");
  fs.writeFileSync(file, JSON.stringify(saved));
  const loaded = normalizeSettings(JSON.parse(fs.readFileSync(file, "utf8")));
  assert.equal(loaded.autoImportRunes, true);
  assert.equal(loaded.autoAddItemSets, true);
  assert.equal(normalizeSettings(JSON.parse(fs.readFileSync(file, "utf8"))).autoImportSpells, false);
});

test("live polls can refresh the champion build without resetting tabs", () => {
  const boot = bootDesktopPayload({
    tab: "live",
    patch: "26.24",
    roster: { inGame: true, timer: "07:42" },
    championBuild: { championName: "Jinx", ok: true },
    settings: { autoImportRunes: false, autoImportSpells: false, autoAddItemSets: false },
    clientConnected: true,
    funIndex: {
      patch: "26.24",
      champions: [{ name: "Singed" }],
      trapOnlyChampions: [],
      augments: [{ name: "Mystic Punch" }],
      byId: {},
      trapsByChampion: {},
    },
    selectedChampion: "Singed",
    selectedAugment: "Mystic Punch",
    buildMode: "champion",
  });
  let ui = applyDesktopPayload(createUiState(), boot);
  ui.tab = "settings";
  ui.buildMode = "augment";
  ui.selectedChampion = "Jinx";
  const live = liveDesktopPayload({
    patch: "26.24",
    roster: { inGame: true, timer: "07:45" },
    championBuild: { championName: "Jinx", ok: true, skillOrder: "Q > W > E" },
    settings: { autoImportRunes: false, autoImportSpells: false, autoAddItemSets: false },
    clientConnected: true,
  });
  assert.equal(live.tab, undefined);
  assert.equal(live.selectedChampion, undefined);
  ui = applyDesktopPayload(ui, live);
  assert.equal(ui.tab, "settings");
  assert.equal(ui.buildMode, "augment");
  assert.equal(ui.selectedChampion, "Jinx");
  assert.equal(ui.championBuild.skillOrder, "Q > W > E");
});

test("offered augments pick up a Fun Build callout only when the catalog lists one", () => {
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

  const singedBuilds = buildsForLiveChampion(index, "Singed", "Singed");
  assert.ok(singedBuilds.length >= 1);
  const hit = funBuildCallout(index, "Singed", "Singed", "Ethereal Weapon");
  assert.ok(hit);
  assert.equal(hit.badge, "Fun build");
  assert.ok(hit.titles.includes("On-Hit Poison Singed"));
  assert.match(hit.why, /Ethereal Weapon/);

  const miss = funBuildCallout(index, "Singed", "Singed", "Salvation");
  assert.equal(miss, null);

  const notes = buildOfferNotes({
    names: [
      { augmentId: catalog.list.find((entry) => entry.name === "Ethereal Weapon").augmentId },
      { augmentId: catalog.list.find((entry) => entry.name === "Salvation").augmentId },
    ],
    catalogById: catalog.byId,
    championName: "Singed",
    page: null,
    comparedPatch: "26.23",
  }).map((note) => {
    const callout = funBuildCallout(index, "Singed", "Singed", note.name);
    return callout ? { ...note, funBuild: callout } : note;
  });
  assert.equal(notes[0].funBuild.badge, "Fun build");
  assert.equal(notes[1].funBuild, undefined);
});
