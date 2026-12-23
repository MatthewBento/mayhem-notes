"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createLiveMatch } = require("../src/main/liveMatch");
const { interpretRoster, matchLcuPlayer } = require("../src/shared/roster");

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
          participants: [{ participantId: 1, championId: 45, stats: { win: false, kills: 2, deaths: 7, assists: 3 } }],
        },
      ],
    },
  };
}

const teammates = [
  { cellId: 0, championId: 45, puuid: "p-me", gameName: "Bamt", tagLine: "7777", summonerName: "Bamt" },
  { cellId: 1, championId: 4, puuid: "p-ally", gameName: "FizzMain", tagLine: "NA1", summonerName: "OldFizzName" },
  { cellId: 2, championId: 12, puuid: "p-ally2", gameName: "CowBell", tagLine: "NA1", summonerName: "CowBell" },
  { cellId: 3, championId: 32, puuid: "p-ally3", gameName: "TreeHug", tagLine: "NA1", summonerName: "TreeHug" },
  { cellId: 4, championId: 53, puuid: "p-ally4", gameName: "Rocket", tagLine: "NA1", summonerName: "Rocket" },
];

const enemies = [
  { championId: 11, puuid: "p-e1", summonerName: "YiMain", gameName: "YiMain", tagLine: "NA1" },
  { championId: 99, puuid: "p-e2", summonerName: "LuxMain", gameName: "LuxMain", tagLine: "NA1" },
  { championId: 64, puuid: "p-e3", summonerName: "LeeMain", gameName: "LeeMain", tagLine: "NA1" },
  { championId: 103, puuid: "p-e4", summonerName: "AhriMain", gameName: "AhriMain", tagLine: "NA1" },
  { championId: 22, puuid: "p-e5", summonerName: "AsheMain", gameName: "AsheMain", tagLine: "NA1" },
];

function livePlayers() {
  const champs = ["Vel'Koz", "Twisted Fate", "Alistar", "Amumu", "Blitzcrank", "Master Yi", "Lux", "Lee Sin", "Ahri", "Ashe"];
  const ids = [
    ["Bamt", "7777"],
    ["FizzMain", "NA1"],
    ["CowBell", "NA1"],
    ["TreeHug", "NA1"],
    ["Rocket", "NA1"],
    ["YiMain", "NA1"],
    ["LuxMain", "NA1"],
    ["LeeMain", "NA1"],
    ["AhriMain", "NA1"],
    ["AsheMain", "NA1"],
  ];
  return ids.map(([name, tag], index) => ({
    championName: champs[index],
    riotId: `${name}#${tag}`,
    riotIdGameName: name,
    riotIdTagLine: tag,
    summonerName: name,
    team: index < 5 ? "ORDER" : "CHAOS",
  }));
}

function gameflowPlayers(list) {
  return list.map((player) => ({
    championId: player.championId,
    puuid: player.puuid,
    summonerId: 11,
    summonerName: player.summonerName,
    summonerInternalName: player.summonerName,
  }));
}

function rankedPayload() {
  return {
    queueMap: { RANKED_SOLO_5x5: { tier: "GOLD", division: "II", leaguePoints: 10, wins: 12, losses: 9 } },
  };
}

test("Live Client names match LCU gameflow players that only expose summonerName and championId", () => {
  const live = {
    championName: "Vel'Koz",
    riotId: "Bamt#7777",
    riotIdGameName: "Bamt",
    riotIdTagLine: "7777",
    summonerName: "Bamt",
    team: "ORDER",
  };
  const lcu = { championId: 45, puuid: "p-me", summonerName: "Bamt" };
  assert.equal(matchLcuPlayer(live, [lcu]).puuid, "p-me");
  const renamed = matchLcuPlayer(
    { championName: "Twisted Fate", riotId: "FizzMain#NA1", riotIdGameName: "FizzMain", riotIdTagLine: "NA1", team: "ORDER" },
    [{ championId: 4, puuid: "p-ally", summonerName: "OldFizzName" }],
  );
  assert.equal(renamed.puuid, "p-ally");
});

test("champ select ranks and history survive GameStart and fill all 10 live players", async () => {
  let phase = "ChampSelect";
  let liveReady = false;
  const rankCalls = [];
  const historyCalls = [];
  const match = createLiveMatch({
    catalog: {
      champions: [
        { championId: "Velkoz", name: { en: "Vel'Koz" }, numericId: 45 },
        { championId: "TwistedFate", name: { en: "Twisted Fate" }, numericId: 4 },
      ],
    },
    fetchLivePayload: async () =>
      liveReady
        ? {
            activePlayer: { riotId: "Bamt#7777", riotIdGameName: "Bamt", riotIdTagLine: "7777", summonerName: "Bamt" },
            gameData: { gameMode: "KIWI", gameTime: 18 },
            allPlayers: livePlayers(),
          }
        : null,
    findClientAuth: async () => ({ port: 1, password: "x" }),
    readRegion: async () => ({ region: "NA" }),
    readGameflow: async () => {
      if (phase === "ChampSelect") {
        return { phase: "ChampSelect", gameData: { queue: { id: 2400, gameMode: "KIWI", mapId: 12 } } };
      }
      return {
        phase,
        gameData: {
          gameId: 4242,
          queue: { id: 2400, gameMode: "KIWI", mapId: 12 },
          teamOne: gameflowPlayers(teammates),
          teamTwo: gameflowPlayers(enemies),
        },
      };
    },
    readChampSelect: async () => {
      if (phase !== "ChampSelect") throw new Error("champ select closed");
      return {
        localPlayerCellId: 0,
        queueId: 2400,
        actions: [],
        myTeam: teammates,
        theirTeam: [],
      };
    },
    readRankedStats: async (_auth, puuid) => {
      rankCalls.push(puuid);
      return rankedPayload();
    },
    readMatchHistory: async (_auth, puuid) => {
      historyCalls.push(puuid);
      return historyFor(puuid);
    },
    readSummonerByRiotId: async (_auth, name, tag) => {
      const hit = [...teammates, ...enemies].find((player) => player.gameName === name && player.tagLine === tag);
      return hit ? { puuid: hit.puuid } : null;
    },
  });

  const select = await match.poll();
  assert.equal(select.roster.champSelect, true);
  await new Promise((resolve) => setTimeout(resolve, 120));
  const afterSelect = match.currentRoster();
  const selectYou = afterSelect.blue.find((row) => row.you);
  assert.equal(selectYou.solo, "Gold II 10 LP");
  assert.ok(selectYou.scout.form && selectYou.scout.form.games > 0);
  const preservedRank = selectYou.solo;
  const preservedGames = selectYou.scout.historyGames;

  phase = "GameStart";
  liveReady = false;
  const gap = await match.poll();
  assert.equal(gap.roster.waiting, false);
  assert.ok((gap.roster.blue || []).length + (gap.roster.red || []).length >= 5);
  const gapYou = [...gap.roster.blue, ...gap.roster.red].find((row) => row.puuid === "p-me" || row.you);
  assert.ok(gapYou);
  assert.equal(gapYou.solo, preservedRank);
  assert.equal(gapYou.scout.historyGames, preservedGames);
  assert.notEqual(gapYou.scout.reason, "History unavailable");

  phase = "InProgress";
  liveReady = true;
  const live = await match.poll();
  assert.equal(live.roster.inGame, true);
  assert.equal(live.roster.waiting, false);
  const immediate = [...live.roster.blue, ...live.roster.red];
  assert.equal(immediate.length, 10);
  const immediateYou = immediate.find((row) => row.you);
  assert.equal(immediateYou.solo, preservedRank);
  assert.ok(immediateYou.scout.form && immediateYou.scout.form.games > 0);

  await new Promise((resolve) => setTimeout(resolve, 250));
  const resolved = match.currentRoster();
  const all = [...resolved.blue, ...resolved.red];
  assert.equal(all.length, 10);
  for (const player of all) {
    assert.ok(player.puuid, player.riotId);
    assert.equal(player.solo, "Gold II 10 LP", player.riotId);
    assert.ok(player.scout && player.scout.form && player.scout.form.games > 0, player.riotId);
    assert.notEqual(player.scout.reason, "Loading recent games");
    assert.notEqual(player.scout.reason, "History unavailable");
  }
  assert.equal(new Set(rankCalls).size, 10);
  assert.equal(new Set(historyCalls).size, 10);

  const later = await match.poll();
  const laterAll = [...later.roster.blue, ...later.roster.red];
  for (const player of laterAll) {
    assert.equal(player.solo, "Gold II 10 LP", player.riotId);
    assert.ok(player.scout && player.scout.form && player.scout.form.games > 0, player.riotId);
  }
});

test("in-game ranks still resolve when gameflow teams are empty but Riot ID lookup works", async () => {
  let phase = "ChampSelect";
  let liveReady = false;
  const match = createLiveMatch({
    fetchLivePayload: async () =>
      liveReady
        ? {
            activePlayer: { riotId: "Bamt#7777", riotIdGameName: "Bamt", riotIdTagLine: "7777", summonerName: "Bamt" },
            gameData: { gameMode: "KIWI", gameTime: 9 },
            allPlayers: livePlayers(),
          }
        : null,
    findClientAuth: async () => ({ port: 1, password: "x" }),
    readRegion: async () => ({ region: "NA" }),
    readGameflow: async () => {
      if (phase === "ChampSelect") return { phase: "ChampSelect", gameData: { queue: { id: 2400, gameMode: "KIWI" } } };
      return { phase, gameData: { gameId: 7, queue: { id: 2400, gameMode: "KIWI" }, teamOne: [], teamTwo: [] } };
    },
    readChampSelect: async () => ({
      localPlayerCellId: 0,
      queueId: 2400,
      actions: [],
      myTeam: teammates,
      theirTeam: [],
    }),
    readRankedStats: async () => rankedPayload(),
    readMatchHistory: async (_auth, puuid) => historyFor(puuid),
    readSummonerByRiotId: async (_auth, name, tag) => {
      const hit = [...teammates, ...enemies].find((player) => player.gameName === name && player.tagLine === tag);
      return hit ? { puuid: hit.puuid } : null;
    },
  });

  await match.poll();
  await new Promise((resolve) => setTimeout(resolve, 100));
  phase = "InProgress";
  liveReady = true;
  await match.poll();
  await new Promise((resolve) => setTimeout(resolve, 250));
  const resolved = match.currentRoster();
  const all = [...resolved.blue, ...resolved.red];
  assert.equal(all.length, 10);
  assert.ok(all.every((player) => player.puuid && player.solo === "Gold II 10 LP"));
  assert.ok(all.every((player) => player.scout && player.scout.form && player.scout.form.games > 0));
});

test("live roster keeps resolved ranks when a later poll only has Live Client names", () => {
  const roster = interpretRoster(
    {
      activePlayer: { riotId: "Bamt#7777" },
      gameData: { gameMode: "KIWI", gameTime: 20 },
      allPlayers: [{ championName: "Vel'Koz", riotId: "Bamt#7777", riotIdGameName: "Bamt", riotIdTagLine: "7777", team: "ORDER" }],
    },
    {
      ranksByPuuid: { "p-me": { solo: "Gold II 10 LP", flex: "—", soloTier: "gold", flexTier: "" } },
      puuidByIdentity: { "bamt#7777": "p-me", bamt: "p-me" },
      catalog: { champions: [] },
    },
  );
  assert.equal(roster.blue[0].puuid, "p-me");
  assert.equal(roster.blue[0].solo, "Gold II 10 LP");
});
