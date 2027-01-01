const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readOwnedSkins } = require("../src/main/ownedSkins");

const account = { summonerId: 42, puuid: "fixture" };
const current = "/lol-summoner/v1/current-summoner";
const inventory = "/lol-champions/v1/inventories/42/skins-minimal";
const skin = (id, owned) => ({ id, ownership: { owned } });

function client(...responses) {
  const calls = [];
  const open = async () => ({
    request: async (...args) => {
      calls.push(args);
      const value = responses.shift();
      if (value instanceof Error) throw value;
      return value;
    },
  });
  return { calls, read: (connected = () => true) => readOwnedSkins(open, connected) };
}

test("disconnected or unverified clients cannot read inventory", async () => {
  let opened = false;
  const result = await readOwnedSkins(() => { opened = true; }, () => false);
  assert.equal(opened, false);
  assert.equal(result.status, "disconnected");
  for (const data of [null, {}, { summonerId: 42 }, { ...account, summonerId: true },
    { ...account, summonerId: -1 }, new Error()]) {
    const api = client(data);
    assert.deepEqual(await api.read(), { status: "unverified" });
    assert.deepEqual(api.calls, [["GET", current]]);
  }
});

test("only owned non-classic skin IDs cross the bridge after verification", async () => {
  const api = client(account, [skin(103000, true), skin(103001, true),
    skin(103002, false), { ...skin(103003, true), isBase: true }], account);
  assert.deepEqual(await api.read(), { status: "ready", ids: [103001] });
  assert.deepEqual(api.calls, [["GET", current], ["GET", inventory], ["GET", current]]);
});

test("account changes and disconnects discard pending results", async () => {
  const rows = [skin(103001, true)];
  const changed = client(account, rows, { ...account, puuid: "other" });
  assert.deepEqual(await changed.read(), { status: "unverified" });
  const lost = client(account, rows, account);
  assert.deepEqual(await lost.read(() => lost.calls.length < 2), { status: "disconnected" });
  assert.deepEqual(lost.calls, [["GET", current], ["GET", inventory]]);
});

test("failed and malformed inventories are distinct from zero owned skins", async () => {
  for (const data of [new Error("private response"), null, {}, [{ id: 103001 }], [skin(103001, "false")]]) {
    assert.deepEqual(await client(account, data).read(), { status: "unavailable" });
  }
  assert.deepEqual(await client(account, [], account).read(), { status: "ready", ids: [] });
});

test("owned filter narrows champions and skins while preserving full catalog and chroma previews", async () => {
  const { filterOwned } = await import("../src/renderer/desktop-app/catalog.mjs");
  const champions = [{ id: 1 }, { id: 103 }];
  const skins = [{ id: 103000 }, { id: 103001, chromas: [{ id: 103052 }] }];
  const ids = [103001, 103002];
  assert.equal(filterOwned(champions, 0, null), champions);
  assert.equal(filterOwned(skins, 103, null), skins);
  assert.deepEqual(filterOwned(champions, 0, ids), [champions[1]]);
  assert.deepEqual(filterOwned(skins, 103, ids), [skins[1]]);
  assert.deepEqual(filterOwned(skins, 103, []), []);
});
