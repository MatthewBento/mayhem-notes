"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  YEARIN_CURRENT_YEAR,
  YEARIN_RECAP_YEARS,
  yearInLolProfileSlug,
  yearInLolRecapUrl,
  normalizeYearInAccount,
  resolveYearInAccount,
  parseRiotIdInput,
  normalizeRecapYear,
  accountFromRoster,
  isYearInLolUrl,
} = require("../src/shared/yearInLol");

test("builds YearIn.LoL profile slugs like OP.GG", () => {
  assert.equal(yearInLolProfileSlug("Bento Shot", "NA1"), "Bento%20Shot-NA1");
  assert.equal(yearInLolProfileSlug("", "NA1"), "");
});

test("builds recap URLs with optional region and yil query for prior years", () => {
  assert.equal(
    yearInLolRecapUrl({ gameName: "Bento Shot", tagLine: "NA1", region: "na1", year: 2026 }),
    "https://yearin.lol/profile/na/Bento%20Shot-NA1",
  );
  assert.equal(
    yearInLolRecapUrl({ gameName: "Faker", tagLine: "KR1", region: "kr", year: 2025 }),
    "https://yearin.lol/profile/kr/Faker-KR1?yil=2025",
  );
  assert.equal(yearInLolRecapUrl({ gameName: "opgg", tagLine: "7827", year: 2024 }), "https://yearin.lol/profile/opgg-7827?yil=2024");
});

test("normalizes accounts from roster and settings", () => {
  const roster = {
    waiting: false,
    region: "euw",
    blue: [{ you: true, gameName: "Test", tagLine: "EUW", riotId: "Test#EUW" }],
    red: [],
  };
  assert.deepEqual(accountFromRoster(roster), {
    gameName: "Test",
    tagLine: "EUW",
    region: "euw",
    riotId: "Test#EUW",
  });
  const resolved = resolveYearInAccount({
    settingsAccount: { gameName: "Saved", tagLine: "123", region: "na" },
    roster,
  });
  assert.equal(resolved.source, "settings");
  assert.equal(resolved.riotId, "Saved#123");
});

test("parses riot id input and recap years", () => {
  assert.deepEqual(parseRiotIdInput("My Name#TAG"), { gameName: "My Name", tagLine: "TAG", riotId: "My Name#TAG" });
  assert.equal(parseRiotIdInput("no-tag"), null);
  assert.equal(normalizeRecapYear(2025), 2025);
  assert.equal(normalizeRecapYear(1999), YEARIN_CURRENT_YEAR);
  assert.ok(YEARIN_RECAP_YEARS.includes(YEARIN_CURRENT_YEAR));
  assert.deepEqual(normalizeYearInAccount({ riotId: "A#B", region: "NA1" }), {
    gameName: "A",
    tagLine: "B",
    region: "na",
    riotId: "A#B",
  });
});

test("allows YearIn.LoL hosts for embedded navigation", () => {
  assert.equal(isYearInLolUrl("https://yearin.lol/profile/foo-bar"), true);
  assert.equal(isYearInLolUrl("https://cdn.yearin.lol/yil-2026/y/abc"), true);
  assert.equal(isYearInLolUrl("https://evil.example/"), false);
});

const {
  runRecapRequest,
  draftFromSources,
  recapsCancelEditDraft,
  recapsEmbedReady,
  recapsLoadSignature,
  shouldShowRecapsSetup,
  shouldSyncRecapsDraft,
  shouldTriggerRecapsLoad,
  recapsNativeContentVisible,
} = require("../src/shared/yearInRecapsUi");
const {
  beginMainFrameLoad,
  waitForMainFrameLoad,
  loadFailureMessage,
  ERR_ABORTED,
} = require("../src/shared/yearInLolLoad");
const fs = require("fs");
const path = require("path");

test("recaps setup stays until account is saved or session confirmed", () => {
  const settingsEmpty = { yearInLol: { gameName: "", tagLine: "", region: "" } };
  const settingsSaved = { yearInLol: { gameName: "Demo", tagLine: "NA1", region: "na" } };
  const rosterAccount = { gameName: "Live", tagLine: "NA1", region: "na", riotId: "Live#NA1" };

  assert.equal(
    shouldShowRecapsSetup({ settings: settingsEmpty, sessionConfirmed: false, editing: false }),
    true,
  );
  assert.equal(
    recapsEmbedReady({ settings: settingsEmpty, sessionConfirmed: false, editing: false }),
    false,
  );
  assert.equal(
    shouldShowRecapsSetup({ settings: settingsEmpty, sessionConfirmed: true, editing: false }),
    false,
  );
  assert.equal(
    shouldShowRecapsSetup({ settings: settingsSaved, sessionConfirmed: false, editing: false }),
    false,
  );
  assert.equal(
    shouldShowRecapsSetup({ settings: settingsSaved, sessionConfirmed: false, editing: true }),
    true,
  );

  const partialParseWouldHide = parseRiotIdInput("Demo#NA1");
  assert.ok(partialParseWouldHide);
  assert.equal(
    shouldShowRecapsSetup({ settings: settingsEmpty, sessionConfirmed: false, editing: false }),
    true,
  );

  assert.deepEqual(draftFromSources({ account: rosterAccount, settings: settingsEmpty, roster: { region: "na" } }), {
    riotInput: "Live#NA1",
    region: "na",
  });
});

test("deduplicates recap loads by saved account signature and year", () => {
  const settings = { yearInLol: { gameName: "A", tagLine: "B", region: "na" } };
  const sig2025 = recapsLoadSignature(settings, 2025);
  const sig2026 = recapsLoadSignature(settings, 2026);
  assert.notEqual(sig2025, sig2026);
  assert.equal(shouldTriggerRecapsLoad({ signature: sig2025, editing: false, embedReady: true }), true);
  assert.equal(shouldTriggerRecapsLoad({ signature: sig2025, editing: true, embedReady: true }), false);
  assert.equal(shouldTriggerRecapsLoad({ signature: "", editing: false, embedReady: true }), false);
});

test("preserves in-progress recap drafts when external state updates", () => {
  assert.equal(shouldSyncRecapsDraft({ editing: true, draftDirty: false }), false);
  assert.equal(shouldSyncRecapsDraft({ editing: false, draftDirty: true }), false);
  assert.equal(shouldSyncRecapsDraft({ editing: false, draftDirty: false }), true);
});

test("cancel edit restores saved account draft without implying a reload", () => {
  const settings = { yearInLol: { gameName: "Saved", tagLine: "NA1", region: "euw" } };
  const draft = recapsCancelEditDraft({ account: null, settings });
  assert.equal(draft.riotInput, "Saved#NA1");
  assert.equal(draft.region, "euw");
});

function mockWebContents() {
  const listeners = new Map();
  return {
    isDestroyed: () => false,
    on(event, handler) {
      const list = listeners.get(event) || [];
      list.push(handler);
      listeners.set(event, list);
    },
    removeListener(event, handler) {
      const list = listeners.get(event) || [];
      listeners.set(
        event,
        list.filter((fn) => fn !== handler),
      );
    },
    emit(event, ...args) {
      for (const handler of listeners.get(event) || []) handler(...args);
    },
  };
}

test("surfaces main-frame navigation failures instead of immediate success", async () => {
  const wc = mockWebContents();
  const states = [];
  const wait = waitForMainFrameLoad(wc, "https://yearin.lol/profile/na/Demo-NA1", (state) =>
    states.push(state),
  );
  wc.emit("did-fail-load", {}, -106, "ERR_INTERNET_DISCONNECTED", "https://yearin.lol/profile/na/Demo-NA1", true);
  const result = await wait;
  assert.equal(result.ok, false);
  assert.match(result.message, /Couldn't load recap/);
  assert.equal(states.at(-1).phase, "error");
});

test("waits for successful main-frame load before reporting ready", async () => {
  const wc = mockWebContents();
  const states = [];
  const wait = waitForMainFrameLoad(wc, "https://yearin.lol/profile/na/Demo-NA1", (state) =>
    states.push(state),
  );
  wc.emit("did-navigate", {}, "https://yearin.lol/profile/na/Demo-NA1", 200, "OK");
  wc.emit("did-finish-load");
  const result = await wait;
  assert.equal(result.ok, true);
  assert.equal(states.at(-1).phase, "ready");
});

test("load failure messages include a useful description", () => {
  assert.match(loadFailureMessage(-106, "ERR_FAILED"), /ERR_FAILED/);
  assert.match(loadFailureMessage(0, ""), /Couldn't load recap/);
});

test("App.jsx keeps recap draft state off parseRiotIdInput for embed readiness", () => {
  const appPath = path.join(__dirname, "..", "src/renderer/desktop-app/App.jsx");
  const source = fs.readFileSync(appPath, "utf8");
  const recapsBlock = source.slice(source.indexOf("function RecapsView"), source.indexOf("function SettingsView"));
  assert.match(recapsBlock, /recapsEmbedReady/);
  assert.match(recapsBlock, /shouldShowRecapsSetup/);
  assert.match(recapsBlock, /const embedReady = recapsEmbedReady\(/);
  assert.match(recapsBlock, /const showSetup = shouldShowRecapsSetup\(/);

  const saveAccountBlock = recapsBlock.match(/async function saveAccount\(\) \{[\s\S]*?\n  \}/);
  assert.ok(saveAccountBlock);
  assert.doesNotMatch(saveAccountBlock[0], /yearInLoad/);

  const chooseYearBlock = recapsBlock.match(/async function chooseYear\(nextYear\) \{[\s\S]*?\n  \}/);
  assert.ok(chooseYearBlock);
  assert.doesNotMatch(chooseYearBlock[0], /yearInLoad/);
});

test("ignores ERR_ABORTED from a superseded recap load during rapid switches", async () => {
  const wc = mockWebContents();
  const urlA = "https://yearin.lol/profile/na/Old-NA1?yil=2024";
  const urlB = "https://yearin.lol/profile/na/New-NA1?yil=2025";
  let activeGeneration = 1;
  const staleStates = [];
  const freshStates = [];

  const stale = beginMainFrameLoad(wc, urlA, {
    isActive: () => activeGeneration === 1,
    emitState: (state) => staleStates.push(state),
  });
  activeGeneration = 2;
  stale.cancel();

  const fresh = beginMainFrameLoad(wc, urlB, {
    isActive: () => activeGeneration === 2,
    emitState: (state) => freshStates.push(state),
  });

  wc.emit("did-fail-load", {}, ERR_ABORTED, "ERR_ABORTED", urlA, true);
  wc.emit("did-navigate", {}, urlB, 200, "OK");
  wc.emit("did-finish-load");

  const staleResult = await stale.promise;
  const freshResult = await fresh.promise;
  assert.equal(staleResult.cancelled, true);
  assert.equal(freshResult.ok, true);
  assert.equal(staleStates.some((s) => s && s.phase === "error"), false);
  assert.equal(freshStates.at(-1).phase, "ready");
});

test("main-frame HTTP 503 before did-finish-load settles as failure", async () => {
  const wc = mockWebContents();
  const url = "https://yearin.lol/profile/na/Demo-NA1";
  const states = [];
  const { promise } = beginMainFrameLoad(wc, url, {
    emitState: (state) => states.push(state),
  });
  wc.emit("did-navigate", {}, url, 503, "Service Unavailable");
  wc.emit("did-finish-load");
  const result = await promise;
  assert.equal(result.ok, false);
  assert.equal(result.httpStatus, 503);
  assert.equal(states.at(-1).phase, "error");
  assert.match(result.message, /HTTP 503/);
});

test("native recap embed visibility hides behind loading and error overlays", () => {
  assert.equal(
    recapsNativeContentVisible({ embedReady: true, showSetup: false, embedPhase: "loading" }),
    false,
  );
  assert.equal(
    recapsNativeContentVisible({ embedReady: true, showSetup: false, embedPhase: "error" }),
    false,
  );
  assert.equal(
    recapsNativeContentVisible({ embedReady: true, showSetup: true, embedPhase: "ready" }),
    false,
  );
  assert.equal(
    recapsNativeContentVisible({ embedReady: true, showSetup: false, embedPhase: "ready" }),
    true,
  );
});

test("RecapsView toggles native content visibility from embed phase", () => {
  const appPath = path.join(__dirname, "..", "src/renderer/desktop-app/App.jsx");
  const source = fs.readFileSync(appPath, "utf8");
  const recapsBlock = source.slice(source.indexOf("function RecapsView"), source.indexOf("function SettingsView"));
  assert.match(recapsBlock, /yearInSetContentVisible/);
  assert.match(recapsBlock, /recapsNativeContentVisible/);
});

test("yearInLolView separates tab visibility from recap content visibility", () => {
  const viewPath = path.join(__dirname, "..", "src/main/yearInLolView.js");
  const source = fs.readFileSync(viewPath, "utf8");
  assert.match(source, /setContentVisible/);
  assert.match(source, /contentVisible/);
  assert.match(source, /beginMainFrameLoad/);
  assert.match(source, /cancelActiveLoad/);
});

test("embedded recap view does not disable page scrolling via overflow hidden", () => {
  const viewPath = path.join(__dirname, "..", "src/main/yearInLolView.js");
  const source = fs.readFileSync(viewPath, "utf8");
  assert.doesNotMatch(source, /overflow:\s*hidden/i);
  assert.doesNotMatch(source, /scrollbar.*none/i);
});
test("missing or invalid HTTP status never reveals the recap", async () => {
  for (const code of [undefined, -1, 0, 404]) {
    const wc = mockWebContents();
    const wait = beginMainFrameLoad(wc, "recap");
    if (code !== undefined) wc.emit("did-navigate", {}, "recap", code);
    wc.emit("did-finish-load");
    assert.equal((await wait.promise).ok, false);
  }
});

test("failed navigation cleans up before a successful retry", async () => {
  const wc = mockWebContents();
  const states = [];
  const options = { emitState: ({ phase }) => states.push(phase) };
  const first = beginMainFrameLoad(wc, "recap", options);
  first.fail(new Error("offline"));
  assert.match((await first.promise).message, /offline/);
  const retry = beginMainFrameLoad(wc, "recap", options);
  wc.emit("did-navigate", {}, "recap", 200);
  wc.emit("did-finish-load");
  assert.equal((await retry.promise).ok, true);
  assert.deepEqual(states, ["error", "ready"]);
});

test("timeout settles once even if navigation hangs", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const wc = mockWebContents();
  const states = [];
  const wait = beginMainFrameLoad(wc, "recap", { emitState: s => states.push(s.phase) });
  t.mock.timers.tick(45000);
  assert.equal((await wait.promise).timedOut, true);
  wc.emit("did-finish-load");
  assert.deepEqual(states, ["error"]);
});

test("Retry handles rejected IPC and ignores stale completions", async () => {
  const ref = {};
  const phases = [];
  const update = phase => phases.push(phase);
  let resolve;
  const stale = runRecapRequest(ref, "old", () => new Promise(r => { resolve = r; }), update);
  await runRecapRequest(ref, "new", () => Promise.reject(new Error("IPC")), update);
  resolve({ ok: true });
  await stale;
  await runRecapRequest(ref, "new", async () => ({ ok: true }), update);
  assert.deepEqual(phases, ["loading", "loading", "error", "loading", "ready"]);
});

test("a late HTTP response cannot finish a different account's recap", async () => {
  const { EventEmitter } = require("node:events");
  const path = require.resolve("electron");
  const old = require.cache[path];
  const views = [];
  class FakeView {
    constructor() {
      this.webContents = Object.assign(new EventEmitter(), {
        setUserAgent() {}, setWindowOpenHandler() {}, isDestroyed: () => false,
        close() {}, loadURL: async () => {}, insertCSS: async () => {},
      });
      views.push(this.webContents);
    }
    setBounds() {}
  }
  require.cache[path] = { exports: { WebContentsView: FakeView } };
  const file = require.resolve("../src/main/yearInLolView");
  try {
    const controller = require(file).createYearInLolView(() => null);
    const a = controller.loadRecap({ gameName: "First", tagLine: "NA1" });
    const b = controller.loadRecap({ gameName: "Second", tagLine: "NA1" });
    assert.equal((await a).cancelled, true);
    views[0].emit("did-navigate", {}, "first", 200);
    views[0].emit("did-finish-load");
    views[1].emit("did-navigate", {}, "second", 503);
    assert.equal((await b).httpStatus, 503);
    controller.destroy();
  } finally {
    delete require.cache[file];
    if (old) require.cache[path] = old;
    else delete require.cache[path];
  }
});

test("403 stays an error with a browser fallback and does not run year selection", async () => {
  const wc = mockWebContents();
  let checked = false;
  const wait = beginMainFrameLoad(wc, "recap", { verifyYear: () => { checked = true; } });
  wc.emit("did-navigate", {}, "recap", 403);
  wc.emit("did-finish-load");
  const result = await wait.promise;
  assert.equal(result.ok, false);
  assert.equal(result.httpStatus, 403);
  assert.match(result.message, /403.*browser/);
  assert.equal(checked, false);
});

test("a 200 response cannot reveal an unconfirmed year", async () => {
  const wc = mockWebContents();
  const wait = beginMainFrameLoad(wc, "recap", { verifyYear: async () => false });
  wc.emit("did-navigate", {}, "recap", 200);
  wc.emit("did-finish-load");
  assert.match((await wait.promise).message, /confirm.*year/);
});

test("a year link replacing the page must pass checks for the new document", async () => {
  const wc = mockWebContents();
  let resolveFirst;
  let calls = 0;
  const wait = beginMainFrameLoad(wc, "recap", {
    verifyYear: () => ++calls === 1 ? new Promise(resolve => { resolveFirst = resolve; }) : false,
  });
  wc.emit("did-navigate", {}, "recap", 200);
  wc.emit("did-finish-load");
  wc.emit("did-navigate", {}, "other", 200);
  resolveFirst(true);
  wc.emit("did-finish-load");
  assert.equal((await wait.promise).ok, false);
});

test("reload revalidates the requested profile and picks each year even if the site defaults to 2026", async () => {
  const vm = require("node:vm");
  const electron = require.resolve("electron");
  const old = require.cache[electron];
  const file = require.resolve("../src/main/yearInLolView");
  const requests = [];
  let selected;
  let ignoreClick = false;
  let headings = [];
  class FakeView {
    constructor() {
      const wc = mockWebContents();
      this.webContents = Object.assign(wc, {
        setWindowOpenHandler() {}, close() {}, insertCSS: async () => {},
        getURL: () => "https://yearin.lol/",
        async loadURL(url, options) {
          requests.push({ url, options });
          selected = 2026;
          wc.emit("did-navigate", {}, wc.getURL(), 200);
          wc.emit("did-finish-load");
        },
        executeJavaScriptInIsolatedWorld(world, [{ code }]) {
          const controls = YEARIN_RECAP_YEARS.map(year => ({
            textContent: String(year),
            getClientRects: () => [{}],
            matches: () => year === selected,
            click() { if (!ignoreClick) selected = year; },
          }));
          return vm.runInNewContext(code, {
            location: { origin: "https://yearin.lol" },
            document: { querySelectorAll(selector) {
              if (selector.includes("button")) return controls;
              return selector.includes("h1") ? headings : [];
            } },
            setTimeout: callback => callback(),
          });
        },
      });
    }
    setBounds() {}
  }
  require.cache[electron] = { exports: { WebContentsView: FakeView } };
  try {
    const controller = require(file).createYearInLolView(() => null);
    const account = { gameName: "Test", tagLine: "NA1", region: "na" };
    for (const year of YEARIN_RECAP_YEARS) {
      assert.equal((await controller.loadRecap(account, year)).ok, true);
      assert.equal(selected, year);
    }
    assert.equal((await controller.reload()).ok, true);
    assert.equal(selected, 2021);
    assert.equal(requests.at(-1).url, yearInLolRecapUrl({ ...account, year: 2021 }));
    assert.match(requests.at(-1).options.extraHeaders, /no-cache/);
    ignoreClick = true;
    assert.equal((await controller.loadRecap(account, 2024)).ok, false);
    ignoreClick = false;
    headings = [{ textContent: "2026 recap", getClientRects: () => [{}] }];
    assert.equal((await controller.loadRecap(account, 2024)).ok, false);
    controller.destroy();
  } finally {
    delete require.cache[file];
    if (old) require.cache[electron] = old;
    else delete require.cache[electron];
  }
});
