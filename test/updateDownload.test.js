"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const https = require("node:https");
const { Readable, Writable } = require("node:stream");
const { updateActivity, updateBannerCopy } = require("../src/shared/updates");
const { CHANNEL_MANIFEST_URL } = require("../src/shared/channelManifest");
const portableCheck = require("../src/main/portableCheck");

test("portable update banner hides actions while checking the download", () => {
  const copy = updateBannerCopy({
    available: true, kind: "portable", status: "downloading", message: "Testing update",
  });
  assert.equal(copy.action, "");
  assert.equal(copy.detail, "Testing update");
});

function mockUpdater(t, isPackaged = false) {
  const electron = require.resolve("electron");
  const previous = require.cache[electron];
  require.cache[electron] = {
    exports: {
      app: {
        isPackaged,
        getVersion: () => "1.0.0",
        getPath: () => "mock-user-data",
      },
      shell: { openExternal: async () => {} },
    },
  };
  t.after(() => {
    if (previous) require.cache[electron] = previous;
    else delete require.cache[electron];
    delete require.cache[require.resolve("../src/main/updater")];
  });
  const { createUpdater } = require("../src/main/updater");
  let version = "1.1.0";
  const urls = [];
  const channel = {
    schema: 1,
    version: "1.0.0",
    build: 0,
    commit: "b".repeat(40),
    builtAt: "2026-01-01T00:00:00.000Z",
    runtimeFingerprint: "d".repeat(64),
    portable: {
      name: "MayhemNotes-Portable-1.0.0.exe",
      url: "https://example.invalid/start",
      size: 6,
      sha256: "9a3a45d01531a20e89ac6ae10b0b0beb0492acd7216a368aa062d1a5fecaf9cd",
    },
    bundle: {
      name: "MayhemNotes-bundle-abc1234.zip",
      url: "https://example.invalid/bundle",
      size: 3,
      sha256: "f".repeat(64),
    },
  };
  t.mock.method(https, "get", (url, options, receive) => {
    const pathname = new URL(url).pathname;
    urls.push(pathname);
    const release = {
      tag_name: version,
      assets: ["Setup", "Portable"].map(kind => ({
        name: `MayhemNotes-${kind}-${version.replace(/^v/i, "")}.exe`, browser_download_url: "https://example.invalid/start",
      })),
    };
    let body = pathname === "/file" ? "binary" : JSON.stringify(release);
    if (url === CHANNEL_MANIFEST_URL || pathname.endsWith("/manifest.json")) body = JSON.stringify(channel);
    const response = Readable.from([Buffer.from(body)]);
    response.statusCode = pathname === "/start" ? 302 : 200;
    response.headers = { location: "/file" };
    receive(response);
    return { on() {}, setTimeout() {} };
  });
  return { createUpdater, channel, urls, setRelease: value => { version = value; } };
}

test("release fallback respects the running bundle and still offers newer updates", async t => {
  const { createUpdater, channel, urls, setRelease } = mockUpdater(t);
  const codeChannel = require("../src/main/codeChannel");
  channel.version = "0.6.9";
  channel.build = 5;
  t.mock.method(codeChannel, "runningBuildRecord", () => ({ version: "0.6.9", build: 5, commit: channel.commit }));
  t.mock.method(codeChannel, "packagedRuntimeFingerprint", () => channel.runtimeFingerprint);
  const updater = createUpdater({ currentVersion: "0.6.8" });
  setRelease("v0.6.9");
  const current = await updater.check();
  assert.equal(current.status, "idle");
  assert.equal(current.available, false);
  assert.equal(current.currentVersion, "0.6.9");

  setRelease("v0.6.10");
  const newer = await updater.check();
  assert.equal(newer.available, true);
  assert.equal(newer.latestVersion, "0.6.10");
  assert.equal(newer.updateMode, "full");
  assert.equal(newer.assetName, "MayhemNotes-Portable-0.6.10.exe");

  channel.build = 6;
  const nextBuild = await updater.check();
  assert.equal(nextBuild.available, true);
  assert.equal(nextBuild.latestBuild, 6);
  assert.equal(nextBuild.updateMode, "bundle");
  assert.equal(urls.filter(url => url.endsWith("/releases/latest")).length, 2);
});

test("update redirects open one destination, serialize installs and recover from write errors", async t => {
  const { createUpdater, channel, urls } = mockUpdater(t);
  const realMkdirSync = fs.mkdirSync.bind(fs);
  t.mock.method(fs, "mkdirSync", (...args) => realMkdirSync(...args));
  const probe = t.mock.method(portableCheck, "probe", async () => true);
  let fail = true;
  const writes = t.mock.method(fs, "createWriteStream", (dest) => {
    assert.equal(urls.at(-1), "/file");
    const chunks = [];
    return new Writable({
      write(chunk, encoding, done) {
        if (fail) return done(new Error("disk full"));
        chunks.push(chunk);
        done();
      },
      final(done) {
        if (!fail) fs.writeFileSync(dest, Buffer.concat(chunks));
        done();
      },
    });
  });
  channel.version = "1.1.0";
  channel.build = 2;
  channel.portable.name = "MayhemNotes-Portable-1.1.0.exe";
  channel.setup = {
    name: "MayhemNotes-Setup-1.1.0.exe",
    url: "https://example.invalid/setup",
    size: 10,
    sha256: "e".repeat(64),
  };
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "mayhem-updater-"));
  t.after(() => fs.rmSync(userDataDir, { recursive: true, force: true }));
  const updater = createUpdater({ currentVersion: "1.0.0", userDataDir });
  await updater.check();
  const pending = updater.downloadAndInstall();
  assert.equal((await updater.downloadAndInstall()).status, "downloading");
  assert.equal((await updater.check()).status, "downloading");
  assert.equal((await pending).message, "disk full");
  assert.equal(writes.mock.callCount(), 1);
  assert.equal(probe.mock.callCount(), 0);
  fail = false;
  const installed = await updater.downloadAndInstall();
  assert.equal(installed.status, "downloaded");
  assert.equal(path.basename(installed.localFile), channel.portable.name);
  assert.equal(probe.mock.callCount(), 1);
  assert.equal((await updater.check()).localFile, installed.localFile);
  channel.version = "1.2.0";
  channel.build = 3;
  assert.equal((await updater.check()).localFile, "");
});

test("bundle update banner hides the commit", () => {
  const copy = updateBannerCopy({
    available: true,
    latestVersion: "0.6.8",
    shortCommit: "abc1234",
    updateMode: "bundle",
    kind: "portable",
  });
  assert.match(copy.action, /Download update/);
  assert.equal(copy.title, "Mayhem Notes 0.6.8 is available");
});

test("only active League phases defer installation and downloads remain available", () => {
  const offer = { available: true, kind: "portable", latestVersion: "0.6.10" };
  assert.equal(updateActivity(true, ""), "a match");
  for (const phase of ["ChampSelect", "GameStart", "InProgress", "Reconnect"]) {
    const activity = updateActivity(false, phase);
    const copy = updateBannerCopy({ ...offer, activity });
    assert.equal(copy.action, "Download update");
    assert.match(copy.detail, phase === "ChampSelect" ? /champion select/ : /match/);
    assert.equal(updateBannerCopy({ ...offer, activity, status: "downloaded" }).action, "");
  }
  for (const phase of ["", "Lobby", "None", "EndOfGame"]) {
    const activity = updateActivity(false, phase);
    const copy = updateBannerCopy({ ...offer, activity, status: "downloaded" });
    assert.equal(copy.action, "Switch now");
    assert.doesNotMatch(copy.detail, /paused/);
  }
});

test("a deferred bundle restarts once idle without downloading again", async t => {
  const { createUpdater, channel } = mockUpdater(t);
  const codeChannel = require("../src/main/codeChannel");
  channel.build = 2;
  t.mock.method(codeChannel, "runningBuildRecord", () => ({ version: channel.version, build: 1 }));
  t.mock.method(codeChannel, "packagedRuntimeFingerprint", () => channel.runtimeFingerprint);
  let busy = true;
  const stage = t.mock.method(codeChannel, "stageBundle", async () => { busy = false; });
  const restart = t.mock.method(codeChannel, "relaunchApp", () => {});
  const updater = createUpdater({ busy: () => busy });
  await updater.check();
  assert.equal((await updater.downloadAndInstall()).status, "downloaded");
  assert.equal(restart.mock.callCount(), 0, "ending a match during download must not trigger a restart");
  busy = true;
  assert.equal((await updater.check()).status, "downloaded");
  await updater.downloadAndInstall();
  assert.equal(restart.mock.callCount(), 0);
  busy = false;
  await updater.downloadAndInstall();
  assert.equal(stage.mock.callCount(), 1);
  assert.equal(restart.mock.callCount(), 1);
});

test("a cached setup download waits for idle even on a repeated install request", async t => {
  t.mock.method(require("../src/shared/updates"), "detectInstallKind", () => "setup");
  const { createUpdater, channel, urls } = mockUpdater(t, true);
  const codeChannel = require("../src/main/codeChannel");
  channel.version = "1.1.0";
  channel.setup = { ...channel.portable, name: "MayhemNotes-Setup-1.1.0.exe" };
  channel.portable.url = "https://example.invalid/portable";
  channel.portable.sha256 = "a".repeat(64);
  t.mock.method(codeChannel, "runningBuildRecord", () => ({ version: "1.0.0", build: 1 }));
  t.mock.method(codeChannel, "packagedRuntimeFingerprint", () => "");
  t.mock.method(codeChannel, "clearActiveBundle", () => {});
  const launch = t.mock.method(codeChannel, "launchInstaller", () => {});
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "mayhem-setup-"));
  t.after(() => fs.rmSync(userDataDir, { recursive: true, force: true }));
  let busy = false;
  const updater = createUpdater({ userDataDir, busy: () => busy });
  await updater.check();
  const pending = updater.downloadAndInstall();
  busy = true;
  const downloaded = await pending;
  assert.equal(downloaded.status, "downloaded");
  assert.match(path.basename(downloaded.localFile), /^MayhemNotes-Setup-.*\.exe$/);
  await updater.downloadAndInstall();
  assert.equal(launch.mock.callCount(), 0);
  busy = false;
  await Promise.all([updater.downloadAndInstall(), updater.downloadAndInstall()]);
  assert.equal(launch.mock.callCount(), 1);
  assert.equal(launch.mock.calls[0].arguments[0], downloaded.localFile);
  assert.equal(urls.filter(url => url === "/file").length, 1);
});
