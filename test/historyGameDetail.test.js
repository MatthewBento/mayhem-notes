"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  itemIdsFromStats,
  shapeMatchHistoryGame,
  shapeFallbackFromMatch,
} = require("../src/shared/historyGameDetail");
const { createHistoryGameService } = require("../src/main/historyGameService");

const root = path.join(__dirname, "..");
const rich = JSON.parse(
  fs.readFileSync(path.join(root, "fixtures/lcu/match-history-game-rich.json"), "utf8"),
);

test("itemIdsFromStats reads populated item slots", () => {
  assert.deepEqual(itemIdsFromStats({ item0: 3031, item1: 0, item2: 3085, item6: 3363 }), [3031, 3085, 3363]);
});

test("shapeMatchHistoryGame builds ally and enemy scoreboards with damage bars", () => {
  const detail = shapeMatchHistoryGame(rich, {
    localHint: { championName: "Singed", kills: 8, deaths: 3, assists: 14, win: true, augments: [{ name: "Ethereal Weapon", augmentId: "ethereal_weapon" }] },
  });
  assert.equal(detail.gameId, "991001");
  assert.equal(detail.ally.players.length, 5);
  assert.equal(detail.enemy.players.length, 5);
  assert.equal(detail.ally.win, true);
  assert.equal(detail.enemy.win, false);
  const you = detail.ally.players.find((player) => player.you);
  assert.equal(you.championName, "Singed");
  assert.equal(you.riotId, "Mayhem#NA1");
  assert.equal(you.damage, 42850);
  assert.equal(you.damagePct, 100);
  assert.deepEqual(you.items.map((item) => item.id), [3153, 3071, 3111, 3065, 3364]);
  assert.deepEqual(you.augments.map((augment) => augment.name), ["Ethereal Weapon"]);
  const foe = detail.enemy.players.find((player) => player.championName === "Ahri");
  assert.equal(foe.damagePct, Math.round((26400 / 42850) * 100));
  assert.equal(
    detail.ally.players.find((player) => player.championName === "Jarvan IV")?.championPortraitId,
    "JarvanIV",
  );
  assert.equal(
    detail.enemy.players.find((player) => player.championName === "Lee Sin")?.championPortraitId,
    "LeeSin",
  );
});

test("shapeFallbackFromMatch uses saved scoreboard when League data is missing", () => {
  const detail = shapeFallbackFromMatch({
    gameId: "77",
    championName: "Lux",
    win: true,
    kills: 3,
    deaths: 1,
    assists: 15,
    damage: 22000,
    scoreboard: [
      { championName: "Lux", side: "ally", you: true, kills: 3, deaths: 1, assists: 15, damage: 22000 },
      { championName: "Braum", side: "ally", kills: 0, deaths: 2, assists: 20 },
      { championName: "Jinx", side: "enemy", kills: 8, deaths: 4, assists: 2, damage: 18000 },
    ],
  });
  assert.equal(detail.partial, true);
  assert.equal(detail.ally.players.length, 2);
  assert.equal(detail.enemy.players.length, 1);
  assert.equal(detail.ally.players[0].damagePct, 100);
});

test("history game service serves sim fixtures without a League client", async () => {
  const service = createHistoryGameService({
    simDesktop: "history",
    readAuth: async () => null,
    readGame: async () => null,
    readLocalPuuid: async () => "sim-local",
  });
  const response = await service.fetchGameDetail({
    gameId: "991001",
    match: {
      championName: "Singed",
      kills: 8,
      deaths: 3,
      assists: 14,
      win: true,
    },
  });
  assert.equal(response.ok, true);
  assert.equal(response.source, "sim");
  assert.equal(response.detail.ally.players.length, 5);
});