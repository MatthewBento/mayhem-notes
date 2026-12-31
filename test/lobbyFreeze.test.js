"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { createLobbyHistory } = require("../src/main/lobbyHistory");
const { createLiveMatch } = require("../src/main/liveMatch");
const { attachLobbyScout } = require("../src/shared/lobbyScout");
const { interpretChampSelectRoster, interpretRoster } = require("../src/shared/roster");

const root = path.join(__dirname, "..");
const historyPayload = JSON.parse(fs.readFileSync(path.join(root, "fixtures/lcu/match-history.json"), "utf8"));

test("hung match-history requests time out and still resolve the rest of the lobby", async () => {
  const loader = createLobbyHistory({
    timeoutMs: 40,
    concurrency: 2,
    readMatchHistory: async (_auth, puuid) => {
      if (puuid === "slow") return new Promise(() => {});
      return historyPayload;
    },
  });
  const started = Date.now();
  const histories = await loader.refresh({}, [{ puuid: "slow" }, { puuid: "player-ahri" }], {
    103: { championId: "Ahri", name: "Ahri" },
  });
  assert.ok(Date.now() - started < 800);
  assert.equal(histories.slow.status, "unavailable");
  assert.match(histories.slow.reason, /timed out|unavailable/);
  assert.equal(histories["player-ahri"].status, "ok");
});

test("champ select hides unrevealed enemy placeholders instead of fake Streamer Mode rows", () => {
  const roster = interpretChampSelectRoster(
    {
      localPlayerCellId: 0,
      myTeam: [{ cellId: 0, championId: 45, puuid: "me", gameName: "Bamt", tagLine: "7777" }],
      theirTeam: [
        { cellId: 5, championId: 0, championPickIntent: 0 },
        { cellId: 6, championId: 0 },
        { cellId: 7 },
      ],
    },
    {
      champByNumeric: { 45: { championId: "Velkoz", name: "Vel'Koz" } },
      gameModeLabel: "ARAM Mayhem",
      gameModeRaw: "KIWI",
    },
  );
  assert.equal(roster.blue.length, 1);
  assert.equal(roster.red.length, 0);
  assert.equal(roster.enemiesKnown, false);
  assert.equal(roster.blue[0].championName, "Vel'Koz");
});

test("missing live-game history is unavailable, not an endless Loading recent games state", () => {
  const roster = interpretRoster(
    {
      activePlayer: { riotId: "Bamt#7777" },
      gameData: { gameMode: "KIWI", gameTime: 12 },
      allPlayers: [{ championName: "Vel'Koz", riotId: "Bamt#7777", team: "ORDER" }],
    },
    { region: "na", catalog: { champions: [] } },
  );
  attachLobbyScout(roster, {}, { gameMode: "KIWI" });
  assert.equal(roster.blue[0].scout.status, "unavailable");
  assert.notEqual(roster.blue[0].scout.reason, "Loading recent games");
});

test("queued players show pending and histories advance while ranks are blocked", async () => {
  let release;
  const ranks = new Promise(resolve => { release = resolve; });
  const seen = [];
  const match = createLiveMatch({
    fetchLivePayload: async () => null,
    findClientAuth: async () => ({}),
    readRegion: async () => ({ region: "NA" }),
    readGameflow: async () => ({ phase: "ChampSelect" }),
    readChampSelect: async () => ({
      localPlayerCellId: 0, queueId: 2400, theirTeam: [],
      myTeam: Array.from({ length: 5 }, (_, cellId) => ({
        cellId, championId: 45, puuid: "id" + cellId, gameName: "Player" + cellId, tagLine: "NA1",
      })),
    }),
    readRankedStats: () => ranks,
    readMatchHistory: async (_, id) => { seen.push(id); return historyPayload; },
  });
  try {
    const first = await match.poll();
    assert.equal(first.roster.blue[4].scout.status, "pending");
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(seen.includes("id4"));
    assert.notEqual(match.currentRoster().blue[4].scout.status, "pending");
  } finally {
    release({ queueMap: {} });
  }
});

test("live poll returns champ-select players before a hung history request finishes", async () => {
  const champSelect = {
    localPlayerCellId: 0,
    queueId: 2400,
    myTeam: [
      { cellId: 0, championId: 45, puuid: "me", gameName: "Bamt", tagLine: "7777" },
      { cellId: 1, championId: 4, puuid: "ally", gameName: "Fizz", tagLine: "NA1" },
    ],
    theirTeam: [],
  };
  const match = createLiveMatch({
    historyTimeoutMs: 50,
    fetchLivePayload: async () => null,
    findClientAuth: async () => ({ port: 1, password: "x" }),
    readRegion: async () => ({ region: "NA" }),
    readGameflow: async () => ({ phase: "ChampSelect" }),
    readChampSelect: async () => champSelect,
    readRankedStats: async () => ({ queueMap: {} }),
    readMatchHistory: async (_auth, puuid) => {
      if (puuid === "ally") return new Promise(() => {});
      return historyPayload;
    },
    readSummonerByRiotId: async () => null,
  });
  const started = Date.now();
  const first = await match.poll();
  assert.ok(Date.now() - started < 400);
  assert.equal(first.roster.champSelect, true);
  assert.equal(first.roster.blue.length, 2);
  assert.equal(first.roster.red.length, 0);
  await new Promise((resolve) => setTimeout(resolve, 120));
  const later = match.currentRoster();
  const me = later.blue.find((row) => row.you);
  const ally = later.blue.find((row) => row.puuid === "ally");
  assert.ok(me.scout.form || me.scout.status === "ok" || me.scout.historyGames >= 0);
  assert.notEqual(ally.scout.reason, "Loading recent games");
  assert.equal(ally.scout.status, "unavailable");
});

test("champ select lobby pushes bench history when local match history finishes loading", async () => {
  const champSelect = {
    localPlayerCellId: 0,
    queueId: 2400,
    benchEnabled: true,
    benchChampions: [{ championId: 17 }],
    myTeam: [{ cellId: 0, championId: 45, puuid: "me", gameName: "Bamt", tagLine: "7777" }],
    theirTeam: [],
  };
  const updates = [];
  let releaseHistory;
  const historyGate = new Promise((resolve) => {
    releaseHistory = resolve;
  });
  const match = createLiveMatch({
    historyTimeoutMs: 2000,
    fetchLivePayload: async () => null,
    findClientAuth: async () => ({ port: 1, password: "x" }),
    readRegion: async () => ({ region: "NA" }),
    readGameflow: async () => ({ phase: "ChampSelect", gameData: { queue: { id: 2400, gameMode: "KIWI" } } }),
    readChampSelect: async () => champSelect,
    readRankedStats: async () => ({ queueMap: {} }),
    readMatchHistory: async () => {
      await historyGate;
      return historyPayload;
    },
    readSummonerByRiotId: async () => null,
    onLobbyUpdate: (snapshot) => updates.push(snapshot.roster),
  });
  await match.poll();
  await new Promise((resolve) => setTimeout(resolve, 40));
  const waiting = match.currentRoster().blue.find((row) => row.you);
  assert.notEqual(waiting.benchHistory?.status, "ok");
  releaseHistory(historyPayload);
  await new Promise((resolve) => setTimeout(resolve, 120));
  const loaded = match.currentRoster().blue.find((row) => row.you);
  assert.equal(loaded.benchHistory?.status, "ok");
  assert.ok((loaded.benchHistory?.matchWindow || []).length > 0);
  assert.ok(updates.some((roster) => roster?.blue?.find((row) => row.you)?.benchHistory?.status === "ok"));
});

function historyFor(puuid) {
  return {
    games: {
      games: [
        {
          gameId: 21,
          gameCreation: 1700000400000,
          gameDuration: 1620,
          participantIdentities: [{ participantId: 1, player: { puuid } }],
          participants: [{ participantId: 1, championId: 103, stats: { win: true, kills: 8, deaths: 2, assists: 9 } }],
        },
        {
          gameId: 22,
          gameCreation: 1700000300000,
          gameDuration: 1510,
          participantIdentities: [{ participantId: 1, player: { puuid } }],
          participants: [{ participantId: 1, championId: 103, stats: { win: false, kills: 2, deaths: 7, assists: 3 } }],
        },
      ],
    },
  };
}

test("champ select to live game reuses known PUUIDs and fills wins and losses", async () => {
  const liveFixture = JSON.parse(fs.readFileSync(path.join(root, "fixtures/desktop-live.json"), "utf8"));
  const knownPlayers = liveFixture.allPlayers.map((row) => ({ ...row }));
  let phase = "ChampSelect";
  const updates = [];
  const match = createLiveMatch({
    historyTimeoutMs: 80,
    fetchLivePayload: async () =>
      phase === "InProgress"
        ? { ...liveFixture, allPlayers: knownPlayers.map((row) => ({ ...row, puuid: "" })) }
        : null,
    findClientAuth: async () => ({ port: 1, password: "x" }),
    readRegion: async () => ({ region: "NA" }),
    readGameflow: async () => {
      if (phase === "ChampSelect") return { phase: "ChampSelect" };
      return {
        phase: "InProgress",
        gameData: {
          gameId: 99,
          teamOne: knownPlayers.filter((row) => row.team === "ORDER"),
          teamTwo: knownPlayers.filter((row) => row.team === "CHAOS"),
        },
      };
    },
    readChampSelect: async () => ({
      localPlayerCellId: 1,
      queueId: 2400,
      myTeam: [
        { cellId: 0, championId: 222, puuid: "sim-singed", gameName: "MossyTrail", tagLine: "NA1" },
        { cellId: 1, championId: 27, puuid: "sim-jinx", gameName: "BentoShot", tagLine: "NA1" },
      ],
      theirTeam: [{ cellId: 5 }, { cellId: 6 }],
    }),
    readRankedStats: async () => ({
      queueMap: { RANKED_SOLO_5x5: { tier: "GOLD", division: "II", leaguePoints: 10, wins: 12, losses: 9 } },
    }),
    readMatchHistory: async (_auth, puuid) => historyFor(puuid),
    readSummonerByRiotId: async (_auth, name) => {
      const player = knownPlayers.find((row) => row.riotIdGameName === name);
      return player ? { puuid: player.puuid } : null;
    },
    onLobbyUpdate: (next) => updates.push(next),
  });

  const select = await match.poll();
  assert.equal(select.roster.champSelect, true);
  assert.equal(select.roster.red.length, 0);
  await new Promise((resolve) => setTimeout(resolve, 80));

  phase = "InProgress";
  const live = await match.poll();
  assert.equal(live.roster.inGame, true);
  assert.equal(live.roster.waiting, false);
  assert.ok((live.roster.blue || []).length + (live.roster.red || []).length >= 8);
  await new Promise((resolve) => setTimeout(resolve, 250));
  const resolved = match.currentRoster();
  const visible = [...resolved.blue, ...resolved.red].filter((row) => !row.hidden);
  assert.ok(visible.length >= 1);
  assert.equal(
    visible.some((row) => row.scout && row.scout.reason === "Loading recent games"),
    false,
  );
  assert.ok(visible.some((row) => row.puuid && row.scout && row.scout.form && row.scout.form.games > 0));
  assert.ok(updates.length >= 1);
});

test("champ select to live game recovers when teammate history and gameflow hang", async () => {
  const liveFixture = JSON.parse(fs.readFileSync(path.join(root, "fixtures/desktop-live.json"), "utf8"));
  const knownPlayers = liveFixture.allPlayers.map((row) => ({ ...row }));
  let phase = "ChampSelect";
  let gameflowCalls = 0;
  const match = createLiveMatch({
    historyTimeoutMs: 70,
    fetchLivePayload: async () =>
      phase === "InProgress"
        ? { ...liveFixture, allPlayers: knownPlayers.map((row) => ({ ...row, puuid: "" })) }
        : null,
    findClientAuth: async () => ({ port: 1, password: "x" }),
    readRegion: async () => ({ region: "NA" }),
    readGameflow: async () => {
      gameflowCalls += 1;
      if (phase === "ChampSelect") return { phase: "ChampSelect" };
      if (gameflowCalls < 4) return new Promise(() => {});
      return {
        phase: "InProgress",
        gameData: {
          gameId: 77,
          teamOne: knownPlayers.filter((row) => row.team === "ORDER"),
          teamTwo: knownPlayers.filter((row) => row.team === "CHAOS"),
        },
      };
    },
    readChampSelect: async () => ({
      localPlayerCellId: 1,
      queueId: 2400,
      myTeam: [
        { cellId: 0, championId: 222, puuid: "sim-singed", gameName: "MossyTrail", tagLine: "NA1" },
        { cellId: 1, championId: 27, puuid: "sim-jinx", gameName: "BentoShot", tagLine: "NA1" },
      ],
      theirTeam: [{ cellId: 5 }, { cellId: 6 }],
    }),
    readRankedStats: async () => ({
      queueMap: { RANKED_SOLO_5x5: { tier: "GOLD", division: "II", leaguePoints: 10, wins: 12, losses: 9 } },
    }),
    readMatchHistory: async (_auth, puuid) => {
      if (puuid === "sim-singed") return historyFor(puuid);
      if (phase === "ChampSelect") return new Promise(() => {});
      return historyFor(puuid);
    },
    readSummonerByRiotId: async (_auth, name) => {
      const player = knownPlayers.find((row) => row.riotIdGameName === name);
      return player ? { puuid: player.puuid } : null;
    },
  });

  const select = await match.poll();
  assert.equal(select.roster.champSelect, true);
  await new Promise((resolve) => setTimeout(resolve, 40));
  const midSelect = match.currentRoster();
  const you = [...midSelect.blue, ...midSelect.red].find((row) => row.you);
  assert.ok(you && you.scout && (you.scout.form || you.scout.status === "ok" || you.scout.historyGames >= 0));

  phase = "InProgress";
  const started = Date.now();
  const live = await match.poll();
  assert.ok(Date.now() - started < 2500);
  assert.equal(live.roster.inGame, true);
  assert.equal(live.roster.waiting, false);
  await new Promise((resolve) => setTimeout(resolve, 220));
  const resolved = match.currentRoster();
  const visible = [...resolved.blue, ...resolved.red].filter((row) => !row.hidden);
  assert.equal(
    visible.some((row) => row.scout && row.scout.reason === "Loading recent games"),
    false,
  );
  const self = visible.find((row) => row.you) || visible.find((row) => row.puuid === "sim-jinx" || row.puuid === "sim-singed");
  assert.ok(self);
  assert.ok(visible.some((row) => row.scout && row.scout.form && row.scout.form.games > 0));
});
