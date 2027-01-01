"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createLiveMatch } = require("../src/main/liveMatch");

const allies = Array.from({ length: 5 }, (_, i) => ({
  cellId: i, puuid: "a" + i, summonerId: 100 + i, gameName: "Ally" + i, tagLine: "NA1", championId: 0,
}));
const enemies = Array.from({ length: 5 }, (_, i) => ({
  cellId: i + 5, puuid: "e" + i, summonerId: 200 + i, gameName: "Enemy" + i, tagLine: "NA1",
}));
const queue = { id: 2400, gameMode: "KIWI", mapId: 12 };
const count = (r) => r ? (r.blue || []).length + (r.red || []).length : 0;
const settle = () => new Promise((resolve) => setTimeout(resolve, 15));

function livePayload(players = [...allies, ...enemies]) {
  return {
    gameData: { gameMode: "KIWI", gameTime: 1 },
    activePlayer: { riotId: "Ally0#NA1", level: 1, abilities: {} },
    allPlayers: players.map((p) => ({
      riotId: p.gameName + "#" + p.tagLine,
      summonerName: p.gameName + "#" + p.tagLine,
      championName: "Jinx",
      team: p.puuid.startsWith("a") ? "ORDER" : "CHAOS",
      items: [],
      scores: {},
    })),
  };
}

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "players-flicker-"));
  const state = {
    phase: "Lobby",
    gameId: 77,
    full: true,
    failFlow: false,
    nullFlow: false,
    live: null,
    select: null,
    onFlow: null,
  };
  state.select = { localPlayerCellId: 0, queueId: 2400, gameId: 77, actions: [], myTeam: allies, theirTeam: [] };
  const updates = [];
  const flow = () => ({
    phase: state.phase,
    gameData: {
      gameId: state.gameId,
      queue,
      localPuuid: "a0",
      teamOne: state.full ? allies : [],
      teamTwo: state.full ? enemies : [],
    },
  });
  const match = createLiveMatch({
    userDataDir: dir,
    catalog: { champions: [] },
    readLobby: true,
    findClientAuth: async () => ({ port: 1, password: "x" }),
    readRegion: async () => ({ region: "NA" }),
    readGameflow: async () => {
      if (state.failFlow) throw new Error("timeout");
      const result = state.nullFlow ? null : flow();
      if (state.onFlow) {
        const hook = state.onFlow;
        state.onFlow = null;
        hook();
      }
      return result;
    },
    readChampSelect: async () => state.select,
    fetchLivePayload: async () => {
      if (!state.live) throw new Error("unavailable");
      return state.live;
    },
    readRankedStats: async () => null,
    readMatchHistory: async () => ({ games: { games: [] } }),
    lcuRequest: async (_auth, _method, apiPath) => {
      if (apiPath === "/lol-lobby/v2/lobby") {
        return { localMember: allies[0], members: allies.map((p, i) => ({ ...p, isLocalMember: i === 0 })) };
      }
      return null;
    },
    onLobbyUpdate: (snapshot) => updates.push(snapshot),
    createShopSync: () => Object.assign(() => {}, { reset() {} }),
  });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { state, match, updates, flow };
}

async function replay(t, initialFlowFull) {
  const x = setup(t);
  const { state, match, updates } = x;
  state.phase = "ChampSelect";
  let snapshot = await match.poll({ wsConnected: true });
  assert.equal(snapshot.phase, "ChampSelect");
  assert.equal(count(snapshot.roster), 5);
  assert.equal(snapshot.roster.champSelect, true);
  await settle();

  state.phase = "GameStart";
  state.full = initialFlowFull;
  if (!initialFlowFull) state.live = livePayload();
  match.noteLcuEvent({ uri: "/lol-gameflow/v1/session", eventType: "Update", data: x.flow() });
  const first = await match.poll({ wsConnected: true, forceGameflow: true });

  const changedSelect = () => ({
    ...state.select,
    myTeam: allies.slice(0, 4),
    theirTeam: [],
  });
  const events = [
    () => {},
    () => { state.live = livePayload(); },
    () => {},
    () => { state.select = changedSelect(); },
    () => {},
    () => { state.phase = "InProgress"; },
    () => { state.live = null; },
    () => { state.full = false; },
    () => { state.failFlow = true; },
    () => { state.failFlow = false; state.nullFlow = true; },
    () => { state.nullFlow = false; state.live = livePayload(allies); },
    () => { state.live = livePayload(); },
    () => { state.phase = "Reconnect"; },
    () => { state.select = null; state.live = null; },
  ];
  const snapshots = [first];
  const start = updates.length;
  for (let i = 0; i < events.length; i++) {
    events[i]();
    match.noteLcuEvent({
      uri: "/lol-champ-select/v1/session",
      eventType: "Update",
      data: state.select,
    });
    const options = i % 3 === 0
      ? { wsConnected: true }
      : i % 3 === 1
        ? { wsConnected: true, forceGameflow: true, forceChampSelect: true }
        : { wsConnected: true, forceGameflow: true };
    snapshots.push(await match.poll(options));
    await settle();
    snapshots.push(match.currentSnapshot());
  }
  snapshots.push(...updates.slice(start));
  for (const [i, s] of snapshots.entries()) {
    assert.ok(["GameStart", "InProgress", "Reconnect"].includes(s.phase), "unexpected phase " + s.phase + " at " + i);
    assert.equal(count(s.roster), 10, "roster reverted at update " + i);
    assert.ok(!s.roster.champSelect && !s.roster.lobby, "returned to pregame at update " + i);
    assert.equal(s.roster.red.length, 5);
    assert.equal(s.champSelect, null);
  }
  return x;
}

test("interleaved stale champ-select updates never revert the 10-player loading roster", async (t) => {
  const { state, match } = await replay(t, true);

  state.failFlow = false;
  state.nullFlow = false;
  state.full = true;
  state.live = null;
  state.gameId = 78;
  state.select = {
    localPlayerCellId: 0,
    queueId: 2400,
    gameId: 78,
    actions: [],
    myTeam: allies,
    theirTeam: [],
  };
  state.phase = "ChampSelect";
  const nextSelect = await match.poll({ wsConnected: true, forceGameflow: true, forceChampSelect: true });
  assert.equal(nextSelect.phase, "ChampSelect");
  assert.equal(count(nextSelect.roster), 5);
  assert.equal(nextSelect.roster.champSelect, true);
  await settle();
  assert.equal(count(match.currentRoster()), 5);

  state.phase = "EndOfGame";
  const ended = await match.poll({ forceGameflow: true });
  assert.equal(ended.phase, "EndOfGame");
  assert.equal(ended.roster.waiting, true);
});

test("full roster detected by Live Client Data stays stable through partial and missing updates", async (t) => {
  await replay(t, false);
});

test("game loading event wins over an in-flight poll that read the old champ select", async (t) => {
  const { state, match, flow } = setup(t);
  state.phase = "ChampSelect";
  assert.equal(count((await match.poll()).roster), 5);
  await settle();

  state.onFlow = () => {
    state.phase = "GameStart";
    match.noteLcuEvent({ uri: "/lol-gameflow/v1/session", eventType: "Update", data: flow() });
  };
  const snapshot = await match.poll({ wsConnected: true, forceGameflow: true, forceChampSelect: true });
  assert.equal(snapshot.phase, "GameStart");
  assert.equal(count(snapshot.roster), 10);
  assert.ok(!snapshot.roster.champSelect);
  await settle();
  assert.equal(count(match.currentRoster()), 10);
});

test("waiting for the full loading roster uses the full roster once either game source provides it", async (t) => {
  const { state, match } = setup(t);
  state.phase = "ChampSelect";
  await match.poll();
  state.phase = "GameStart";
  state.full = false;
  await match.poll({ forceGameflow: true });

  state.full = true;
  assert.equal(count((await match.poll({ forceGameflow: true })).roster), 10);
  state.live = livePayload(allies);
  assert.equal(count((await match.poll({ forceGameflow: true })).roster), 10);
  await settle();

  state.phase = "Lobby";
  state.live = null;
  const lobby = await match.poll({ forceGameflow: true });
  assert.equal(lobby.phase, "Lobby");
  assert.equal(match.isGameActive(), false);
});

test("lobby and champ select keep five players before and after a game", async (t) => {
  const { state, match } = setup(t);
  for (const cycle of [1, 2]) {
    state.phase = "Lobby";
    state.live = null;
    const lobby = await match.poll({ forceGameflow: true });
    assert.equal(lobby.phase, "Lobby", "cycle " + cycle);
    assert.equal(lobby.roster.lobby, true);
    assert.equal(count(lobby.roster), 5);
    await settle();
    assert.equal(count(match.currentRoster()), 5);

    state.phase = "ChampSelect";
    const select = await match.poll({ forceGameflow: true });
    assert.equal(select.roster.champSelect, true);
    assert.equal(count(select.roster), 5);

    state.phase = "GameStart";
    assert.equal(count((await match.poll({ forceGameflow: true })).roster), 10);
  }
});
