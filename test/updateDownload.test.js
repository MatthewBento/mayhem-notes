"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const https = require("node:https");
const { Readable, Writable } = require("node:stream");
const { updateBannerCopy } = require("../src/shared/updates");
const portableCheck = require("../src/main/portableCheck");

test("portable update banner hides actions while checking the download", () => {
  const copy = updateBannerCopy({
    available: true, kind: "portable", status: "downloading", message: "Testing update",
  });
  assert.equal(copy.action, "");
  assert.equal(copy.detail, "Testing update");
});

test("update redirects open one destination, serialize installs and recover from write errors", async t => {
  const electron = require.resolve("electron");
  const previous = require.cache[electron];
  require.cache[electron] = { exports: { app: { isPackaged: false }, shell: { openExternal: async () => {} } } };
  t.after(() => {
    if (previous) require.cache[electron] = previous;
    else delete require.cache[electron];
    delete require.cache[require.resolve("../src/main/updater")];
  });
  const { createUpdater } = require("../src/main/updater");
  let version = "1.1.0";
  const urls = [];
  t.mock.method(https, "get", (url, options, receive) => {
    const pathname = new URL(url).pathname;
    urls.push(pathname);
    const release = {
      tag_name: version,
      assets: ["Setup", "Portable"].map(kind => ({
        name: `MayhemNotes-${kind}-${version}.exe`, browser_download_url: "https://example.invalid/start",
      })),
    };
    const body = pathname === "/file" ? "binary" : JSON.stringify(release);
    const response = Readable.from([Buffer.from(body)]);
    response.statusCode = pathname === "/start" ? 302 : 200;
    response.headers = { location: "/file" };
    receive(response);
    return { on() {}, setTimeout() {} };
  });
  t.mock.method(fs, "mkdirSync", () => {});
  const probe = t.mock.method(portableCheck, "probe", async () => true);
  let fail = true;
  const writes = t.mock.method(fs, "createWriteStream", () => {
    assert.equal(urls.at(-1), "/file");
    return new Writable({
      write(chunk, encoding, done) {
        done(fail ? new Error("disk full") : null);
      },
    });
  });
  const updater = createUpdater({ currentVersion: "1.0.0", userDataDir: "mock" });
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
  assert.ok(installed.localFile);
  assert.equal(probe.mock.callCount(), 1);
  assert.equal((await updater.check()).localFile, installed.localFile);
  version = "1.2.0";
  assert.equal((await updater.check()).localFile, "");
});
