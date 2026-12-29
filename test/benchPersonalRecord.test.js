"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { parseNormalizedHistory } = require("../src/shared/matchHistory");
const {
  benchPersonalRecord,
  championDescriptorFromBenchOption,
  scoutMatchWindow,
} = require("../src/shared/benchPersonalRecord");
const { attachLobbyScout } = require("../src/shared/lobbyScout");

const velkozOption = {
  numericId: 161,
  championId: "Velkoz",
  championName: "Vel'Koz",
};

const teemoOption = {
  numericId: 17,
  championId: "Teemo",
  championName: "Teemo",
};

test("bench personal record shows loading, unavailable, empty, and W/L states", () => {
  assert.deepEqual(benchPersonalRecord(null, velkozOption, "KIWI"), {
    state: "loading",
    label: "Loading",
  });
  assert.deepEqual(
    benchPersonalRecord({ pending: true, status: "pending", matches: [] }, velkozOption, "KIWI"),
    { state: "loading", label: "Loading" },
  );
  assert.deepEqual(
    benchPersonalRecord({ status: "unavailable", matches: [] }, velkozOption, "KIWI"),
    { state: "unavailable", label: "History unavailable" },
  );

  const emptyLoaded = benchPersonalRecord(
    { status: "ok", matches: parseNormalizedHistory([{ win: true, championName: "Lux", championId: "Lux" }]) },
    velkozOption,
    "KIWI",
  );
  assert.equal(emptyLoaded.state, "empty");
  assert.equal(emptyLoaded.label, "No recent games");

  const rows = parseNormalizedHistory([
    { win: true, championName: "Vel'Koz", championId: "Velkoz", queueId: 2400, gameMode: "KIWI" },
    { win: true, championName: "Vel'Koz", championId: "Velkoz", queueId: 2400, gameMode: "KIWI" },
    { win: false, championName: "Vel'Koz", championId: "Velkoz", queueId: 2400, gameMode: "KIWI" },
    { win: true, championName: "Lux", championId: "Lux", queueId: 2400, gameMode: "KIWI" },
  ]);
  const record = benchPersonalRecord({ status: "ok", matches: rows }, velkozOption, "KIWI");
  assert.equal(record.state, "record");
  assert.equal(record.label, "You 2W-1L");
  assert.equal(record.wins, 2);
  assert.equal(record.losses, 1);
});

test("scout match window prefers Mayhem games when enough are in recent history", () => {
  const rows = parseNormalizedHistory([
    { win: true, championName: "Ahri", championId: "Ahri", queueId: 2400, gameMode: "KIWI" },
    { win: false, championName: "Ahri", championId: "Ahri", queueId: 2400, gameMode: "KIWI" },
    { win: true, championName: "Ahri", championId: "Ahri", queueId: 2400, gameMode: "KIWI" },
    { win: false, championName: "Ahri", championId: "Ahri", queueId: 2400, gameMode: "KIWI" },
    { win: true, championName: "Ahri", championId: "Ahri", queueId: 2400, gameMode: "KIWI" },
    { win: false, championName: "Ahri", championId: "Ahri", queueId: 2400, gameMode: "KIWI" },
    { win: true, championName: "Syndra", championId: "Syndra", queueId: 420, gameMode: "CLASSIC" },
  ]);
  const window = scoutMatchWindow(rows, "KIWI");
  assert.equal(window.length, 6);
  assert.ok(window.every((row) => row.gameMode === "KIWI" || row.queueId === 2400));
});

test("attachLobbyScout exposes bench history for the local player only", () => {
  const matches = parseNormalizedHistory([
    { win: true, championName: "Teemo", championId: "Teemo" },
    { win: false, championName: "Teemo", championId: "Teemo" },
  ]);
  const roster = attachLobbyScout(
    {
      blue: [
        { you: true, puuid: "you", championName: "Teemo", championId: "Teemo", riotId: "You#NA" },
        { puuid: "ally", championName: "Lux", championId: "Lux", riotId: "Ally#NA" },
      ],
      red: [],
      gameModeRaw: "KIWI",
    },
    {
      you: { status: "ok", matches },
      ally: { status: "ok", matches },
    },
    { gameMode: "KIWI" },
  );
  const you = roster.blue[0];
  const ally = roster.blue[1];
  assert.ok(you.benchHistory);
  assert.equal(you.benchHistory.status, "ok");
  assert.equal(you.benchHistory.matches.length, 2);
  assert.equal(ally.benchHistory, undefined);
  assert.equal(
    benchPersonalRecord(you.benchHistory, championDescriptorFromBenchOption(teemoOption), "KIWI").label,
    "You 1W-1L",
  );
});