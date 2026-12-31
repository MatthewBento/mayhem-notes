"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { interpretLiveData } = require("../src/shared/liveClient");
const { interpretRoster, interpretGameflowRoster, matchLcuPlayer } = require("../src/shared/roster");
const { participantForPlayer } = require("../src/shared/matchHistory");
const { snapshotFromLive, loadLocalHistory, kdaLabel, winningAugmentSummary } = require("../src/shared/localHistory");

test("local scoreboards preserve team sides and scores without account identifiers", () => {
  const live = interpretLiveData({
    activePlayer: { puuid: "local-id" },
    allPlayers: [
      { team: "CHAOS", championName: "Jinx", puuid: "local-id" },
      { team: "ORDER", championName: "Lux", riotId: "Other#NA", scores: { kills: 0, deaths: 2, assists: 7 } },
      null,
    ],
  });
  const snapshot = snapshotFromLive({ live });
  snapshot.scoreboard.push(null, { side: "other", championName: "Invalid" });
  const [match] = loadLocalHistory(JSON.parse(JSON.stringify([snapshot])));
  assert.deepEqual(match.scoreboard, [
    { championName: "Jinx", side: "ally", you: true, kills: null, deaths: null, assists: null },
    { championName: "Lux", side: "enemy", you: false, kills: 0, deaths: 2, assists: 7 },
  ]);
  assert.deepEqual(loadLocalHistory([{ championName: "Lux" }])[0].scoreboard, []);
});

test("live data and roster prefer the exact Riot ID over a shared name", () => {
  const payload = {
    activePlayer: { riotIdGameName: "Twin", riotIdTagLine: "NA1" },
    allPlayers: [
      { team: "ORDER", riotIdGameName: "Twin", championName: "Ashe" },
      { team: "ORDER", riotIdGameName: "Twin", riotIdTagLine: "EUW", championName: "Lux" },
      { team: "ORDER", riotIdGameName: "Twin", riotId: "twin#na1", championName: "Jinx" },
    ],
  };
  assert.equal(interpretLiveData(payload).championName, "Jinx");
  assert.deepEqual(interpretRoster(payload).blue.map(row => row.you), [false, false, true]);
  payload.activePlayer = { riotIdGameName: "Twin" };
  assert.equal(interpretLiveData(payload).championName, "");
  assert.equal(interpretRoster(payload).blue.some(row => row.you), false);
});

test("loading and scouting resolve the tag before matching a shared game name", () => {
  const teamOne = [
    { gameName: "Twin", tagLine: "EUW", puuid: "other" },
    { gameName: "Twin", tagLine: "NA1", puuid: "self" },
  ];
  const roster = interpretGameflowRoster({ teamOne }, { localRiotId: "Twin#NA1" });
  assert.deepEqual(roster.blue.map(row => row.you), [false, true]);
  assert.equal(matchLcuPlayer({ riotId: "Twin#NA1" }, teamOne).puuid, "self");
  assert.equal(matchLcuPlayer({ puuid: "self", championName: "Lux" },
    [{ puuid: "other", championName: "Lux" }]), null);
});

test("history preserves unknown scores, genuine zeroes and partial augment records", () => {
  const live = interpretLiveData({
    activePlayer: { summonerName: "Player" },
    allPlayers: [{ summonerName: "Player", championName: "Lux", scores: { kills: null, deaths: 0 } }],
  });
  const snapshot = snapshotFromLive({ live, win: true, taken: [{ id: 42 }, { name: "Speed" }, {}] });
  const [row] = loadLocalHistory(JSON.parse(JSON.stringify([snapshot])));
  assert.deepEqual([row.kills, row.deaths, row.assists], [null, 0, null]);
  assert.equal(kdaLabel(row), "—");
  assert.equal(kdaLabel({ ...row, kills: 0, assists: 0 }), "0/0/0");
  assert.deepEqual(winningAugmentSummary([row]).topAugments.map(a => a.name), ["42", "Speed"]);
});

test("scouting correlates mixed participant ID types and rejects missing or conflicting identities", () => {
  const participant = { participantId: 2 };
  const identity = { participantId: "2", player: { puuid: "target" } };
  const game = { participantIdentities: [identity], participants: [{}, participant] };
  assert.equal(participantForPlayer(game, "target"), participant);
  delete identity.participantId;
  assert.equal(participantForPlayer(game, "target"), null);
  assert.equal(participantForPlayer({ participants: [{ puuid: "other" }] }, "target"), null);
  participant.puuid = "target";
  assert.equal(participantForPlayer({ participants: [{}, participant] }, "target"), participant);
});
