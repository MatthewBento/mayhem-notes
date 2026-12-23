"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const {
  parseMayhemTierList,
  parseOpggAramTiers,
  indexChampStats,
  champSelectOptions,
  statsModeFor,
} = require("../src/shared/champSelectStats");
const { createLiveMatch } = require("../src/main/liveMatch");

const root = path.join(__dirname, "..");
const champByNumeric = {
  161: { championId: "Velkoz", name: "Vel'Koz", slug: "velkoz", numericId: 161 },
  17: { championId: "Teemo", name: "Teemo", slug: "teemo", numericId: 17 },
  157: { championId: "Yasuo", name: "Yasuo", slug: "yasuo", numericId: 157 },
  222: { championId: "Jinx", name: "Jinx", slug: "jinx", numericId: 222 },
  22: { championId: "Ashe", name: "Ashe", slug: "ashe", numericId: 22 },
  99: { championId: "Lux", name: "Lux", slug: "lux", numericId: 99 },
};

test("Mayhem champ-select stats parse real arammayhem.com win rates and tiers", () => {
  const rows = parseMayhemTierList(fs.readFileSync(path.join(root, "fixtures/arammayhem/tier-list.html"), "utf8"));
  const velkoz = rows.find((row) => row.slug === "velkoz");
  const teemo = rows.find((row) => row.slug === "teemo");
  assert.equal(velkoz.winRate, "50.45%");
  assert.equal(velkoz.tier, "C");
  assert.equal(teemo.winRate, "53.78%");
  assert.equal(teemo.tier, "S+");
  assert.equal(statsModeFor({ buildMode: "mayhem" }), "mayhem");
  assert.equal(statsModeFor({ buildMode: "aram" }), "aram");
  assert.equal(statsModeFor({ buildMode: "sr" }), "");
});

test("ARAM champ-select stats parse OP.GG win rates without using Mayhem numbers", () => {
  const rows = parseOpggAramTiers(fs.readFileSync(path.join(root, "fixtures/opgg/aram-tiers.html"), "utf8"));
  const velkoz = rows.find((row) => row.slug === "velkoz");
  assert.equal(velkoz.numericId, 161);
  assert.equal(velkoz.winRate, "53.40%");
  assert.equal(velkoz.tier, "1");
  assert.notEqual(velkoz.winRate, "50.45%");
});

test("bench options mark the current pick, highlight the best win rate, and show a dash when missing", () => {
  const mayhem = indexChampStats(parseMayhemTierList(fs.readFileSync(path.join(root, "fixtures/arammayhem/tier-list.html"), "utf8")));
  const options = champSelectOptions({
    championNumericId: 161,
    benchChampionIds: [17, 222, 64],
    statsIndex: mayhem,
    resolveChampion: (id) => champByNumeric[id] || { numericId: id, championId: "", name: "" },
  });
  assert.equal(options[0].current, true);
  assert.equal(options[0].championId, "Velkoz");
  assert.equal(options[0].winRate, "50.45%");
  const teemo = options.find((row) => row.championId === "Teemo");
  assert.equal(teemo.current, false);
  assert.equal(teemo.winRate, "53.78%");
  assert.equal(teemo.best, true);
  const missing = options.find((row) => row.numericId === 64);
  assert.equal(missing.winRateLabel, "—");
  assert.equal(missing.tierLabel, "—");
  assert.equal(missing.best, false);
});

test("champ select bench win rates refresh when players reroll or swap", async () => {
  let bench = [17, 222];
  let championId = 161;
  const mayhemRows = parseMayhemTierList(fs.readFileSync(path.join(root, "fixtures/arammayhem/tier-list.html"), "utf8"));
  const match = createLiveMatch({
    catalog: { champions: Object.values(champByNumeric).map((row) => ({ ...row, name: { en: row.name } })) },
    fetchLivePayload: async () => null,
    findClientAuth: async () => ({ port: 1, password: "x" }),
    readRegion: async () => ({ region: "NA" }),
    readGameflow: async () => ({ phase: "ChampSelect", gameData: { queue: { id: 2400, gameMode: "KIWI", mapId: 12 } } }),
    readChampSelect: async () => ({
      localPlayerCellId: 0,
      queueId: 2400,
      benchEnabled: true,
      benchChampions: bench.map((id) => ({ championId: id })),
      myTeam: [{ cellId: 0, championId, puuid: "me", gameName: "Bamt", tagLine: "7777" }],
      theirTeam: [],
    }),
    readRankedStats: async () => ({ queueMap: {} }),
    readMatchHistory: async () => ({ games: { games: [] } }),
    readSummonerByRiotId: async () => null,
    getChampionPage: () => null,
    loadChampSelectStats: async (mode) => {
      assert.equal(mode, "mayhem");
      return indexChampStats(mayhemRows);
    },
  });

  await match.poll();
  await new Promise((resolve) => setTimeout(resolve, 40));
  let options = match.currentSnapshot().benchOptions;
  assert.deepEqual(
    options.map((row) => row.numericId),
    [161, 17, 222],
  );
  assert.equal(options[0].current, true);
  assert.equal(options.find((row) => row.numericId === 17).winRate, "53.78%");

  bench = [99, 22];
  championId = 17;
  await match.poll();
  await new Promise((resolve) => setTimeout(resolve, 40));
  options = match.currentSnapshot().benchOptions;
  assert.deepEqual(
    options.map((row) => row.numericId),
    [17, 99, 22],
  );
  assert.equal(options[0].championId, "Teemo");
  assert.equal(options.find((row) => row.numericId === 99).winRate, "49.04%");
  assert.equal(options.some((row) => row.numericId === 222), false);
});

test("normal ARAM champ select asks for ARAM stats, not Mayhem stats", async () => {
  const seen = [];
  const match = createLiveMatch({
    catalog: { champions: [] },
    fetchLivePayload: async () => null,
    findClientAuth: async () => ({ port: 1, password: "x" }),
    readRegion: async () => ({ region: "NA" }),
    readGameflow: async () => ({ phase: "ChampSelect", gameData: { queue: { id: 450, gameMode: "ARAM", mapId: 12 } } }),
    readChampSelect: async () => ({
      localPlayerCellId: 0,
      queueId: 450,
      benchEnabled: true,
      benchChampions: [{ championId: 17 }],
      myTeam: [{ cellId: 0, championId: 161, puuid: "me", gameName: "Bamt", tagLine: "7777" }],
      theirTeam: [],
    }),
    readRankedStats: async () => ({ queueMap: {} }),
    readMatchHistory: async () => ({ games: { games: [] } }),
    readSummonerByRiotId: async () => null,
    loadChampSelectStats: async (mode) => {
      seen.push(mode);
      return indexChampStats(parseOpggAramTiers(fs.readFileSync(path.join(root, "fixtures/opgg/aram-tiers.html"), "utf8")));
    },
  });
  await match.poll();
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.deepEqual(seen, ["aram"]);
  const velkoz = match.currentSnapshot().benchOptions.find((row) => row.numericId === 161);
  assert.equal(velkoz.winRate, "53.40%");
  assert.notEqual(velkoz.winRate, "50.45%");
});
