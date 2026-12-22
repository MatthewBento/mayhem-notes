"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createDestinyGuide, WOD } = require("../src/shared/weaponOfDestiny");
const { interpretLiveData } = require("../src/shared/liveClient");
const champions = require("../bundled/arammayhem/champions.json").rows;
const items = require("../bundled/arammayhem/items.json").rows;
const guide = createDestinyGuide(items, champions);
const live = { inGame:true, isMayhem:true, items:[] };
const predict = inventory => guide({ ...live, items:inventory }, "Brand");

test("WoD uses the offer ID and every champion has a Legendary first buy", () => {
  const card = require("../bundled/arammayhem/augments.json").rows.find(x => x.name.en === "Weapon of Destiny");
  assert.equal(WOD, card.augmentId);
  for (const c of champions) {
    const choice = guide(live, c.championId);
    assert.equal(choice?.label, "Build first", c.championId);
    assert.equal(items.find(i => i.name.en === choice.name)?.category, "legendary", c.championId);
    assert.deepEqual(guide(live, c.name.en), choice);
  }
});

test("different champions get different first purchases", () => {
  assert.equal(guide(live,"Brand").name, "Shadowflame");
  assert.equal(guide(live,"Caitlyn").name, "Blade of The Ruined King");
  assert.equal(guide(live,"Master Yi").name, "Endless Hunger");
  assert.equal(guide(live,"Soraka").name, "Dawncore");
  assert.equal(guide(live,"Dr. Mundo").name, "Heartsteel");
});

test("boots, starters, components and trinket slots do not consume the upgrade", () => {
  assert.equal(predict([{id:3020,slot:0},{id:3112,slot:1},{id:1052,slot:2},{id:6653,slot:6}]).name,"Shadowflame");
});

test("a completed item takes priority even on the first offer", () => {
  const fixture = require("../fixtures/wod-second.json");
  const result = predict(fixture.items);
  assert.equal(result.name, "Liandry's Torment");
  assert.equal(result.label, "Upgrades · Slot 2");
});

test("live data preserves zero-based slots and swaps immediately change the target", () => {
  const player = { summonerName:"Test", championName:"Brand", items:[{itemID:6653,slot:3},{itemID:3089,slot:0}] };
  const payload = {gameData:{gameMode:"KIWI"},activePlayer:{summonerName:"Test"},allPlayers:[player]};
  const read = () => guide(interpretLiveData(payload),"Brand");
  assert.equal(read().label, "Upgrades · Slot 1");
  assert.equal(read().name, "Rabadon's Deathcap");
  player.items[0].slot = 0;
  player.items[1].slot = 3;
  assert.equal(read().name, "Liandry's Torment");
});

test("transformed items and name-only matches count", () => {
  assert.equal(predict([{id:3042}]).name,"Muramana");
  assert.equal(predict([{name:"Infinity Edge",slot:1}]).label,"Upgrades · Slot 2");
  assert.equal(predict([{name:"Ultra Hydra"}]).name,"Ultra Hydra");
});

test("uncertain slot order or missing player inventory never invents a target", () => {
  assert.equal(predict([{id:3031},{id:6653}]).label,"Check inventory");
  assert.equal(predict([{id:999999,slot:0},{id:6653,slot:1}]).label,"Check inventory");
  assert.equal(guide(interpretLiveData({gameData:{gameMode:"KIWI"}}),"Brand").label,"Check inventory");
});

test("no recommendation outside Mayhem or for an unmapped champion", () => {
  assert.equal(guide({...live,isMayhem:false},"Brand"),null);
  assert.equal(guide({...live,inGame:false},"Brand"),null);
  assert.equal(guide(live,"Unknown"),null);
});
