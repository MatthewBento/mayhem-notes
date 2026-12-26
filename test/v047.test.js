"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const {
  compareVersions,
  isNewerVersion,
  detectInstallKind,
  interpretRelease,
  pickReleaseAsset,
  updateBannerCopy,
} = require("../src/shared/updates");
const { importPlan, combineImportResults, scopedBuildForImport } = require("../src/shared/runeImport");
const { synergyCallouts } = require("../src/shared/augmentSynergy");
const {
  upsertLocalMatch,
  loadLocalHistory,
  winningAugmentSummary,
  snapshotFromLive,
} = require("../src/shared/localHistory");
const { enemyCounterTips, loadChampionTraits, damageProfile } = require("../src/shared/enemyCounters");
const { interpretLiveData } = require("../src/shared/liveClient");
const { normalizeSettings } = require("../src/shared/settings");
const { createMatchRecorder, readHistory } = require("../src/main/matchRecorder");
const { readFunBuilds, indexFunBuilds, indexItems, championMeta } = require("../src/shared/funBuilds");
const { indexData } = require("../src/shared/catalog");

const root = path.join(__dirname, "..");

test("compares release versions and reads GitHub assets for Setup and Portable", () => {
  assert.equal(compareVersions("0.4.7", "0.4.6"), 1);
  assert.equal(isNewerVersion("v0.4.7", "0.4.6"), true);
  assert.equal(isNewerVersion("0.4.6", "0.4.6"), false);
  assert.equal(detectInstallKind({ PORTABLE_EXECUTABLE_DIR: "C:/Games" }, true), "portable");
  assert.equal(detectInstallKind({}, true), "setup");
  const release = {
    tag_name: "v0.4.7",
    html_url: "https://github.com/MatthewBento/mayhem-notes/releases/tag/v0.4.7",
    assets: [
      { name: "MayhemNotes-Setup-0.4.7.exe", browser_download_url: "https://example.test/setup.exe" },
      { name: "MayhemNotes-Portable-0.4.7.exe", browser_download_url: "https://example.test/portable.exe" },
    ],
  };
  const setup = interpretRelease(release, "0.4.6", "setup");
  assert.equal(setup.available, true);
  assert.equal(setup.downloadUrl, "https://example.test/setup.exe");
  assert.equal(pickReleaseAsset(release, "portable").name, "MayhemNotes-Portable-0.4.7.exe");
  assert.equal(updateBannerCopy({ available: true, latestVersion: "0.4.7", kind: "portable" }).action, "Download update");
  assert.equal(interpretRelease(release, "0.4.7", "setup").available, false);
});

test("rune and spell import stays scoped to the active mode and reports LCU refusals", () => {
  const srBuild = {
    ok: true,
    mode: "sr",
    championName: "Ahri",
    allowRunes: true,
    allowSpells: true,
    runes: { selectedPerkIds: [1, 2, 3, 4, 5, 6, 7, 8, 9] },
    spells: [{ id: 4 }, { id: 14 }],
  };
  assert.equal(scopedBuildForImport(srBuild, { modeKey: "mayhem" }), null);
  assert.equal(importPlan(srBuild, { modeKey: "sr" }, null).canImport, false);
  const plan = importPlan(srBuild, { modeKey: "sr" }, { locked: false });
  assert.equal(plan.canImport, true);
  const refused = combineImportResults(
    { ok: false, message: "Your rune pages are full. Free up a page in League first." },
    { ok: false, message: "Spells can only change before lock-in." },
    plan,
  );
  assert.equal(refused.ok, false);
  assert.match(refused.message, /rune pages are full/);
  assert.match(refused.message, /before lock-in/);
  const mayhem = importPlan({ ok: true, mode: "mayhem", allowRunes: false, allowSpells: false, runes: null, spells: [] }, { modeKey: "mayhem" }, { locked: false });
  assert.equal(mayhem.canImport, false);
});

test("synergy callouts only use published combos and Fun Builds", () => {
  const descriptions = JSON.parse(fs.readFileSync(path.join(root, "bundled/descriptions.json"), "utf8"));
  const augments = JSON.parse(fs.readFileSync(path.join(root, "bundled/arammayhem/augments.json"), "utf8"));
  const catalog = indexData(augments, descriptions);
  const funIndex = indexFunBuilds(readFunBuilds(), {
    catalogById: catalog.byId,
    catalogList: catalog.list,
    itemsByName: indexItems(JSON.parse(fs.readFileSync(path.join(root, "bundled/arammayhem/items.json"), "utf8"))),
    champions: championMeta({ rows: JSON.parse(fs.readFileSync(path.join(root, "bundled/arammayhem/champions.json"), "utf8")).rows }),
  });
  const combos = JSON.parse(fs.readFileSync(path.join(root, "bundled/arammayhem/combos.json"), "utf8")).rows;
  const result = synergyCallouts({
    taken: [{ augmentId: "ethereal_weapon", name: "Ethereal Weapon" }],
    combos,
    funIndex,
    catalogById: catalog.byId,
    championId: "Singed",
    championName: "Singed",
    offer: [{ augmentId: "tap_dancer", name: "Tap Dancer" }],
  });
  assert.ok(result.callouts.some((row) => row.name === "Tap Dancer"));
  assert.ok(result.callouts.every((row) => row.source === "arammayhem.com combo" || row.source === "Fun Build"));
  assert.equal(result.callouts.some((row) => /win rate|%/i.test(row.text)), false);
  const empty = synergyCallouts({ taken: [], championName: "Singed" });
  assert.equal(empty.callouts.length, 0);
  assert.match(empty.emptyText, /Add your picks/);
});

test("augment tips distinguish current choices from other pairings and missing matches", () => {
  const input = {
    championName: "Singed",
    taken: ["A"],
    combos: [{ championName: "Singed", augmentIds: ["A", "B", "C"] }],
    offer: ["C"],
  };
  const { callouts } = synergyCallouts(input);
  assert.match(callouts[0].text, /C is available now and pairs with A/);
  assert.match(callouts[1].text, /B pairs with A for Singed/);
  assert.match(synergyCallouts({ ...input, taken: ["D"] }).emptyText, /No pairings found/);
});

test("local match history stores finished games and winning augments", () => {
  const first = snapshotFromLive({
    live: { championName: "Singed", kills: 8, deaths: 3, assists: 14, items: [{ id: 3153, name: "Blade of The Ruined King" }], gameTime: 900 },
    build: { championId: "Singed", funBuildId: "singed-ethereal-weapon-812", buildName: "On-Hit Poison" },
    taken: [{ augmentId: "ethereal_weapon", name: "Ethereal Weapon" }],
    gameMode: "ARAM Mayhem",
    gameId: "11",
    win: true,
  });
  const history = upsertLocalMatch([], first);
  assert.equal(history.length, 1);
  assert.equal(history[0].kills, 8);
  const summary = winningAugmentSummary(history);
  assert.equal(summary.topAugments[0].name, "Ethereal Weapon");
  assert.equal(summary.topBuilds[0].name, "On-Hit Poison");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mayhem-history-"));
  const recorder = createMatchRecorder({ userDataDir: dir });
  recorder.remember({ live: { inGame: true, championName: "Ahri", kills: 2, deaths: 1, assists: 3, items: [], gameTime: 400 }, build: { championName: "Ahri" }, gameMode: "Summoner's Rift", gameId: "22" });
  return recorder.finish({ gameId: "22", win: false }).then((rows) => {
    assert.equal(rows[0].win, false);
    assert.equal(readHistory(dir)[0].championName, "Ahri");
    assert.equal(loadLocalHistory(rows).length, 1);
  });
});

test("enemy counter tips follow champion traits and stay quiet without a known enemy team", () => {
  const traits = loadChampionTraits();
  assert.equal(traits.byKey.soraka.dedicatedHeal, true);
  assert.equal(traits.byKey.jinx.ad, true);
  assert.equal(traits.byKey.lux.ap, true);
  assert.deepEqual(damageProfile(traits.byKey.missfortune), { ap: false, ad: true });
  assert.deepEqual(damageProfile(traits.byKey.teemo), { ap: true, ad: false });
  assert.deepEqual(damageProfile(traits.byKey.twistedfate), { ap: true, ad: true });
  const roster = {
    inGame: true,
    blue: [{ you: true, team: "blue", championId: "Singed", championName: "Singed" }],
    red: [
      { team: "red", championId: "Soraka", championName: "Soraka" },
      { team: "red", championId: "Lux", championName: "Lux" },
      { team: "red", championId: "Brand", championName: "Brand" },
      { team: "red", championId: "Syndra", championName: "Syndra" },
      { team: "red", championId: "Leona", championName: "Leona" },
    ],
  };
  const tips = enemyCounterTips(roster, { traits });
  assert.ok(tips.some((tip) => tip.id === "heal" && tip.enemies.includes("Soraka")));
  assert.ok(tips.some((tip) => tip.id === "ap"));
  assert.ok(tips.some((tip) => tip.id === "cc"));
  const mixed = enemyCounterTips({
    inGame: true,
    blue: [{ you: true, team: "blue", championId: "Singed", championName: "Singed" }],
    red: [
      { team: "red", championId: "Soraka", championName: "Soraka" },
      { team: "red", championId: "Lux", championName: "Lux" },
      { team: "red", championId: "MissFortune", championName: "Miss Fortune" },
      { team: "red", championId: "MasterYi", championName: "Master Yi" },
      { team: "red", championId: "Darius", championName: "Darius" },
    ],
  }, { traits });
  const magic = mixed.find((tip) => tip.id === "ap");
  const physical = mixed.find((tip) => tip.id === "ad");
  assert.equal(magic, undefined);
  assert.ok(physical && physical.enemies.includes("Miss Fortune"));
  assert.equal(physical.enemies.includes("Lux"), false);
  assert.equal(tips.some((tip) => /win rate|%/i.test(tip.detail)), false);
  assert.deepEqual(enemyCounterTips({ waiting: true }, { traits }), []);
  assert.deepEqual(enemyCounterTips({ inGame: true, champSelect: true, enemiesKnown: false, blue: roster.blue, red: roster.red }, { traits }), []);
});

test("live client data keeps KDA and any listed augments", () => {
  const live = interpretLiveData({
    activePlayer: { riotId: "BentoShot#NA1", summonerName: "BentoShot" },
    gameData: { gameMode: "KIWI", gameTime: 120 },
    allPlayers: [{
      riotId: "BentoShot#NA1",
      championName: "Singed",
      scores: { kills: 3, deaths: 1, assists: 4 },
      items: [],
      augments: ["Ethereal Weapon"],
    }],
  });
  assert.equal(live.kills, 3);
  assert.equal(live.assists, 4);
  assert.deepEqual(live.augments, ["Ethereal Weapon"]);
});

test("auto-import loadout stays off by default", () => {
  const fresh = normalizeSettings(null);
  assert.equal(fresh.autoImportLoadout, false);
  const on = normalizeSettings({ autoImportLoadout: true });
  assert.equal(on.autoImportRunes, true);
  assert.equal(on.autoImportSpells, true);
});

test("turning off either import clears the combined switch and preserves the other import", () => {
  const both = normalizeSettings({ autoImportLoadout: true });
  for (const key of ["autoImportRunes", "autoImportSpells"]) {
    const saved = normalizeSettings({ ...both, [key]: false });
    assert.deepEqual(normalizeSettings(saved), { ...both, [key]: false, autoImportLoadout: false });
    assert.equal(normalizeSettings({ ...saved, [key]: true }).autoImportLoadout, true);
  }
});
