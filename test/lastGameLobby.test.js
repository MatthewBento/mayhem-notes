"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  selectLastCompletedGame,
  buildLastGameLookup,
  lastGameLabel,
  lastGameLookupFromPayload,
  resolveLastGameLookupFromList,
  gameHasFullRoster,
  attachLastGameToPlayers,
  parseGameParticipants,
} = require("../src/shared/lastGameLobby");
const fs = require("node:fs");
const path = require("node:path");
const { attachLobbyScout } = require("../src/shared/lobbyScout");
const { panelModel } = require("../src/shared/scoutPanel");

const localPuuid = "player-me";

function fullGame({ gameId, gameCreation, duration = 1800, rows }) {
  return {
    gameId,
    gameCreation,
    gameDuration: duration,
    participantIdentities: rows.map((row, index) => ({
      participantId: index + 1,
      player: { puuid: row.puuid },
    })),
    participants: rows.map((row, index) => ({
      participantId: index + 1,
      teamId: row.teamId,
      championId: row.championId,
      championName: row.championName,
      stats: { win: row.win },
    })),
  };
}

test("selectLastCompletedGame skips remakes, current game and requires local presence", () => {
  const games = [
    fullGame({
      gameId: 100,
      gameCreation: 3,
      duration: 120,
      rows: [{ puuid: localPuuid, teamId: 100, championId: 103, championName: "Ahri", win: true }],
    }),
    fullGame({
      gameId: 99,
      gameCreation: 2,
      rows: [
        { puuid: localPuuid, teamId: 100, championId: 103, championName: "Ahri", win: true },
        { puuid: "ally", teamId: 100, championId: 222, championName: "Jinx", win: true },
        { puuid: "enemy", teamId: 200, championId: 64, championName: "Lee Sin", win: false },
      ],
    }),
    fullGame({
      gameId: 98,
      gameCreation: 1,
      rows: [
        { puuid: localPuuid, teamId: 200, championId: 45, championName: "Veigar", win: false },
        { puuid: "older", teamId: 100, championId: 12, championName: "Alistar", win: true },
      ],
    }),
  ];
  assert.equal(selectLastCompletedGame(games, { localPuuid, excludeGameId: "99" }).gameId, 98);
  assert.equal(selectLastCompletedGame(games, { localPuuid, excludeGameId: "" }).gameId, 99);
  assert.equal(selectLastCompletedGame([games[0], games[1]], { localPuuid, excludeGameId: "99" }), null);
});

test("buildLastGameLookup maps ally and enemy champions by puuid", () => {
  const game = fullGame({
    gameId: 42,
    gameCreation: 1,
    rows: [
      { puuid: localPuuid, teamId: 100, championId: 103, championName: "Ahri", win: true },
      { puuid: "ally-1", teamId: 100, championId: 222, championName: "Jinx", win: true },
      { puuid: "foe-1", teamId: 200, championId: 64, championName: "Lee Sin", win: false },
    ],
  });
  const lookup = buildLastGameLookup(game, { localPuuid });
  assert.equal(lookup.gameId, "42");
  assert.deepEqual(lookup.players.get("ally-1"), {
    championName: "Jinx",
    championId: "",
    championNumericId: 222,
    relation: "ally",
  });
  assert.deepEqual(lookup.players.get("foe-1").relation, "enemy");
  assert.equal(lastGameLabel(lookup.players.get("foe-1")), "Last: Lee Sin · enemy");
  assert.equal(lookup.players.has(localPuuid), false);
});

test("attachLastGameToPlayers never marks you or anonymous opponents", () => {
  const lookup = buildLastGameLookup(
    fullGame({
      gameId: 5,
      gameCreation: 1,
      rows: [
        { puuid: localPuuid, teamId: 100, championId: 103, championName: "Ahri", win: true },
        { puuid: "ally-1", teamId: 100, championId: 222, championName: "Jinx", win: true },
        { puuid: "foe-1", teamId: 200, championId: 64, championName: "Lee Sin", win: false },
      ],
    }),
    { localPuuid },
  );
  const roster = {
    blue: [
      { puuid: localPuuid, you: true, championName: "Lux" },
      { puuid: "ally-1", championName: "Sona" },
      { puuid: "hidden-foe", anonymous: true, championName: "Hidden" },
    ],
    red: [{ puuid: "foe-1", championName: "Yasuo" }],
  };
  attachLobbyScout(roster, {}, { lastGameLookup: lookup, localPuuid });
  assert.equal(roster.blue[0].scout?.lastGame, undefined);
  assert.equal(roster.blue[1].scout.lastGame.label, "Last: Jinx · ally");
  assert.equal(roster.blue[2].scout?.lastGame, undefined);
  assert.equal(roster.red[0].scout.lastGame.label, "Last: Lee Sin · enemy");
});

test("gameHasFullRoster rejects slim list entries and accepts full games", () => {
  const slim = fullGame({ gameId: 1, gameCreation: 1, rows: [{ puuid: localPuuid, teamId: 100, championId: 1, championName: "A", win: true }] });
  const full = fullGame({
    gameId: 2,
    gameCreation: 2,
    rows: [
      { puuid: localPuuid, teamId: 100, championId: 1, championName: "A", win: true },
      { puuid: "ally", teamId: 100, championId: 2, championName: "B", win: true },
    ],
  });
  assert.equal(gameHasFullRoster(slim), false);
  assert.equal(gameHasFullRoster(full), true);
});

test("resolveLastGameLookupFromList fetches game detail when the list only has self", async () => {
  const root = path.join(__dirname, "..");
  const list = JSON.parse(fs.readFileSync(path.join(root, "fixtures/lcu/match-history-list-slim.json"), "utf8"));
  const detail = JSON.parse(fs.readFileSync(path.join(root, "fixtures/lcu/match-history-game-77001.json"), "utf8"));
  let detailCalls = 0;
  const lookup = await resolveLastGameLookupFromList(list, {
    localPuuid: "player-me",
    readGame: async (gameId) => {
      detailCalls += 1;
      assert.equal(String(gameId), "77001");
      return detail;
    },
  });
  assert.equal(detailCalls, 1);
  assert.equal(lookup.players.get("p-ally").championName, "Alistar");
  assert.equal(lookup.players.get("p-foe").relation, "enemy");
});

test("lastGameLookupFromPayload reads LCU match history envelopes", () => {
  const payload = {
    games: {
      games: [
        fullGame({
          gameId: 77,
          gameCreation: 2,
          rows: [
            { puuid: localPuuid, teamId: 100, championId: 99, championName: "Lux", win: true },
            { puuid: "repeat", teamId: 200, championId: 11, championName: "Master Yi", win: false },
          ],
        }),
      ],
    },
  };
  const lookup = lastGameLookupFromPayload(payload, { localPuuid });
  assert.equal(lookup.players.get("repeat").championName, "Master Yi");
});

test("panel model forwards last-game labels when present", () => {
  const roster = attachLobbyScout(
    {
      blue: [
        { you: true, puuid: localPuuid, team: "blue", championName: "Lux" },
        { puuid: "ally-1", team: "blue", championName: "Sona", scout: { lastGame: { label: "Last: Jinx · ally" } } },
      ],
      red: [],
    },
    {},
    {
      lastGameLookup: buildLastGameLookup(
        fullGame({
          gameId: 1,
          gameCreation: 1,
          rows: [
            { puuid: localPuuid, teamId: 100, championId: 99, championName: "Lux", win: true },
            { puuid: "ally-1", teamId: 100, championId: 222, championName: "Jinx", win: true },
          ],
        }),
        { localPuuid },
      ),
      localPuuid,
    },
  );
  const panel = panelModel({ phase: "ChampSelect", roster: { ...roster, champSelect: true } });
  assert.equal(panel.allies[1].lastGameChamp, "Jinx");
  assert.equal(panel.allies[1].lastGameRelation, "ally");
});

test("parseGameParticipants resolves numeric participant ids as strings", () => {
  const game = {
    participantIdentities: [{ participantId: "2", player: { puuid: "target" } }],
    participants: [{ participantId: 2, teamId: 100, championId: 17, championName: "Teemo", stats: { win: true } }],
  };
  const rows = parseGameParticipants(game, {});
  assert.equal(rows.length, 1);
  assert.equal(rows[0].puuid, "target");
  assert.equal(rows[0].championName, "Teemo");
});