"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { createLiveMatch } = require("../src/main/liveMatch");
const { readGameflow } = require("../src/main/lcu");
const { trustLiveClientForPhase } = require("../src/shared/liveClient");
const {
  champSelectLobbyKey,
  mergeChampSelectSession,
  reconcileGameflowSession,
} = require("../src/shared/champSelectSync");

const root = path.join(__dirname, "..");
const historyPayload = JSON.parse(fs.readFileSync(path.join(root, "fixtures/lcu/match-history.json"), "utf8"));

const staleLivePayload = {
  activePlayer: { riotId: "Bamt#7777", riotIdGameName: "Bamt", riotIdTagLine: "7777" },
  gameData: { gameMode: "KIWI", gameTime: 842, gameVersion: "16.24.1", mapName: "Map12" },
  allPlayers: [
    { championName: "Corki", riotId: "One#NA1", team: "ORDER" },
    { championName: "Yone", riotId: "Two#NA1", team: "ORDER" },
    { championName: "Aphelios", riotId: "Three#NA1", team: "ORDER" },
    { championName: "Shaco", riotId: "Four#NA1", team: "ORDER" },
    { championName: "Miss Fortune", riotId: "Five#NA1", team: "ORDER" },
    { championName: "Smolder", riotId: "Six#NA1", team: "CHAOS" },
    { championName: "Leona", riotId: "Seven#NA1", team: "CHAOS" },
    { championName: "Viktor", riotId: "Eight#NA1", team: "CHAOS" },
    { championName: "Seraphine", riotId: "Nine#NA1", team: "CHAOS" },
  ],
};

const newChampSelect = {
  localPlayerCellId: 0,
  queueId: 2400,
  myTeam: [
    { cellId: 0, championId: 238, puuid: "me", gameName: "Bamt", tagLine: "7777", summonerName: "Bamt" },
    { cellId: 1, championId: 68, puuid: "ally-rumble", gameName: "Ten", tagLine: "NA1" },
    { cellId: 2, championId: 81, puuid: "ally-ez", gameName: "Krug", tagLine: "NA1" },
    { cellId: 3, championId: 5, puuid: "ally-xin", gameName: "Yau", tagLine: "NA1" },
    { cellId: 4, championId: 154, puuid: "ally-zac", gameName: "Armand", tagLine: "NA1" },
  ],
  theirTeam: [],
};

test("trustLiveClientForPhase ignores stale live client during champ select", () => {
  const live = { inGame: true, gameTime: 900, isMayhem: true };
  assert.equal(trustLiveClientForPhase({ phase: "ChampSelect" }, live), false);
  assert.equal(trustLiveClientForPhase({ phase: "Lobby" }, live), false);
  assert.equal(trustLiveClientForPhase({ phase: "InProgress" }, live), true);
  assert.equal(trustLiveClientForPhase({ phase: "GameStart" }, { ...live, gameTime: 5 }), true);
  assert.equal(trustLiveClientForPhase({ phase: "GameStart" }, { ...live, gameTime: 120 }), false);
});

test("champ select lobby key changes when teammates change after a dodge", () => {
  const before = champSelectLobbyKey({
    myTeam: [
      { cellId: 0, puuid: "me", championId: 45 },
      { cellId: 1, puuid: "ally-old", championId: 4 },
    ],
  });
  const after = champSelectLobbyKey(newChampSelect);
  assert.notEqual(before, after);
});

test("mergeChampSelectSession prefers a fresh lobby over cached teammates", () => {
  const cached = {
    localPlayerCellId: 0,
    myTeam: [
      { cellId: 0, championId: 45, puuid: "me" },
      { cellId: 1, championId: 4, puuid: "ally-old" },
    ],
    theirTeam: [{ cellId: 5, championId: 11, puuid: "e1", gameName: "Yi", tagLine: "NA1" }],
  };
  const merged = mergeChampSelectSession({
    incoming: newChampSelect,
    cached,
    confirmedChampionId: 238,
    acceptIncoming: true,
  });
  assert.deepEqual(merged.myTeam.map((p) => p.championId), newChampSelect.myTeam.map((p) => p.championId));
  assert.equal(merged.theirTeam.length, 0);
});

test("stale live client during champ select does not override the current lobby", async () => {
  let gameflowPhase = "ChampSelect";
  const match = createLiveMatch({
    fetchLivePayload: async () => staleLivePayload,
    findClientAuth: async () => ({ port: 1, password: "x" }),
    readRegion: async () => ({ region: "NA" }),
    readGameflow: async () => ({
      phase: gameflowPhase,
      gameData: { queue: { id: 2400, gameMode: "KIWI", mapId: 12 } },
    }),
    readChampSelect: async () => newChampSelect,
    readRankedStats: async () => ({ queueMap: {} }),
    readMatchHistory: async () => historyPayload,
    readSummonerByRiotId: async () => null,
  });

  const snapshot = await match.poll();
  assert.equal(snapshot.phase, "ChampSelect");
  assert.equal(snapshot.live.inGame, false);
  assert.equal(snapshot.roster.champSelect, true);
  const champs = snapshot.roster.blue.map((p) => p.championName);
  assert.ok(champs.includes("Zed"));
  assert.ok(!champs.includes("Corki"));
  assert.equal(snapshot.roster.blue.find((p) => p.you)?.championName, "Zed");
  assert.ok(snapshot.roster.scout && !snapshot.roster.scout.status.includes("Waiting for team assignments"));
});

test("stale picks cannot reopen champ select while loading or after the game", async () => {
  let phase = "ChampSelect";
  const match = createLiveMatch({
    findClientAuth: async () => ({}),
    readRegion: async () => ({ region: "NA" }),
    readGameflow: async () => ({ phase, gameData: { queue: { id: 2400 } } }),
    readChampSelect: async () => newChampSelect,
    fetchLivePayload: async () => null,
    readRankedStats: async () => ({ queueMap: {} }),
    readMatchHistory: async () => historyPayload,
    readSummonerByRiotId: async () => null,
  });
  assert.equal((await match.poll()).roster.champSelect, true);
  for (phase of ["GameStart", "InProgress", "Reconnect", "PreEndOfGame", "EndOfGame"]) {
    const snapshot = await match.poll();
    assert.equal(snapshot.phase, phase);
    assert.ok(!snapshot.roster.champSelect);
    assert.equal(snapshot.champSelect, null);
    assert.deepEqual(snapshot.benchOptions, []);
    if (phase.endsWith("EndOfGame")) assert.ok(snapshot.roster.waiting);
    else assert.ok(snapshot.roster.loading);
  }
});

test("gameflow checks the phase when League already removed the session", async () => {
  const paths = [];
  const flow = await readGameflow({}, async (_, path) => {
    paths.push(path);
    if (path.endsWith("/session")) throw new Error("LCU HTTP 404");
    return "None";
  });
  assert.deepEqual(paths, ["/lol-gameflow/v1/session", "/lol-gameflow/v1/gameflow-phase"]);
  assert.deepEqual(flow, { phase: "None" });
  assert.equal(await readGameflow({}, async () => null), null);
});

for (const idlePhase of ["None", "Lobby", "Matchmaking", "ReadyCheck", "WaitingForStats"]) {
  test(`returning directly to ${idlePhase} clears both update blockers despite stale picks`, async () => {
    let phase = "ChampSelect";
    let picks = newChampSelect;
    const match = createLiveMatch({
      findClientAuth: async () => ({}),
      readRegion: async () => ({ region: "NA" }),
      readGameflow: async () => ({ phase, gameData: { queue: { id: 2400 }, teamOne: newChampSelect.myTeam } }),
      readChampSelect: async () => picks,
      fetchLivePayload: async () => staleLivePayload,
      readRankedStats: async () => ({}),
      readMatchHistory: async () => null,
      readSummonerByRiotId: async () => null,
    });
    assert.ok((await match.poll()).champSelect);
    picks = null;
    assert.ok((await match.poll()).champSelect);
    phase = "InProgress";
    assert.equal((await match.poll()).live.inGame, true);

    phase = idlePhase;
    for (picks of [null, newChampSelect, null]) {
      const state = await match.poll();
      assert.equal(state.phase, idlePhase);
      assert.equal(state.live.inGame, false);
      assert.equal(state.champSelect, null);
      assert.equal(state.roster.waiting, true);
      assert.deepEqual(state.benchOptions, []);
      assert.equal(state.championBuild, null);
    }
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(match.currentRoster().waiting, true);
    assert.equal(await match.rebuildChampionBuild(), null);
    phase = "ChampSelect";
    picks = newChampSelect;
    assert.ok((await match.poll()).champSelect);
  });
}

test("hung gameflow falls back to champ select instead of a stale in-game roster", async () => {
  const staleInProgress = {
    phase: "InProgress",
    gameData: {
      gameId: 91,
      queue: { id: 2400, gameMode: "KIWI", mapId: 12 },
      teamOne: [
        { championId: 68, puuid: "old-1", summonerName: "A" },
        { championId: 59, puuid: "old-2", summonerName: "B" },
      ],
      teamTwo: [
        { championId: 36, puuid: "old-3", summonerName: "C" },
        { championId: 35, puuid: "old-4", summonerName: "D" },
      ],
    },
  };
  let gameflowCalls = 0;
  const match = createLiveMatch({
    fetchLivePayload: async () => staleLivePayload,
    findClientAuth: async () => ({ port: 1, password: "x" }),
    readRegion: async () => ({ region: "NA" }),
    readGameflow: async () => {
      gameflowCalls += 1;
      if (gameflowCalls === 1) return staleInProgress;
      return new Promise(() => {});
    },
    readChampSelect: async () => newChampSelect,
    readRankedStats: async () => ({ queueMap: {} }),
    readMatchHistory: async () => historyPayload,
    readSummonerByRiotId: async () => null,
  });

  await match.poll();
  const stuck = await match.poll();
  assert.equal(stuck.phase, "ChampSelect");
  assert.equal(stuck.roster.champSelect, true);
  assert.equal(stuck.roster.blue.find((p) => p.you)?.championName, "Zed");
  assert.ok(!stuck.roster.blue.some((p) => p.championName === "Corki"));
  assert.ok(stuck.roster.scout && !String(stuck.roster.scout.status).includes("Waiting for team assignments"));
});

test("re-entering champ select after lobby clears a mismatched cached roster", async () => {
  let phase = "Lobby";
  let selectReads = 0;
  const match = createLiveMatch({
    fetchLivePayload: async () => null,
    findClientAuth: async () => ({ port: 1, password: "x" }),
    readRegion: async () => ({ region: "NA" }),
    readGameflow: async () => ({
      phase,
      gameData: { queue: { id: 2400, gameMode: "KIWI", mapId: 12 } },
    }),
    readChampSelect: async () => {
      selectReads += 1;
      return newChampSelect;
    },
    readRankedStats: async () => ({ queueMap: {} }),
    readMatchHistory: async () => historyPayload,
    readSummonerByRiotId: async () => null,
  });

  phase = "ChampSelect";
  const first = await match.poll();
  assert.equal(first.roster.blue.length, 5);

  phase = "Lobby";
  await match.poll();

  phase = "ChampSelect";
  const second = await match.poll();
  assert.equal(second.roster.champSelect, true);
  assert.equal(second.roster.blue.length, 5);
  assert.ok(selectReads >= 2);
});

test("reconcileGameflowSession does not reopen champ select on the client home screen", () => {
  const session = reconcileGameflowSession({
    gameflow: { phase: "None", gameData: {} },
    gameflowFresh: true,
    champSelect: newChampSelect,
    liveTrusted: false,
    previous: { phase: "EndOfGame" },
  });
  assert.equal(session.phase, "None");
});

test("mergeChampSelectSession clears cache when the client reports no champ select session", () => {
  const cached = { localPlayerCellId: 0, myTeam: [{ cellId: 0, championId: 26, puuid: "me" }] };
  const merged = mergeChampSelectSession({
    incoming: null,
    cached,
    confirmedChampionId: 26,
    acceptIncoming: false,
    acceptEmpty: true,
  });
  assert.equal(merged, null);
});

test("stale champ select cannot block updates after returning to the League home screen", async () => {
  let phase = "ChampSelect";
  const match = createLiveMatch({
    findClientAuth: async () => ({ port: 1, password: "x" }),
    readRegion: async () => ({ region: "NA" }),
    readGameflow: async () => ({ phase, gameData: { queue: { id: 2400, gameMode: "KIWI" } } }),
    readChampSelect: async () => newChampSelect,
    fetchLivePayload: async () => null,
    readRankedStats: async () => ({ queueMap: {} }),
    readMatchHistory: async () => historyPayload,
    readSummonerByRiotId: async () => null,
  });

  const select = await match.poll();
  assert.equal(select.roster.champSelect, true);

  phase = "EndOfGame";
  const end = await match.poll();
  assert.ok(!end.roster.champSelect);

  phase = "None";
  const home = await match.poll();
  assert.equal(home.phase, "None");
  assert.equal(home.champSelect, null);
  assert.ok(home.roster.waiting);
  assert.ok(!home.roster.champSelect);
  assert.deepEqual(home.benchOptions, []);
});

test("closed champ select API clears cached picks when gameflow is idle", async () => {
  let phase = "ChampSelect";
  let selectPayload = newChampSelect;
  const match = createLiveMatch({
    findClientAuth: async () => ({ port: 1, password: "x" }),
    readRegion: async () => ({ region: "NA" }),
    readGameflow: async () => ({ phase, gameData: { queue: { id: 2400 } } }),
    readChampSelect: async () => selectPayload,
    fetchLivePayload: async () => null,
    readRankedStats: async () => ({ queueMap: {} }),
    readMatchHistory: async () => historyPayload,
    readSummonerByRiotId: async () => null,
  });

  await match.poll();
  phase = "Lobby";
  selectPayload = null;
  const home = await match.poll();
  assert.equal(home.phase, "Lobby");
  assert.equal(home.champSelect, null);
  assert.ok(home.roster.waiting);
});
