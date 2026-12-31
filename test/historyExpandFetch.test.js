"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { savedHistoryDetail, runHistoryExpandFetch } = require("../src/shared/historyExpandFetch");

test("savedHistoryDetail shapes local scoreboards without a game id", () => {
  const detail = savedHistoryDetail({
    championName: "Lux",
    win: true,
    scoreboard: [
      { championName: "Lux", side: "ally", you: true, kills: 0, deaths: 1, assists: 9 },
      { championName: "Jinx", side: "enemy", kills: 4, deaths: 0, assists: 2 },
    ],
  });
  assert.equal(detail.ally.players.length, 1);
  assert.equal(detail.enemy.players[0].championName, "Jinx");
});

test("runHistoryExpandFetch ignores stale responses after close", async () => {
  let calls = 0;
  const attemptRef = { current: 0 };
  const outcomes = [];

  runHistoryExpandFetch({
    open: true,
    gameId: "42",
    match: { id: "row-1", championName: "Lux" },
    hasDetail: false,
    attemptRef,
    fetchDetail: () =>
      new Promise((resolve) => {
        calls += 1;
        setTimeout(() => resolve({ detail: { ally: { players: [] }, enemy: { players: [] }, maxDamage: 1 } }), 20);
      }),
    onLoading: () => outcomes.push("loading"),
    onSuccess: () => outcomes.push("success"),
    onError: () => outcomes.push("error"),
  });

  attemptRef.current += 1;
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(calls, 1);
  assert.deepEqual(outcomes, ["loading"]);
});

test("runHistoryExpandFetch can fetch again after invalidating the attempt", async () => {
  let calls = 0;
  const attemptRef = { current: 0 };

  const fetchDetail = () => {
    calls += 1;
    return Promise.resolve({
      detail: { ally: { players: [{ championName: "Lux" }] }, enemy: { players: [] }, maxDamage: 1 },
      source: "test",
    });
  };

  runHistoryExpandFetch({
    open: true,
    gameId: "99",
    match: { id: "row-2", championName: "Lux" },
    hasDetail: false,
    attemptRef,
    fetchDetail,
    onLoading: () => {},
    onSuccess: () => {},
    onError: () => {},
  });
  attemptRef.current += 1;

  await new Promise((resolve) => {
    runHistoryExpandFetch({
      open: true,
      gameId: "99",
      match: { id: "row-2", championName: "Lux" },
      hasDetail: false,
      attemptRef,
      fetchDetail,
      onLoading: () => {},
      onSuccess: () => resolve(),
      onError: () => resolve(),
    });
  });

  assert.equal(calls, 2);
});