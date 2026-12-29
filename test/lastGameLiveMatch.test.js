"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createLiveMatch } = require("../src/main/liveMatch");

const root = path.join(__dirname, "..");
const slimList = JSON.parse(fs.readFileSync(path.join(root, "fixtures/lcu/match-history-list-slim.json"), "utf8"));
const fullGame = JSON.parse(fs.readFileSync(path.join(root, "fixtures/lcu/match-history-game-77001.json"), "utf8"));

const baseTeammates = [
  { cellId: 0, championId: 161, puuid: "player-me", gameName: "Bamt", tagLine: "7777", summonerName: "Bamt" },
  { cellId: 1, championId: 12, puuid: "p-ally", gameName: "CowBell", tagLine: "NA1", summonerName: "CowBell" },
  { cellId: 2, championId: 32, puuid: "p-ally2", gameName: "TreeHug", tagLine: "NA1", summonerName: "TreeHug" },
  { cellId: 3, championId: 53, puuid: "p-a3", gameName: "Rocket", tagLine: "NA1", summonerName: "Rocket" },
  { cellId: 4, championId: 45, puuid: "p-a4", gameName: "Bard", tagLine: "NA1", summonerName: "Bard" },
];

const enemies = [
  { cellId: 5, championId: 222, puuid: "p-foe", gameName: "Repeat", tagLine: "NA1" },
  { cellId: 6, championId: 11, puuid: "p-e2", gameName: "YiMain", tagLine: "NA1" },
];

function rankedPayload() {
  return {
    queueMap: { RANKED_SOLO_5x5: { tier: "GOLD", division: "II", leaguePoints: 10, wins: 12, losses: 9 } },
  };
}

async function waitForLastGame(match, puuid, timeoutMs = 3000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const roster = match.currentRoster();
    const row = [...(roster.blue || []), ...(roster.red || [])].find((player) => player.puuid === puuid);
    if (row?.scout?.lastGame) return row;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return null;
}

function slimHistoryFor(puuid) {
  return puuid === "player-me" ? slimList : { games: { games: [] } };
}

function createHistoryMatch({
  readMatchHistory,
  readMatchHistoryGame,
  teammates = baseTeammates,
  localChampion = 161,
  now,
  lastGameRetryMs,
}) {
  let localChamp = localChampion;
  let team = teammates;
  const match = createLiveMatch({
    findClientAuth: async () => ({ port: 1, password: "x" }),
    now,
    lastGameRetryMs,
    readRegion: async () => ({ region: "NA" }),
    readGameflow: async () => ({
      phase: "ChampSelect",
      gameData: { queue: { id: 2400, gameMode: "KIWI", mapId: 12 } },
    }),
    readChampSelect: async () => ({
      localPlayerCellId: 0,
      queueId: 2400,
      myTeam: team.map((row, index) =>
        index === 0 ? { ...row, championId: localChamp, championPickIntent: localChamp } : row,
      ),
      theirTeam: enemies,
      actions: [],
    }),
    readRankedStats: async () => rankedPayload(),
    readMatchHistory,
    readMatchHistoryGame,
    fetchLivePayload: async () => null,
  });
  return {
    match,
    setLocalChampion(id) {
      localChamp = id;
    },
    setTeammates(rows) {
      team = rows;
    },
  };
}

test("liveMatch resolves last-game tags from slim history list plus game detail", async () => {
  let selfListCalls = 0;
  let detailCalls = 0;
  const { match } = createHistoryMatch({
    readMatchHistory: async (_auth, puuid) => {
      if (puuid === "player-me") selfListCalls += 1;
      return slimHistoryFor(puuid);
    },
    readMatchHistoryGame: async (_auth, gameId) => {
      detailCalls += 1;
      assert.equal(String(gameId), "77001");
      return fullGame;
    },
  });

  await match.poll();
  const ally = await waitForLastGame(match, "p-ally");
  const foe = await waitForLastGame(match, "p-foe");
  assert.ok(ally);
  assert.equal(ally.scout.lastGame.championName, "Alistar");
  assert.equal(ally.scout.lastGame.relation, "ally");
  assert.ok(foe);
  assert.equal(foe.scout.lastGame.championName, "Jinx");
  assert.equal(foe.scout.lastGame.relation, "enemy");
  assert.equal(detailCalls, 1);
  assert.ok(selfListCalls >= 1);
  const callsAfterFirst = selfListCalls;

  await match.poll();
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(detailCalls, 1);
  assert.equal(selfListCalls, callsAfterFirst);
});

test("champion swap in champ select does not refetch last game", async () => {
  let detailCalls = 0;
  const { match, setLocalChampion } = createHistoryMatch({
    readMatchHistory: async (_auth, puuid) => slimHistoryFor(puuid),
    readMatchHistoryGame: async () => {
      detailCalls += 1;
      return fullGame;
    },
  });

  await match.poll();
  await waitForLastGame(match, "p-ally");

  setLocalChampion(99);
  await match.poll();
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(detailCalls, 1);
});

test("new champ select lobby clears stale last-game tags", async () => {
  const { match, setTeammates } = createHistoryMatch({
    readMatchHistory: async (_auth, puuid) => slimHistoryFor(puuid),
    readMatchHistoryGame: async () => fullGame,
  });

  await match.poll();
  await waitForLastGame(match, "p-ally");

  setTeammates(baseTeammates.map((row) => ({ ...row, puuid: `${row.puuid}-new-lobby` })));
  await match.poll();
  await new Promise((resolve) => setTimeout(resolve, 300));
  const roster = match.currentRoster();
  assert.equal(roster.blue.find((row) => row.puuid === "p-ally"), undefined);
  const refreshed = roster.blue.find((row) => row.puuid === "p-ally-new-lobby");
  assert.equal(refreshed?.scout?.lastGame, undefined);
});

test("last-game retry waits for backoff before another fetch", async () => {
  let now = 1000;
  let detailCalls = 0;
  const { match } = createHistoryMatch({
    now: () => now,
    lastGameRetryMs: 800,
    readMatchHistory: async (_auth, puuid) => slimHistoryFor(puuid),
    readMatchHistoryGame: async () => {
      detailCalls += 1;
      throw new Error("detail unavailable");
    },
  });

  await match.poll();
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(detailCalls, 1);

  now = 1400;
  await match.poll();
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(detailCalls, 1);

  now = 2000;
  await match.poll();
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(detailCalls, 2);
});

test("slow last-game fetch still applies after a champ swap in select", async () => {
  let resolveDetail;
  const detailGate = new Promise((resolve) => {
    resolveDetail = resolve;
  });
  const { match, setLocalChampion } = createHistoryMatch({
    readMatchHistory: async (_auth, puuid) => slimHistoryFor(puuid),
    readMatchHistoryGame: async () => detailGate,
  });

  await match.poll();
  setLocalChampion(99);
  await match.poll();
  resolveDetail(fullGame);
  const ally = await waitForLastGame(match, "p-ally", 4000);
  assert.ok(ally);
  assert.equal(ally.scout.lastGame.championName, "Alistar");
});