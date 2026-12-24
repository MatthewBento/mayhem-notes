"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { createLiveMatch } = require("../src/main/liveMatch");
const {
  localChampionNumericId,
  mergeChampSelectSession,
  patchLocalChampion,
} = require("../src/shared/champSelectSync");
const { activeChampionNumericId } = require("../src/shared/gameMode");

const root = path.join(__dirname, "..");

async function waitForBuild(match, championId, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const build = match.currentBuild();
    if (build && build.championId === championId) return build;
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  return match.currentBuild();
}

function velkozPage() {
  const html = fs.readFileSync(path.join(root, "fixtures/arammayhem/velkoz-page.html"), "utf8");
  const { parseBuildPage } = require("../src/shared/buildPage");
  const parsed = parseBuildPage(html);
  return {
    championId: "Velkoz",
    patch: "26.24",
    skills: parsed.skills,
    build: parsed.build,
    ways: [],
  };
}

function teemoPage() {
  return {
    championId: "Teemo",
    patch: "26.24",
    skills: { order: "E > Q > W", path: ["E", "Q", "W", "E", "E", "R", "E", "Q", "E", "Q", "R", "Q", "Q", "W", "W"] },
    ways: [],
  };
}

function selectSession(championId, { pickIntent } = {}) {
  const intent = pickIntent == null ? championId : pickIntent;
  return {
    localPlayerCellId: 0,
    queueId: 2400,
    benchEnabled: true,
    benchChampions: [{ championId: 17 }, { championId: 161 }, { championId: 222 }],
    actions: [],
    myTeam: [
      {
        cellId: 0,
        championId,
        championPickIntent: intent,
        puuid: "me",
        gameName: "Bamt",
        tagLine: "7777",
      },
    ],
    theirTeam: [],
  };
}

test("bench swap pick intent ahead of championId is treated as the active champion", () => {
  const session = selectSession(161, { pickIntent: 17 });
  assert.equal(activeChampionNumericId(session), 17);
  assert.equal(localChampionNumericId(session), 17);
});

test("mergeChampSelectSession patches cached sessions when reads time out", () => {
  const merged = mergeChampSelectSession({
    incoming: null,
    cached: selectSession(161),
    confirmedChampionId: 17,
    acceptIncoming: false,
  });
  assert.equal(localChampionNumericId(merged), 17);
});

test("champ select timeouts keep the confirmed bench swap and retry instead of reverting", async () => {
  let championId = 161;
  let pickIntent = 161;
  let timedOutReads = 0;
  const match = createLiveMatch({
    catalog: {
      champions: [
        { championId: "Velkoz", name: { en: "Vel'Koz" }, slug: "velkoz", numericId: 161 },
        { championId: "Teemo", name: { en: "Teemo" }, slug: "teemo", numericId: 17 },
      ],
    },
    fetchLivePayload: async () => null,
    findClientAuth: async () => ({ port: 1, password: "x" }),
    readRegion: async () => ({ region: "NA" }),
    readGameflow: async () => ({ phase: "ChampSelect", gameData: { queue: { id: 2400, gameMode: "KIWI" } } }),
    readChampSelect: async () => {
      if (timedOutReads > 0) {
        timedOutReads -= 1;
        await new Promise((resolve) => setTimeout(resolve, 2500));
        return selectSession(championId, { pickIntent });
      }
      return selectSession(championId, { pickIntent });
    },
    readRankedStats: async () => ({ queueMap: {} }),
    readMatchHistory: async () => ({ games: { games: [] } }),
    readSummonerByRiotId: async () => null,
    getChampionPage: () => (pickIntent === 17 || championId === 17 ? teemoPage() : velkozPage()),
    loadChampSelectStats: async () => ({ bySlug: {}, byNumeric: {}, byName: {}, rows: [] }),
  });

  await match.poll();
  assert.equal((await waitForBuild(match, "Velkoz")).championId, "Velkoz");

  championId = 161;
  pickIntent = 17;
  const swapped = await match.poll();
  assert.equal(swapped.roster.blue[0].championName, "Teemo");
  assert.equal((await waitForBuild(match, "Teemo")).championId, "Teemo");

  championId = 161;
  pickIntent = 161;
  timedOutReads = 2;
  const afterTimeout = await match.poll();
  assert.equal((await waitForBuild(match, "Teemo")).championId, "Teemo");
  assert.equal(afterTimeout.champSelect.championNumericId, 17);
});

test("background build refresh ignores stale champion snapshots after a bench swap", async () => {
  let championId = 161;
  let page = velkozPage();
  const match = createLiveMatch({
    catalog: {
      champions: [
        { championId: "Velkoz", name: { en: "Vel'Koz" }, slug: "velkoz", numericId: 161 },
        { championId: "Teemo", name: { en: "Teemo" }, slug: "teemo", numericId: 17 },
      ],
    },
    fetchLivePayload: async () => null,
    findClientAuth: async () => ({ port: 1, password: "x" }),
    readRegion: async () => ({ region: "NA" }),
    readGameflow: async () => ({ phase: "ChampSelect", gameData: { queue: { id: 2400, gameMode: "KIWI" } } }),
    readChampSelect: async () => selectSession(championId),
    readRankedStats: async () => ({ queueMap: {} }),
    readMatchHistory: async () => ({ games: { games: [] } }),
    readSummonerByRiotId: async () => null,
    getChampionPage: () => page,
    loadChampSelectStats: async () => ({ bySlug: {}, byNumeric: {}, byName: {}, rows: [] }),
  });

  await match.poll();
  championId = 17;
  page = teemoPage();
  await match.poll();
  assert.equal(match.currentBuild().championId, "Teemo");

  page = velkozPage();
  championId = 17;
  await match.poll();
  assert.equal(match.currentBuild().championId, "Teemo");
  assert.notEqual(match.currentBuild().skillOrder, "Q > E > W");
});

test("loading-screen transition rechecks the confirmed champion for builds and sync", async () => {
  let championId = 161;
  let phase = "ChampSelect";
  const teammates = [
    { cellId: 0, championId: 161, puuid: "me", gameName: "Bamt", tagLine: "7777", summonerName: "Bamt" },
    { cellId: 1, championId: 4, puuid: "p-ally", gameName: "Fizz", tagLine: "NA1", summonerName: "Fizz" },
  ];
  const match = createLiveMatch({
    catalog: {
      champions: [
        { championId: "Velkoz", name: { en: "Vel'Koz" }, slug: "velkoz", numericId: 161 },
        { championId: "Teemo", name: { en: "Teemo" }, slug: "teemo", numericId: 17 },
      ],
    },
    fetchLivePayload: async () => null,
    findClientAuth: async () => ({ port: 1, password: "x" }),
    readRegion: async () => ({ region: "NA" }),
    readGameflow: async () => {
      if (phase === "ChampSelect") {
        return { phase: "ChampSelect", gameData: { queue: { id: 2400, gameMode: "KIWI" } } };
      }
      return {
        phase,
        gameData: {
          gameId: 99,
          queue: { id: 2400, gameMode: "KIWI" },
          teamOne: teammates.map((row) => ({ ...row, championId: row.puuid === "me" ? championId : row.championId })),
          teamTwo: [],
        },
      };
    },
    readChampSelect: async () => selectSession(championId),
    readRankedStats: async () => ({ queueMap: {} }),
    readMatchHistory: async () => ({ games: { games: [] } }),
    readSummonerByRiotId: async () => null,
    getChampionPage: () => (championId === 17 ? teemoPage() : velkozPage()),
    loadChampSelectStats: async () => ({ bySlug: {}, byNumeric: {}, byName: {}, rows: [] }),
  });

  await match.poll();
  championId = 17;
  await match.poll();
  assert.equal(match.currentBuild().championId, "Teemo");

  phase = "GameStart";
  const loading = await match.poll();
  assert.equal((await waitForBuild(match, "Teemo")).championId, "Teemo");
  assert.equal(loading.live.championName, "Teemo");
});

test("patchLocalChampion rewrites only the local cell", () => {
  const session = selectSession(161);
  const patched = patchLocalChampion(session, 17);
  assert.equal(patched.myTeam[0].championId, 17);
  assert.equal(patched.myTeam[0].championPickIntent, 17);
});