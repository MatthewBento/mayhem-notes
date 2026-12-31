"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createHistoryGameService } = require("../src/main/historyGameService");
const { putCachedGame, readStore } = require("../src/main/historyGameCache");
const { shapeMatchHistoryGame } = require("../src/shared/historyGameDetail");
const { bundledChampByNumeric } = require("../src/shared/championPortrait");

const rich = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "fixtures/lcu/match-history-game-rich.json"), "utf8"),
);

function numericOnlyGame() {
  const game = structuredClone(rich);
  for (const participant of game.participants) delete participant.championName;
  for (const identity of game.participantIdentities) delete identity.player.puuid;
  return game;
}

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mayhem-history-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const savedMatch = {
  gameId: "991001",
  championName: "Singed",
  kills: 8,
  deaths: 3,
  assists: 14,
  win: true,
  scoreboard: [
    { championName: "Singed", side: "ally", you: true, kills: 8, deaths: 3, assists: 14 },
    { championName: "Nautilus", side: "enemy", kills: 1, deaths: 1, assists: 1 },
  ],
};

test("numeric-only champions resolve names and the local team without a PUUID", async (t) => {
  const userDataDir = tempDir(t);
  const service = createHistoryGameService({
    userDataDir,
    readAuth: async () => ({}),
    readGame: async () => numericOnlyGame(),
    readLocalPuuid: async () => "",
    readChampByNumeric: () => bundledChampByNumeric,
  });
  const result = await service.fetchGameDetail({
    gameId: "991001",
    match: { ...savedMatch, championName: "Ahri", kills: 7, deaths: 6, assists: 4 },
  });
  assert.equal(result.source, "lcu");
  assert.equal(result.detail.ally.players.length, 5);
  assert.equal(result.detail.enemy.players.length, 5);
  const players = [...result.detail.ally.players, ...result.detail.enemy.players];
  assert.ok(players.every((player) => player.championName));
  assert.deepEqual(
    players.filter((player) => player.you).map((player) => [player.championName, player.side]),
    [["Ahri", "ally"]],
  );
  assert.equal(result.detail.ally.players[0].championPortraitId, "Ahri");

  const cached = await service.fetchGameDetail({ gameId: "991001", match: savedMatch });
  assert.equal(cached.source, "cache");
  assert.equal(cached.detail.ally.players.find((player) => player.you).championName, "Singed");
});

test("ambiguous local identity falls back to the saved board", async (t) => {
  const userDataDir = tempDir(t);
  const game = numericOnlyGame();
  const jinx = game.participants.filter((participant) => participant.championId === 222);
  jinx[1].stats = { ...jinx[1].stats, kills: jinx[0].stats.kills, deaths: jinx[0].stats.deaths, assists: jinx[0].stats.assists };
  const match = {
    ...savedMatch,
    championName: "Jinx",
    kills: jinx[0].stats.kills,
    deaths: jinx[0].stats.deaths,
    assists: jinx[0].stats.assists,
  };
  assert.equal(
    shapeMatchHistoryGame(game, { localHint: match, champByNumeric: bundledChampByNumeric }),
    null,
  );
  const service = createHistoryGameService({
    userDataDir,
    readAuth: async () => ({}),
    readGame: async () => game,
  });
  for (const local of [match, { ...savedMatch, championName: "Lux" }]) {
    const result = await service.fetchGameDetail({ gameId: "991001", match: local });
    assert.equal(result.source, "fallback");
    assert.equal(result.detail.partial, true);
    assert.equal(result.detail.ally.players[0].championName, "Singed");
    assert.equal(result.detail.ally.players[0].you, true);
    assert.equal(result.detail.enemy.players[0].championName, "Nautilus");
  }
});

test("only valid game responses are cached and an invalid response is retried", async (t) => {
  const userDataDir = tempDir(t);
  let reads = 0;
  const service = createHistoryGameService({
    userDataDir,
    readAuth: async () => ({}),
    readGame: async () => {
      reads += 1;
      return reads === 1 ? { ...rich, participants: [] } : rich;
    },
  });
  const input = { gameId: "991001", match: savedMatch };
  const first = await service.fetchGameDetail(input);
  assert.equal(first.source, "fallback");
  assert.deepEqual(readStore(userDataDir), {});

  const second = await service.fetchGameDetail(input);
  assert.equal(second.source, "lcu");
  assert.equal(second.detail.ally.players.length, 5);
  const third = await service.fetchGameDetail(input);
  assert.equal(third.source, "cache");
  assert.equal(reads, 2);
});

test("invalid cached games are discarded and refetched", async (t) => {
  const userDataDir = tempDir(t);
  let reads = 0;
  let online = false;
  const service = createHistoryGameService({
    userDataDir,
    readAuth: async () => (online ? {} : null),
    readGame: async () => {
      reads += 1;
      return rich;
    },
  });
  const input = { gameId: "991001", match: savedMatch };
  putCachedGame(userDataDir, "12345", rich);
  putCachedGame(userDataDir, "991001", { gameId: 991001, participants: [] });

  const offline = await service.fetchGameDetail(input);
  assert.equal(offline.source, "fallback");
  assert.deepEqual(Object.keys(readStore(userDataDir)), ["12345"]);

  putCachedGame(userDataDir, "991001", { gameId: 991001, participants: [] });
  online = true;
  const refreshed = await service.fetchGameDetail(input);
  assert.equal(refreshed.source, "lcu");
  assert.equal(reads, 1);
  assert.equal(readStore(userDataDir)["991001"].payload.participants.length, 10);
});
