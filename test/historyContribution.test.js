"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { contribution, previousParticipation } = require("../src/shared/historyContribution");
const { shapeMatchHistoryGame } = require("../src/shared/historyGameDetail");
const rich = require("../fixtures/lcu/match-history-game-rich.json");

function team(assists = 3) {
  return Array.from({ length: 5 }, (_, i) => ({
    side: "ally", you: i === 0, kills: 2, assists, championDamage: 100,
  }));
}

test("contribution requires five allies and one local player", () => {
  const players = team();
  assert.equal(contribution(players.slice(0, 4)), null);
  players[0].you = false;
  assert.equal(contribution(players), null);
  players[0].you = players[1].you = true;
  assert.equal(contribution(players), null);
});

test("invalid or unavailable stats suppress only the affected share", () => {
  const players = team(9);
  assert.deepEqual(contribution(players), {
    participation: null, damage: { amount: 100, total: 500, percent: 20 },
  });
  players[0].assists = 0;
  players[0].kills = 0;
  players[1].championDamage = null;
  assert.deepEqual(contribution(players), {
    participation: { amount: 0, total: 8, percent: 0 }, damage: null,
  });
  assert.equal(contribution(players.map(p => ({ ...p, kills: 0, championDamage: 0 }))), null);
});

test("League champion damage share excludes enemies and rejects all-target damage", () => {
  const game = structuredClone(rich);
  const allies = () => shapeMatchHistoryGame(game, { localHint: { championName: "Singed" } }).ally.players;
  const players = allies();
  assert.equal(contribution(players).damage.total, players.reduce((sum, p) => sum + p.damage, 0));
  const stats = game.participants.find(p => p.teamId === players[0].teamId).stats;
  delete stats.totalDamageDealtToChampions;
  delete stats.TOTAL_DAMAGE_DEALT_TO_CHAMPIONS;
  stats.totalDamageDealt = 99999;
  assert.equal(contribution(allies()).damage, null);
});

test("comparison uses five newest valid earlier games in the same mode", () => {
  const game = (endedAt, assists = 3) => ({
    id: String(endedAt), endedAt, gameMode: "ARAM Mayhem",
    scoreboard: [...team(assists), { side: "enemy", kills: 100 }],
  });
  const current = game(10, 0);
  const rows = [game(1, 0), current, game(11, 0), { ...game(9, 0), gameMode: "ARAM" },
    { ...game(8), scoreboard: [] }, game(2), game(3), game(4), game(5), game(6)];
  assert.deepEqual(previousParticipation(current, rows), { count: 5, average: 50 });
  assert.equal(previousParticipation(current, [current]), null);
});
