"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createHistoryGameService } = require("../src/main/historyGameService");
const { putCachedGame, readStore } = require("../src/main/historyGameCache");
const { isValidHistoryGame } = require("../src/shared/historyGameDetail");
const { normalizeLocalMatch } = require("../src/shared/localHistory");
const { savedHistoryDetail } = require("../src/shared/historyExpandFetch");

const rich = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "fixtures/lcu/match-history-game-rich.json"), "utf8"),
);

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mayhem-history-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const saved = normalizeLocalMatch({
  gameId: "991001",
  championName: "Singed",
  kills: 8,
  deaths: 3,
  assists: 14,
  damage: 15000,
  items: [{ id: 3153, name: "Rod of Ages" }],
  win: true,
  scoreboard: [
    { championName: "Singed", side: "ally", you: true, kills: 8, deaths: 3, assists: 14 },
    { championName: "Nautilus", side: "enemy", kills: 1, deaths: 1, assists: 1 },
  ],
});

function variant(change) {
  const game = structuredClone(rich);
  change(game);
  return game;
}

const incomplete = {
  "missing team": variant((g) => { delete g.participants[9].teamId; }),
  "null team": variant((g) => { g.participants[9].teamId = null; }),
  "invalid team": variant((g) => { g.participants[9].teamId = "unknown"; }),
  "missing champion": variant((g) => {
    delete g.participants[9].championId;
    delete g.participants[9].championName;
  }),
  "missing stats": variant((g) => { delete g.participants[9].stats; }),
  "missing participant": variant((g) => { g.participants.pop(); }),
  "wrapped missing team": { game: variant((g) => { delete g.participants[0].teamId; }) },
};

for (const [name, game] of Object.entries(incomplete)) {
  test("incomplete League response (" + name + ") is not cached and reopening retries", async (t) => {
    const userDataDir = tempDir(t);
    let reads = 0;
    const service = createHistoryGameService({
      userDataDir,
      readAuth: async () => ({}),
      readGame: async () => (++reads === 1 ? game : rich),
    });
    const input = { gameId: "991001", match: saved };
    assert.equal(isValidHistoryGame(game), false);
    const first = await service.fetchGameDetail(input);
    assert.equal(first.source, "fallback");
    assert.deepEqual(readStore(userDataDir), {});

    const second = await service.fetchGameDetail(input);
    assert.equal(second.source, "lcu");
    assert.equal(second.detail.enemy.players.length, 5);
    assert.deepEqual(readStore(userDataDir)["991001"].payload, rich);
    assert.equal((await service.fetchGameDetail(input)).source, "cache");
    assert.equal(reads, 2);
  });

  test("cached incomplete game (" + name + ") is evicted and refetched", async (t) => {
    const userDataDir = tempDir(t);
    let reads = 0;
    let online = false;
    const service = createHistoryGameService({
      userDataDir,
      readAuth: async () => (online ? {} : null),
      readGame: async () => { reads += 1; return rich; },
    });
    const input = { gameId: "991001", match: saved };
    putCachedGame(userDataDir, "12345", rich);
    putCachedGame(userDataDir, "991001", game);

    const offline = await service.fetchGameDetail(input);
    assert.equal(offline.source, "fallback");
    assert.deepEqual(Object.keys(readStore(userDataDir)), ["12345"]);

    putCachedGame(userDataDir, "991001", game);
    online = true;
    const refreshed = await service.fetchGameDetail(input);
    assert.equal(refreshed.source, "lcu");
    assert.equal(reads, 1);
    assert.deepEqual(readStore(userDataDir)["991001"].payload, rich);
  });
}

test("game that cannot produce a scoreboard is retried instead of remaining cached", async (t) => {
  const userDataDir = tempDir(t);
  let reads = 0;
  let me = "";
  const service = createHistoryGameService({
    userDataDir,
    readAuth: async () => ({}),
    readGame: async () => { reads += 1; return rich; },
    readLocalPuuid: async () => me,
  });
  const input = { gameId: "991001", match: { ...saved, championName: "Lux" } };
  assert.equal((await service.fetchGameDetail(input)).source, "fallback");
  assert.deepEqual(readStore(userDataDir), {});

  putCachedGame(userDataDir, "991001", rich);
  assert.equal((await service.fetchGameDetail(input)).source, "fallback");
  assert.deepEqual(readStore(userDataDir), {});
  assert.equal(reads, 2);

  putCachedGame(userDataDir, "991001", rich);
  me = rich.participantIdentities[0].player.puuid;
  const recovered = await service.fetchGameDetail(input);
  assert.equal(recovered.source, "cache");
  assert.equal(recovered.detail.ally.players.find((player) => player.you).championName, "Singed");
});

test("saved scoreboard fallback restores the local player's saved damage and items", async (t) => {
  const userDataDir = tempDir(t);
  const service = createHistoryGameService({ userDataDir, readAuth: async () => null });
  const result = await service.fetchGameDetail({ gameId: "991001", match: saved });
  assert.equal(result.source, "fallback");
  for (const detail of [result.detail, savedHistoryDetail(saved)]) {
    const you = detail.ally.players.find((player) => player.you);
    assert.equal(you.damage, 15000);
    assert.equal(you.damagePct, 100);
    assert.deepEqual(you.items, [{ id: 3153, name: "Rod of Ages" }]);
    assert.equal(detail.enemy.players[0].damage, null);
    assert.deepEqual(detail.enemy.players[0].items, []);
  }
  assert.equal(saved.scoreboard[0].damage, undefined);
  assert.equal(saved.scoreboard[0].items, undefined);
});

test("saved scoreboard fallback keeps existing row values, including zero damage", () => {
  const rowItems = [{ id: 3031, name: "Infinity Edge" }];
  const detail = savedHistoryDetail({
    ...saved,
    scoreboard: [
      { ...saved.scoreboard[0], damage: 0, items: rowItems },
      saved.scoreboard[1],
    ],
  });
  assert.equal(detail.ally.players[0].damage, 0);
  assert.deepEqual(detail.ally.players[0].items, rowItems);
});
