"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  addItemSet,
  buildItemSet,
  mergeItemSets,
  MAYHEM_SET_PREFIX,
  ITEM_SETS_PUT_BYTE_BUDGET,
  itemSetsPutByteLength,
  isMayhemItemSet,
} = require("../src/main/lcuWriter");
const { createShopSync } = require("../src/main/shopSync");
const { createLiveMatch } = require("../src/main/liveMatch");

function summonerClient(initialSets = []) {
  let sets = structuredClone(initialSets);
  const client = { puts: [], gets: 0 };
  client.request = async (method, url, body) => {
    if (url.endsWith("current-summoner")) return { summonerId: 99, accountId: 88 };
    if (method === "PUT") {
      client.puts.push({
        bytes: Buffer.byteLength(JSON.stringify(body), "utf8"),
        itemSets: structuredClone(body.itemSets),
      });
      sets = structuredClone(body.itemSets);
      return;
    }
    client.gets += 1;
    return { itemSets: structuredClone(sets) };
  };
  return client;
}

function fatMayhemSet(champId, slug, pad = 2200) {
  const filler = "x".repeat(pad);
  return buildItemSet({
    champId,
    buildSlug: slug,
    buildName: filler,
    title: `MN: ${filler}`,
    map: "HA",
    items: { final: [3031, 3089, 3157, 3135, 3020, 3116], situational: [3072, 3102] },
  });
}

function userSet(uid, title = "User build") {
  return {
    uid,
    title,
    type: "custom",
    map: "any",
    mode: "any",
    associatedChampions: [],
    associatedMaps: [],
    sortrank: 0,
    startedFrom: "blank",
    preferredItemSlots: [],
    blocks: [{ type: "Final Build", items: [{ id: "1001", count: 1 }] }],
  };
}

test("mergeItemSets with replaceMayhem drops other champions' Mayhem sets but keeps user sets", () => {
  const existing = [
    userSet("my-aram-page"),
    fatMayhemSet(17, "standard"),
    fatMayhemSet(161, "standard"),
    userSet("preset-adc"),
  ];
  const incoming = [fatMayhemSet(222, "standard")];
  const merged = mergeItemSets(existing, incoming, { replaceMayhem: true });
  assert.ok(merged.some((set) => set.uid === "my-aram-page"));
  assert.ok(merged.some((set) => set.uid === "preset-adc"));
  assert.ok(merged.some((set) => set.uid === "mayhem-notes-222-standard"));
  assert.equal(merged.filter(isMayhemItemSet).length, 1);
});

test("syncShop replaceMayhem self-heals bloated ItemSets.json on first PUT", async () => {
  const stale = [];
  for (let champId = 1; champId <= 28; champId += 1) {
    stale.push(fatMayhemSet(champId, `build-${champId}`));
  }
  stale.push(userSet("kept-user-set"));
  const client = summonerClient(stale);
  assert.ok(itemSetsPutByteLength({ accountId: 88 }, stale) > 62 * 1024);

  const sync = createShopSync();
  const build = {
    championId: "Jinx",
    championName: "Jinx",
    mode: "mayhem",
    builds: [{ slug: "standard", name: "Standard", items: { final: [3031] } }],
  };
  const status = await sync(client.request, build, 222, "HA");
  assert.match(status, /Saved for Jinx/);
  assert.equal(client.puts.length, 1);
  assert.ok(client.puts[0].bytes < ITEM_SETS_PUT_BYTE_BUDGET);
  const saved = client.puts[0].itemSets;
  assert.ok(saved.some((set) => set.uid === "kept-user-set"));
  assert.equal(saved.filter(isMayhemItemSet).length, 1);
  assert.ok(saved.some((set) => set.uid === "mayhem-notes-222-standard"));
});

test("manual addItemSet prunes oldest Mayhem sets to fit byte budget", async () => {
  const stale = [];
  for (let champId = 1; champId <= 20; champId += 1) {
    stale.push(fatMayhemSet(champId, `old-${champId}`));
  }
  stale.push(userSet("manual-user-keep"));
  const client = summonerClient(stale);
  const next = fatMayhemSet(63, "manual-add");
  const result = await addItemSet(client.request, { itemSet: next, champId: 63 });
  assert.equal(result.ok, true);
  assert.equal(client.puts.length, 1);
  assert.ok(client.puts[0].bytes <= ITEM_SETS_PUT_BYTE_BUDGET);
  const saved = client.puts[0].itemSets;
  assert.ok(saved.some((set) => set.uid === "manual-user-keep"));
  assert.ok(saved.some((set) => set.uid === next.uid));
  const mayhemCount = saved.filter(isMayhemItemSet).length;
  assert.ok(mayhemCount >= 1 && mayhemCount < stale.filter(isMayhemItemSet).length);
});

test("manual imports respect the UTF-8 limit without dropping personal or requested sets", async () => {
  const incoming = [fatMayhemSet(17, "a"), fatMayhemSet(17, "b")];
  const personal = userSet("mine", "界".repeat(19000));
  const remaining = 64 * 1024 - itemSetsPutByteLength({ accountId: 88 }, [personal, ...incoming]);
  personal.title += "x".repeat(remaining);
  const client = summonerClient([personal, fatMayhemSet(22, "stale")]);
  assert.equal((await addItemSet(client.request, { itemSets: incoming })).ok, true);
  assert.equal(client.puts[0].bytes, 64 * 1024);
  assert.deepEqual(client.puts[0].itemSets, [personal, ...incoming]);

  personal.title += "x";
  const full = summonerClient([personal, fatMayhemSet(22, "stale")]);
  const result = await addItemSet(full.request, { itemSets: incoming });
  assert.equal(result.ok, false);
  assert.equal(result.tooLarge, true);
  assert.equal(full.puts.length, 0);
});

test("automatic sync waits for the selected build even when another choice has items", async () => {
  const client = summonerClient([fatMayhemSet(17, "chosen")]);
  const sync = createShopSync();
  const save = (final) => sync(client.request, {
    selectedBuildSlug: "chosen",
    builds: [
      { slug: "other", items: { final: [3031] } },
      { slug: "chosen", items: { final } },
    ],
  }, 17, "HA");

  assert.match(await save([]), /Waiting for item data/);
  assert.equal(client.puts.length, 0);
  assert.match(await save([3115]), /Saved/);
  assert.equal(client.puts.length, 1);
  const chosen = client.puts[0].itemSets.find(set => set.uid === "mayhem-notes-17-chosen");
  assert.equal(chosen.blocks[0].items[0].id, "3115");
});

test("automatic sync saves only the selected build when the full list cannot fit", async () => {
  const personal = userSet("mine", "x".repeat(60 * 1024));
  const client = summonerClient([personal, fatMayhemSet(22, "stale")]);
  const sync = createShopSync();
  const builds = ["a", "b", "c"].map((slug) => ({
    slug, name: slug, items: { final: [3031], situational: Array.from({ length: 80 }, (_, i) => 1000 + i) },
  }));
  const save = (selectedBuildSlug) => sync(client.request, { builds, selectedBuildSlug }, 17, "HA");
  assert.match(await save("b"), /Only the selected build/);
  await save("b");
  await save("a");
  assert.equal(client.puts.length, 2);
  for (const [i, slug] of ["b", "a"].entries()) {
    const put = client.puts[i];
    assert.ok(put.bytes <= 64 * 1024);
    assert.deepEqual(put.itemSets[0], personal);
    assert.deepEqual(put.itemSets.slice(1).map((set) => set.uid), ["mayhem-notes-17-" + slug]);
  }
});

test("oversized sync pauses beyond the retry interval and recovers after reset", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const full = summonerClient([userSet("mine", "x".repeat(64 * 1024))]);
  const sync = createShopSync();
  const build = { items: { final: [3031] } };
  const status = await sync(full.request, build, 17, "HA");
  assert.match(status, /Remove unused sets/);
  assert.doesNotMatch(status, /Retrying/);
  t.mock.timers.tick(60000);
  assert.match(await sync(full.request, build, 0, "HA"), /Waiting for League/);
  assert.match(await sync(full.request, {}, 17, "HA"), /Waiting for item data/);
  assert.equal(await sync(full.request, build, 17, "HA"), status);
  assert.equal(full.gets, 1);
  assert.equal(full.puts.length, 0);
  await sync(null, null);
  const smaller = summonerClient();
  assert.match(await sync(smaller.request, build, 17, "HA"), /Saved/);
  assert.equal(smaller.puts.length, 1);
});

test("League HTTP 413 pauses sync while transient errors still retry", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const client = summonerClient();
  const sync = createShopSync();
  let attempts = 0;
  const request = async (method, url, body) => {
    if (method === "PUT" && ++attempts <= 2) {
      throw Object.assign(new Error("LCU error"), { statusCode: attempts === 1 ? 413 : 503 });
    }
    return client.request(method, url, body);
  };
  const save = (id) => sync(request, { items: { final: [id] } }, 17, "HA");
  assert.match(await save(3031), /too large/);
  t.mock.timers.tick(16000);
  await save(3031);
  assert.equal(attempts, 1);
  assert.match(await save(3115), /Retrying/);
  t.mock.timers.tick(16000);
  assert.match(await save(3115), /Saved/);
  assert.equal(attempts, 3);
});

test("addItemSet skips PUT when unchanged and replaceMayhem false", async () => {
  const set = fatMayhemSet(17, "standard");
  const client = summonerClient([set, userSet("mine")]);
  const again = await addItemSet(client.request, { itemSet: set, champId: 17 });
  assert.equal(again.ok, true);
  assert.equal(client.puts.length, 0);
});

test("addItemSet PUTs when stale Mayhem sets remain but incoming matches uid", async () => {
  const current = [fatMayhemSet(17, "standard"), fatMayhemSet(161, "other"), userSet("mine")];
  const client = summonerClient(current);
  const incoming = fatMayhemSet(17, "standard");
  const result = await addItemSet(client.request, {
    itemSet: incoming,
    champId: 17,
    replaceMayhem: true,
  });
  assert.equal(result.ok, true);
  assert.equal(client.puts.length, 1);
  const mayhem = client.puts[0].itemSets.filter(isMayhemItemSet);
  assert.equal(mayhem.length, 1);
  assert.equal(mayhem[0].uid, "mayhem-notes-17-standard");
});

test("ChampSelect to InGame for the same champion does not cancel in-flight shop sync", { timeout: 5000 }, async () => {
  let phase = "ChampSelect";
  let shopCancels = 0;
  let releasePut;
  const putGate = new Promise((resolve) => {
    releasePut = resolve;
  });
  let putStarted;
  const putStartedPromise = new Promise((resolve) => {
    putStarted = resolve;
  });

  const shopWrites = [];
  const injectedSync = createShopSync();
  const original = injectedSync;
  const trackingSync = (_clientRequest, build, champId, map, userDataDir) => {
    if (!build) {
      shopCancels += 1;
      return original(null, null);
    }
    const wrapped = async (...args) => {
      if (args[0] === "PUT" && shopWrites.length === 0) {
        putStarted();
        await putGate;
      }
      return request(...args);
    };
    return original(wrapped, build, champId, map, userDataDir);
  };

  const sets = [];
  const request = async (method, url, body) => {
    if (url.endsWith("current-summoner")) return { summonerId: 1, accountId: 1 };
    if (method === "PUT") {
      shopWrites.push(body.itemSets.length);
      sets.splice(0, sets.length, ...body.itemSets);
      return;
    }
    return { itemSets: structuredClone(sets) };
  };

  const match = createLiveMatch({
    createShopSync: () => trackingSync,
    getSettings: () => ({ autoAddItemSets: true }),
    catalog: { champions: [{ championId: "Teemo", name: { en: "Teemo" }, numericId: 17 }] },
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
          teamOne: [{ championId: 17, puuid: "p-me", summonerName: "TeemoMain" }],
          teamTwo: [],
        },
      };
    },
    readChampSelect: async () => {
      if (phase !== "ChampSelect") throw new Error("closed");
      return {
        localPlayerCellId: 0,
        queueId: 2400,
        actions: [],
        myTeam: [{ cellId: 0, championId: 17, puuid: "p-me", gameName: "TeemoMain", tagLine: "NA1" }],
        theirTeam: [],
      };
    },
    getFunIndex: () => ({
      champions: [{ championId: "Teemo", name: "Teemo", buildIds: ["t1"] }],
      byId: {
        t1: {
          id: "t1",
          championId: "Teemo",
          champion: "Teemo",
          title: "AP Teemo",
          items: ["Rabadon's Deathcap"],
          whyItWorks: "test",
          sourceLabel: "test",
          sourceUrl: "https://example.com/",
        },
      },
    }),
    getItemsByName: () => ({
      "rabadon's deathcap": { gameItemId: 3089 },
    }),
    getChampionPage: () => null,

  });

  await match.poll();
  await putStartedPromise;
  const cancelsAfterSelect = shopCancels;
  phase = "GameStart";
  await match.poll();
  assert.equal(
    shopCancels,
    cancelsAfterSelect,
    "resetMatch must not clear shop sync for same champion",
  );
  releasePut();
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.ok(shopWrites.length >= 1, "shop PUT should complete after phase transition");
});
