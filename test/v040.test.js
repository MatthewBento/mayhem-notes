"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createShopSync } = require("../src/main/shopSync");
const { addItemSet, buildItemSet } = require("../src/main/lcuWriter");
const { matchAdvice, markSelectedBuild } = require("../src/shared/matchAdvice");
const { resolveScan } = require("../src/shared/offerScan");
const { hudSlot, readHudScale, stageLayout } = require("../src/shared/hud");
const { measureHud } = require("../src/shared/hudMeasure");
const { nextSkillToLevel } = require("../src/shared/skillLevel");
const { samePlayer } = require("../src/shared/liveClient");

function fakeClient() {
  const client = { sets: [{ uid: "blitz", title: "Blitz: Hybrid Teemo" }], writes: 0 };
  client.request = async (method, url, body) => {
    if (url.endsWith("current-summoner")) return { summonerId: 42, accountId: 41 };
    if (method === "PUT") {
      client.writes++;
      if (!client.drop) client.sets = structuredClone(body.itemSets);
    } else return { itemSets: structuredClone(client.sets) };
  };
  return client;
}

test("swaps preserve third-party sets and changing a build triggers a fresh sync", async () => {
  const c = fakeClient();
  const sync = createShopSync();
  const save = (id, championId, item) => sync(c.request, { championId, items: { final: [item] } }, id, "HA");
  await save(17, "Teemo", 3115);
  assert.match(await save(222, "Jinx", 3031), /Saved for Jinx/);
  await save(222, "Jinx", 3031);
  assert.equal(c.writes, 2);
  await save(222, "Jinx", 3094);
  assert.equal(c.writes, 3);
  assert.equal(c.sets[0].title, "Blitz: Hybrid Teemo");
  const jinxSet = c.sets.find((set) => set && set.uid === "mayhem-notes-222-standard");
  assert.ok(jinxSet);
  assert.deepEqual(jinxSet.associatedChampions, [222]);
  assert.equal(jinxSet.blocks[0].items[0].id, "3094");
  assert.equal(c.sets.filter((set) => String(set?.uid || "").startsWith("mayhem-notes-")).length, 1);
});

test("a successful PUT with no stored changes is reported as unconfirmed", async () => {
  const c = fakeClient();
  c.drop = true;
  const sync = createShopSync();
  const save = () => sync(c.request, { championId: "Jinx", items: { final: [3031] } }, 222, "HA");
  assert.match(await save(), /unconfirmed/);
  await save();
  assert.equal(c.writes, 1);
  assert.equal((await addItemSet(c.request, { items: { final: [3031] } })).ok, false);
  assert.equal(c.writes, 1);
});

test("parallel shop actions cannot overwrite each other", async () => {
  const c = fakeClient();
  await Promise.all([17, 222].map(champId => addItemSet(c.request, {
    itemSet: buildItemSet({ champId, items: { final: [3031] } }),
  })));
  assert.equal(c.sets.length, 3);
});

test("a different Riot tag cannot select the wrong champion", () => {
  assert.equal(samePlayer({ riotId: "Matt#1", riotIdGameName: "Matt" },
    { riotId: "Matt#2", riotIdGameName: "Matt" }), false);
});

test("only enemy champions trigger advice and owned counters suppress it", () => {
  const roster = { inGame: true, red: [{ you: true, championId: "Yuumi" }], blue: [{ championId: "Soraka" }] };
  assert.deepEqual(matchAdvice(roster)[0].enemies, ["Soraka"]);
  assert.deepEqual(matchAdvice(roster, [{ id: 3916 }]), []);
  roster.red[0].you = false;
  assert.deepEqual(matchAdvice(roster), []);
});

test("selected augment callouts use the correct build", () => {
  const note = { buildIds: ["a", "b"], titles: ["A", "B"] };
  const build = { funBuildId: "b", builds: [{ funBuildId: "b", title: "B" }] };
  assert.deepEqual(markSelectedBuild(note, build).titles, ["B"]);
  assert.equal(markSelectedBuild(note, {}), note);
});

test("duplicate OCR slots and weak fuzzy matches cannot confirm a screen", () => {
  const catalog = ["Salvation", "Still Here", "Soul Siphon"].map(name =>
    ({ name, nameKey: name.toLowerCase().replace(" ", ""), augmentId: name }));
  const scan = names => resolveScan(names.map(text => ({ text, confidence: 25 })), catalog);
  assert.equal(scan(["Salvation", "Salvation", "Still Here"]).confident, false);
  assert.equal(scan(["Salvatlon", "Still Here", ""]).confident, false);
  assert.equal(scan(["Salvation", "Still Here", ""]).confident, true);
});

test("scale parser accepts zero and ignores other sections", () => {
  assert.equal(readHudScale("[HUD]\r\nGlobalScale=0.000"), 0);
  assert.equal(readHudScale("[General]\nGlobalScale=1"), null);
  assert.equal(readHudScale("[HUD]\nGlobalScale=0.65"), 0.65);
  assert.equal(measureHud(Buffer.alloc(1280 * 720 * 4), 1280, 720), null);
});

test("skills stay bottom centered on wide, tall and high-DPI layouts", () => {
  for (const [w, h] of [[1280,720], [1920,1080], [3440,1440], [1600,1200], [3840,2160]]) {
    const { scale, x, y } = stageLayout(w,h);
    assert.equal(x + 960 * scale, w / 2);
    assert.equal(y + 1080 * scale, h);
    for (const size of [50,75,100,125]) {
      const slots = Array.from("QWER", skill => hudSlot(skill, { scale: size }));
      for (let i = 1; i < 4; i++) assert.ok(slots[i].x >= slots[i-1].x + slots[i-1].size);
    }
  }
});

test("skill advice recovers from an out-of-order pick and waits for complete data", () => {
  const build = { level: 3, skillPath: ["Q","W","E"] };
  assert.equal(nextSkillToLevel({ ...build, abilities: { Q: 0, W: 1, E: 1, R: 0 } }), "Q");
  assert.equal(nextSkillToLevel({ ...build, abilities: { Q: 0 } }), null);
});
