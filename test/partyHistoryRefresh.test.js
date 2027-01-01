"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createLiveMatch } = require("../src/main/liveMatch");
const { createLobbyHistory } = require("../src/main/lobbyHistory");

const party = [0, 1].map((i) => ({
  cellId: i, puuid: "a" + i, summonerId: 100 + i, gameName: "Ally" + i, tagLine: "NA1", championId: 53,
}));
const newcomer = { cellId: 2, puuid: "new", summonerId: 102, gameName: "New", tagLine: "NA1", championId: 0 };
const queue = { id: 2400, gameMode: "KIWI", mapId: 12 };

function game(n, overrides = {}) {
  const champions = ["Ryze", "Jinx", "Lux", "Ahri"];
  const win = n !== 2;
  return {
    gameId: 100 + n,
    gameCreation: 1700000000000 + n * 100000,
    gameDuration: 1200,
    queueId: 2400,
    gameMode: "KIWI",
    participantIdentities: party.map((p, i) => ({ participantId: i + 1, player: { puuid: p.puuid } })),
    participants: party.map((p, i) => ({
      participantId: i + 1,
      teamId: 100,
      championId: 10 + n,
      championName: champions[n],
      stats: { win, kills: 1, deaths: 1, assists: 1 },
    })),
    ...overrides,
  };
}

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "party-history-"));
  const state = {
    phase: "Lobby",
    n: 0,
    clock: 100000,
    history: { a0: [game(0)], a1: [game(0)], new: [] },
    members: party.slice(),
    calls: {},
    details: new Map([["100", game(0)]]),
    slim: false,
  };
  const match = createLiveMatch({
    userDataDir: dir,
    catalog: { champions: [] },
    readLobby: true,
    now: () => state.clock,
    findClientAuth: async () => ({ port: 1, password: "x" }),
    readRegion: async () => ({ region: "NA" }),
    readGameflow: async () => {
      return { phase: state.phase, gameData: { gameId: 100 + state.n, queue, localPuuid: "a0", teamOne: party, teamTwo: [] } };
    },
    readChampSelect: async () => state.phase === "ChampSelect"
      ? { localPlayerCellId: 0, queueId: 2400, gameId: 101 + state.n, actions: [], myTeam: party, theirTeam: [] }
      : null,
    fetchLivePayload: async () => null,
    readRankedStats: async () => null,
    readMatchHistory: async (_auth, puuid) => {
      state.calls[puuid] = (state.calls[puuid] || 0) + 1;
      let games = (state.history[puuid] || []).slice().reverse();
      if (state.slim && puuid === "a0") {
        games = games.map((g) => ({
          ...g,
          participantIdentities: g.participantIdentities.slice(0, 1),
          participants: g.participants.slice(0, 1),
        }));
      }
      const payload = { games: { games } };
      return payload;
    },
    readMatchHistoryGame: async (_auth, id) => state.details.get(String(id)) || null,
    lcuRequest: async (_auth, _method, apiPath) => apiPath === "/lol-lobby/v2/lobby"
      ? { localMember: party[0], members: state.members.map((p) => ({ ...p, isLocalMember: p.puuid === "a0" })) }
      : null,
    createShopSync: () => Object.assign(() => {}, { reset() {} }),
  });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  async function until(check, description = "condition") {
    const start = Date.now();
    while (Date.now() - start < 4000) {
      if (check()) return;
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
    assert.fail("Timed out waiting for " + description + ": " + JSON.stringify(friend()));
  }
  function friend() {
    const roster = match.currentRoster();
    return [...((roster && roster.blue) || []), ...((roster && roster.red) || [])].find((p) => p.puuid === "a1") || {};
  }
  async function settle() {
    for (let i = 0; i < 4; i += 1) await new Promise((resolve) => setTimeout(resolve, 20));
  }
  async function poll(phase = state.phase) {
    state.phase = phase;
    await match.poll({ forceGameflow: true });
    await settle();
  }
  function publish(n, puuid, overrides) {
    const g = game(n, overrides);
    state.history[puuid] = [...state.history[puuid], g];
    state.details.set(String(g.gameId), g);
  }
  async function initial() {
    await poll("Lobby");
    await until(() => friend().scout?.lastGame && friend().scout?.shared?.length, "initial history");
    await poll();
  }
  return { state, match, poll, until, settle, friend, publish, initial };
}

test("consecutive games with the same party refresh delayed last game, met/won counts, and recent form", async (t) => {
  const x = setup(t);
  await x.initial();
  assert.equal(x.friend().scout.lastGame.label, "Last: Ryze · ally");

  for (let n = 1; n <= 3; n += 1) {
    x.state.n = n;
    await x.poll("GameStart");
    await x.poll("InProgress");
    await x.poll("WaitingForStats");
    await x.poll("EndOfGame");
    await x.poll("Lobby");

    const previousGames = n;
    await x.until(() => x.friend().scout?.form?.games === previousGames, "history before League publishes");
    assert.equal(x.friend().scout.lastGame.label, "Last: " + ["Ryze", "Jinx", "Lux", "Ahri"][n - 1] + " · ally");

    // Players can receive the finished game at different times.
    x.publish(n, "a0");
    x.state.clock += 5000;
    await x.poll();
    await x.until(() => x.friend().scout?.lastGame?.label === "Last: " + ["Ryze", "Jinx", "Lux", "Ahri"][n] + " · ally", "updated last game");

    x.publish(n, "a1");
    x.state.clock += 10000;
    await x.poll();
    const wins = n >= 2 ? n : n + 1;
    await x.until(
      () => x.friend().scout?.form?.games === n + 1 &&
        x.friend().scout?.shared?.[0] === "Met " + (n + 1) + "× · you won " + wins,
      "updated player stats",
    );
    const expected = [];
    for (let i = n; i >= 0; i -= 1) expected.push(i === 2 ? "L" : "W");
    assert.deepEqual(x.friend().scout.form.results, expected);

    const calls = { ...x.state.calls };
    x.state.clock += 30000;
    await x.poll();
    assert.deepEqual(x.state.calls, calls, "completed history should be cached");
  }
});

test("a finished game already in history is shown on the first lobby load", async (t) => {
  const x = setup(t);
  await x.initial();
  x.state.n = 1;
  await x.poll("InProgress");
  x.publish(1, "a0");
  x.publish(1, "a1");
  await x.poll("Lobby");
  await x.until(() => x.friend().scout?.lastGame?.label === "Last: Jinx · ally", "new last game");
  await x.until(() => x.friend().scout?.shared?.[0] === "Met 2× · you won 2", "new shared stats");
  assert.equal(x.friend().scout.form.games, 2);
});

test("delayed slim history retries in the next champion select and stops for a remake", async (t) => {
  const x = setup(t);
  x.state.slim = true;
  await x.initial();

  x.state.n = 1;
  await x.poll("InProgress");
  await x.poll("EndOfGame");
  await x.poll("Lobby");
  x.publish(1, "a0");
  x.publish(1, "a1");
  x.state.clock += 5000;
  await x.poll("ChampSelect");
  await x.until(() => x.friend().scout?.lastGame?.label === "Last: Jinx · ally", "last game in champ select");
  await x.until(() => x.friend().scout?.form?.games === 2, "form in champ select");
  await x.poll("Lobby");

  x.state.n = 2;
  x.state.members = [...party, newcomer];
  await x.poll("InProgress");
  await x.poll("Lobby");
  x.publish(2, "a0", { gameDuration: 90, endOfGameResult: "Abort_TooFewPlayers" });
  x.publish(2, "a1", { gameDuration: 90, endOfGameResult: "Abort_TooFewPlayers" });
  x.state.clock += 5000;
  await x.poll("Lobby");
  await x.until(() => x.match.lobbyHistory.snapshot().a1?.matches?.some((m) => m.gameId === 102), "remake recorded");
  await x.poll();

  const calls = { ...x.state.calls };
  x.state.clock += 10000;
  await x.poll();
  assert.deepEqual(x.state.calls, calls);
  assert.equal(x.friend().scout.lastGame.label, "Last: Jinx · ally");
  assert.equal(x.friend().scout.form.games, 2);
});

test("post-game history retries preserve visible data on errors and eventually stop", async () => {
  let clock = 1000;
  let mode = "old";
  let calls = 0;
  const loader = createLobbyHistory({
    now: () => clock,
    readMatchHistory: async () => {
      calls += 1;
      if (mode === "fail") throw new Error("unavailable");
      return [game(0)];
    },
  });
  const players = [{ puuid: "a1" }];
  await loader.refresh({}, players);
  loader.finishGame("101", ["a1"]);
  await loader.refresh({}, players);
  mode = "fail";
  clock += 5000;
  await loader.refresh({}, players);
  assert.equal(calls, 3);
  assert.equal(loader.snapshot().a1.matches.length, 1);

  mode = "old";
  clock += 15 * 60 * 1000;
  await loader.refresh({}, players);
  const after = calls;
  clock += 30000;
  await loader.refresh({}, players);
  assert.equal(calls, after);
});

test("a history request started during a game cannot overwrite post-game history", async () => {
  let release;
  let calls = 0;
  const loader = createLobbyHistory({
    readMatchHistory: async () => {
      calls += 1;
      if (calls === 1) {
        await new Promise((resolve) => { release = resolve; });
        return [game(0)];
      }
      return [game(1), game(0)];
    },
  });
  const players = [{ puuid: "a1" }];
  const old = loader.refresh({}, players);
  await new Promise((resolve) => setImmediate(resolve));
  loader.finishGame("101", ["a1"]);
  await loader.refresh({}, players);
  release();
  await old;
  assert.deepEqual(loader.snapshot().a1.matches.map((m) => m.gameId), [101, 100]);
  assert.equal(loader.isFetching("a1"), false);
});
