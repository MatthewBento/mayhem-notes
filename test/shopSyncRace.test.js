"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createShopSync } = require("../src/main/shopSync");
const { MAYHEM_SET_PREFIX } = require("../src/main/lcuWriter");

function delayingClient(delays = {}) {
  const client = { sets: [], writes: [] };
  client.request = async (method, url, body) => {
    if (url.endsWith("current-summoner")) return { summonerId: 42, accountId: 41 };
    if (method === "PUT") {
      const champId = Number(body?.itemSets?.find((set) => set?.associatedChampions?.[0])?.associatedChampions?.[0]) || 0;
      const wait = delays[champId] || 0;
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
      client.writes.push(champId);
      client.sets = structuredClone(body.itemSets);
    } else {
      return { itemSets: structuredClone(client.sets) };
    }
  };
  return client;
}

function buildPayload(championId, championName, itemId) {
  return {
    championId,
    championName,
    mode: "mayhem",
    items: { final: [itemId] },
  };
}

function mayhemSetsFor(client, champId) {
  return client.sets.filter(
    (set) =>
      String(set?.uid || "").startsWith(MAYHEM_SET_PREFIX) &&
      Number(set?.associatedChampions?.[0]) === champId,
  );
}

test("a delayed write for an earlier champion cannot overwrite the newer bench swap", async () => {
  const client = delayingClient({ 161: 80, 17: 5 });
  const sync = createShopSync();
  const request = client.request.bind(client);
  const velkoz = buildPayload("Velkoz", "Vel'Koz", 3115);
  const teemo = buildPayload("Teemo", "Teemo", 3115);

  const first = sync(request, velkoz, 161, "HA");
  const second = sync(request, teemo, 17, "HA");
  const [statusA, statusB] = await Promise.all([first, second]);

  assert.match(statusB, /Saved for Teemo/);
  assert.match(statusA, /Saved for Teemo/);
  assert.equal(mayhemSetsFor(client, 17).length, 1);
  assert.equal(mayhemSetsFor(client, 161).length, 0);
  assert.deepEqual(client.writes, [17]);
});

test("rapid consecutive bench swaps converge to the final champion", async () => {
  const client = delayingClient({ 161: 40, 17: 10, 222: 5 });
  const sync = createShopSync();
  const request = client.request.bind(client);

  const all = await Promise.all([
    sync(request, buildPayload("Velkoz", "Vel'Koz", 3020), 161, "HA"),
    sync(request, buildPayload("Teemo", "Teemo", 3115), 17, "HA"),
    sync(request, buildPayload("Jinx", "Jinx", 3031), 222, "HA"),
  ]);

  assert.match(all[2], /Saved for Jinx/);
  assert.equal(mayhemSetsFor(client, 222).length, 1);
  assert.equal(mayhemSetsFor(client, 161).length, 0);
  assert.equal(mayhemSetsFor(client, 17).length, 0);
  assert.deepEqual(client.writes, [222]);
});

test("clearing shop sync cancels a queued stale write", async () => {
  const client = delayingClient({ 161: 60 });
  const sync = createShopSync();
  const request = client.request.bind(client);

  const inFlight = sync(request, buildPayload("Velkoz", "Vel'Koz", 3020), 161, "HA");
  await sync(null, null);
  const status = await inFlight;

  assert.equal(client.writes.length, 0);
  assert.equal(status, "");
});
test("returning to a saved build while another PUT is in flight restores the original items", async () => {
  const client = delayingClient();
  const sync = createShopSync();
  const save = item => sync(request, buildPayload("Teemo", "Teemo", item), 17, "HA");
  let release, started;
  const gate = new Promise(resolve => { release = resolve; });
  const writing = new Promise(resolve => { started = resolve; });
  const request = async (...args) => {
    if (args[0] === "PUT" && client.writes.length === 1) {
      started();
      await gate;
    }
    return client.request(...args);
  };
  await save(3115);
  const original = structuredClone(mayhemSetsFor(client, 17)[0].blocks);
  const changed = save(3031);
  await writing;
  const restored = save(3115);
  release();
  await Promise.all([changed, restored]);
  assert.deepEqual(mayhemSetsFor(client, 17)[0].blocks, original);
  assert.equal(client.writes.length, 3);
});
