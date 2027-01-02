const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createPresence, createFriends } = require("../src/main/friends");

function fixture() {
  const calls = [];
  let saved;
  const presence = createPresence();
  let rows = [];
  const run = createFriends({
    presence,
    store: { load: () => saved, save: value => { saved = value; } },
    post: async (route, body) => {
      calls.push({ route, body });
      if (route.endsWith("verify")) return { access_token: "test-access", refresh_token: "test-refresh", expires_in: 3600 };
      if (body.p_action === "once") rows = [{ id: body.p_id, incoming: true, status: "once" }];
      if (["revoke", "stop"].includes(body.p_action)) rows = [];
      return { username: "Example", rows };
    },
  });
  return { run, calls, presence, saved: () => saved };
}

const live = { inGame: true, gameTime: 42, championName: "Lux", isMayhem: true, gold: 900, players: ["private"] };

test("expired session preserves a failed stop across restart and email sign-in", async t => {
  let saved = { token: "expired", paused: ["all"] };
  const store = { load: () => saved, save(value) { saved = value; } };
  t.mock.method(global, "fetch", async () => ({ status: 400, json: async () => ({}) }));
  const expired = createFriends({ store, presence: createPresence() });
  assert.match((await expired()).error, /expired/);
  assert.deepEqual(saved, { token: null, paused: ["all"] });

  const calls = [];
  const restored = createFriends({
    store, presence: createPresence(),
    post: async (route, body) => {
      if (route.endsWith("verify")) return { access_token: "access", refresh_token: "new", expires_in: 3600 };
      if (body.p_action) calls.push(body);
      return { username: "Example", rows: [{ id: "a", incoming: true, status: "ongoing" }] };
    },
  });
  await restored("email", "example@example.invalid");
  assert.match((await restored("verify", "123456")).error, /paused/);
  await restored();
  assert.deepEqual(calls, [{ p_action: "sync" }, { p_action: "sync" }]);
});

test("a failed first sync keeps sign-out available without prompting for another login", async () => {
  const run = createFriends({
    store: { load: () => ({ token: "mock" }), save() {} },
    presence: createPresence(),
    post: async (route, body) => {
      if (route.includes("/token")) return { access_token: "access", refresh_token: "new", expires_in: 3600 };
      if (body.p_action === "sync") throw Error("offline");
      return { username: "Example", rows: [] };
    },
  });
  const failed = await run();
  assert.equal(failed.signedIn, true);
  assert.equal(failed.awaitingSync, true);
  assert.equal((await run("logout")).signedIn, false);
});

test("only sends minimal status after explicit consent and stops on revoke", async () => {
  const { run, calls, presence, saved } = fixture();
  presence.observe({ live, gameId: "123" });
  assert.equal((await run()).signedIn, false);
  assert.equal(calls.length, 0);
  await run("email", "example@example.invalid");
  const signedIn = await run("verify", "123456");
  assert.deepEqual(saved(), { token: "test-refresh", paused: [] });
  assert.doesNotMatch(JSON.stringify(signedIn), /test-refresh|test-access/);
  assert.deepEqual(calls.at(-1).body, { p_action: "sync" });
  await run("send", "  Friend_1 ");
  assert.deepEqual(calls.at(-1).body, { p_action: "send", p_username: "Friend_1" });
  await run("once", "request");
  const status = calls.at(-1).body.p_presence;
  assert.ok(status.key && status.key !== "123");
  assert.deepEqual(status, { key: status.key, champion: "Lux", queue: "ARAM Mayhem" });
  await run();
  assert.deepEqual(calls.at(-1).body.p_presence, status);
  await Promise.all([run("revoke", "request"), run()]);
  assert.deepEqual(calls.at(-1).body, { p_action: "sync" });
  await run("logout");
  assert.deepEqual(calls.at(-1).body, { p_action: "stop" });
  assert.equal(saved(), null);
});

test("an unconfirmed revocation pauses publication until access is removed", async () => {
  const calls = [];
  let saved = { token: "mock" };
  let removed = false;
  const restart = () => createFriends({
    store: { load: () => saved, save(value) { saved = value; } },
    presence: { read: () => ({ champion: "Lux" }) },
    post: async (route, body) => {
      if (route.includes("/token")) return { access_token: "mock", refresh_token: "updated", expires_in: 3600 };
      calls.push(body);
      if (body.p_action === "revoke") throw Error("offline");
      const rows = [{ id: "b", incoming: true, status: "ongoing" }];
      if (!removed) rows.push({ id: "a", incoming: true, status: "ongoing" });
      return { username: "Example", rows };
    },
  });
  const run = restart();
  await run();
  await run("revoke", "a");
  assert.match((await run()).error, /paused/);
  const restored = restart();
  assert.match((await restored()).error, /paused/);
  await restored();
  removed = true;
  assert.equal((await restored()).error, undefined);
  assert.ok(calls.every(call => !call.p_presence));
  assert.deepEqual(saved.paused, []);
  await restored();
  assert.equal(calls.at(-1).p_presence.champion, "Lux");
});

test("failed sign-out pauses even grants missing from the previous snapshot", async () => {
  let saved = { token: "mock" };
  let failed = false;
  const run = createFriends({
    store: { load: () => saved, save(value) { saved = value; } },
    presence: createPresence(),
    post: async (route, body) => {
      if (route.includes("/token")) return { access_token: "mock", refresh_token: "updated", expires_in: 3600 };
      if (body.p_action === "stop" && !failed) {
        failed = true;
        throw Error("offline");
      }
      assert.equal(body.p_presence, undefined);
      const rows = failed && body.p_action === "sync" ? [{ id: "new", incoming: true, status: "ongoing" }] : [];
      return { username: "Example", rows };
    },
  });
  await run();
  assert.equal((await run("logout")).signedIn, true);
  assert.deepEqual(saved.paused, ["all"]);
  assert.match((await run()).error, /paused/);
  assert.equal((await run("logout")).signedIn, false);
  assert.equal(saved, null);
});

test("one-game keys survive late IDs and rotate on match boundaries or game clock reset", () => {
  const presence = createPresence();
  presence.observe({ live, gameId: "pending" });
  const first = presence.read().key;
  presence.observe({ live, gameId: "321" });
  assert.equal(presence.read().key, first);
  presence.observe({ live, gameId: "322" });
  const second = presence.read().key;
  assert.notEqual(first, second);
  presence.observe({ live: { ...live, gameTime: 1 } });
  assert.notEqual(second, presence.read().key);
  presence.observe({ live: { inGame: false } });
  assert.deepEqual(presence.read(), {});
});

test("restoring a session refreshes once and hides stale status on connection errors", async () => {
  let refreshes = 0;
  const run = createFriends({
    store: { load: () => ({ token: "mock" }), save() {} },
    presence: createPresence(),
    post: async (route, body) => {
      if (route.includes("/token")) {
        refreshes++;
        return { access_token: "mock", refresh_token: "updated", expires_in: 3600 };
      }
      if (body.p_action === "cancel") throw Error("sensitive details");
      return { username: "Example", rows: [{ incoming: false, status: "ongoing", live: { inGame: true } }] };
    },
  });
  const [initial, failed] = await Promise.all([run(), run("cancel", "request")]);
  assert.equal(refreshes, 1);
  assert.equal(initial.rows[0].live.inGame, true);
  assert.equal(failed.rows[0].live, null);
  assert.doesNotMatch(failed.error, /sensitive/);
});

test("email OTP exposes pendingEmail and maps 429 rate limit cleanly", async t => {
  const store = { load: () => null, save() {} };
  let status = 200;
  t.mock.method(global, "fetch", async () => ({
    ok: status < 400,
    status,
    text: async () => JSON.stringify({}),
  }));
  const run = createFriends({ store, presence: createPresence() });
  const sent = await run("email", "player@example.com");
  assert.equal(sent.codeSent, true);
  assert.equal(sent.pendingEmail, "player@example.com");
  status = 429;
  const limited = await run("email", "player@example.com");
  assert.match(limited.error, /Too many email requests/);
});
