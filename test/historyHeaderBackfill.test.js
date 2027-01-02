"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { needsDetailBackfill, mergeDetailIntoMatch } = require("../src/shared/localHistory");
const { createMatchRecorder, readHistory, readEndOfGameWin } = require("../src/main/matchRecorder");

test("needsDetailBackfill flags 0/0/0 finished games with gameId and skips complete games", () => {
  assert.equal(
    needsDetailBackfill({ gameId: "12345", kills: 0, deaths: 0, assists: 0, damage: 0, items: [], win: true }),
    true,
  );
  assert.equal(
    needsDetailBackfill({ gameId: "12345", kills: 8, deaths: 8, assists: 24, damage: 34210, items: [{ id: 3020 }], win: true }),
    false,
  );
  assert.equal(
    needsDetailBackfill({ gameId: "", kills: 0, deaths: 0, assists: 0, damage: 0, items: [], win: true }),
    false,
  );
});

test("mergeDetailIntoMatch replaces 0/0/0 header stats with real LCU detail and ignores partial fallback", () => {
  const staleMatch = {
    id: "game-555001",
    gameId: "555001",
    championName: "Shaco",
    kills: 0,
    deaths: 0,
    assists: 0,
    damage: 0,
    items: [],
    win: null,
    duration: 900,
  };
  const realDetail = {
    gameId: "555001",
    duration: 1120,
    ally: {
      win: true,
      players: [
        {
          championName: "Shaco",
          you: true,
          kills: 8,
          deaths: 8,
          assists: 24,
          damage: 41200,
          items: [{ id: 2503, name: "" }, { id: 3020, name: "" }],
        },
      ],
    },
    enemy: { win: false, players: [] },
  };

  const merged = mergeDetailIntoMatch(staleMatch, realDetail, { 2503: "Blackfire Torch", 3020: "Sorcerer's Shoes" });
  assert.equal(merged.changed, true);
  assert.equal(merged.match.kills, 8);
  assert.equal(merged.match.deaths, 8);
  assert.equal(merged.match.assists, 24);
  assert.equal(merged.match.damage, 41200);
  assert.equal(merged.match.win, true);
  assert.equal(merged.match.duration, 1120);
  assert.deepEqual(merged.match.items, [
    { id: 2503, name: "Blackfire Torch" },
    { id: 3020, name: "Sorcerer's Shoes" },
  ]);

  // Partial detail must never overwrite
  const partialRes = mergeDetailIntoMatch(staleMatch, { ...realDetail, partial: true });
  assert.equal(partialRes.changed, false);
  assert.equal(partialRes.match.kills, 0);
});

test("matchRecorder.updateFromDetail persists backfilled score to local-matches.json", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mayhem-hist-backfill-"));
  try {
    const recorder = createMatchRecorder({ userDataDir: dir });
    recorder.seed([
      {
        id: "game-777001",
        gameId: "777001",
        championName: "Shaco",
        kills: 0,
        deaths: 0,
        assists: 0,
        damage: 0,
        items: [],
        win: true,
        duration: 1000,
      },
    ]);
    const res = recorder.updateFromDetail(
      "777001",
      {
        gameId: "777001",
        duration: 1045,
        ally: {
          win: true,
          players: [{ championName: "Shaco", you: true, kills: 8, deaths: 8, assists: 24, damage: 38900, items: [{ id: 3020, name: "" }] }],
        },
        enemy: { win: false, players: [] },
      },
      { 3020: "Sorcerer's Shoes" },
    );
    assert.equal(res.changed, true);
    assert.equal(res.match.kills, 8);
    assert.equal(res.match.deaths, 8);
    assert.equal(res.match.assists, 24);

    // Reload from disk and confirm persistence
    const disk = readHistory(dir);
    assert.equal(disk.length, 1);
    assert.equal(disk[0].kills, 8);
    assert.equal(disk[0].deaths, 8);
    assert.equal(disk[0].assists, 24);
    assert.equal(disk[0].damage, 38900);
    assert.equal(disk[0].items[0].name, "Sorcerer's Shoes");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("readEndOfGameWin with details extracts KDA, items, damage, and duration for finish()", async () => {
  const block = {
    gameLength: 1180,
    localPlayer: {
      stats: {
        WIN: 1,
        CHAMPIONS_KILLED: 8,
        NUM_DEATHS: 8,
        ASSISTS: 24,
        TOTAL_DAMAGE_DEALT_TO_CHAMPIONS: 39500,
        ITEM0: 2503,
        ITEM1: 3020,
      },
    },
  };
  const end = await readEndOfGameWin(async () => block, true);
  assert.equal(end.win, true);
  assert.equal(end.kills, 8);
  assert.equal(end.deaths, 8);
  assert.equal(end.assists, 24);
  assert.equal(end.damage, 39500);
  assert.equal(end.duration, 1180);
  assert.equal(end.items.length, 2);

  const recorder = createMatchRecorder();
  recorder.remember({
    gameId: "888001",
    live: { inGame: true, championName: "Shaco", kills: 0, deaths: 0, assists: 0, items: [], gameTime: 900 },
  });
  const saved = await recorder.finish({ gameId: "888001", readEndOfGame: async () => end });
  assert.equal(saved[0].kills, 8);
  assert.equal(saved[0].deaths, 8);
  assert.equal(saved[0].assists, 24);
  assert.equal(saved[0].damage, 39500);
  assert.equal(saved[0].duration, 1180);
  assert.equal(saved[0].items.length, 2);
});

test("matchRecorder.finish rejects stale end-of-game stats when EOG gameId does not match", async () => {
  const staleBlock = {
    gameId: 111,
    gameLength: 999,
    localPlayer: {
      stats: {
        WIN: 0,
        CHAMPIONS_KILLED: 1,
        NUM_DEATHS: 9,
        ASSISTS: 3,
        TOTAL_DAMAGE_DEALT_TO_CHAMPIONS: 9000,
        ITEM0: 3047,
      },
    },
  };
  const end = await readEndOfGameWin(async () => staleBlock, true);
  assert.equal(end.gameId, "111");

  const recorder = createMatchRecorder();
  recorder.remember({
    gameId: "222",
    live: {
      inGame: true,
      championName: "Jinx",
      kills: 8,
      deaths: 2,
      assists: 5,
      items: [{ id: 3031, name: "Infinity Edge" }],
      gameTime: 1200,
    },
  });
  const saved = await recorder.finish({ gameId: "222", readEndOfGame: async () => end });
  assert.equal(saved[0].kills, 8);
  assert.equal(saved[0].deaths, 2);
  assert.equal(saved[0].assists, 5);
  assert.equal(saved[0].duration, 1200);
  assert.equal(saved[0].items[0].id, 3031);
  assert.equal(saved[0].win, null);
});
