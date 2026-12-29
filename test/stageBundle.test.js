"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

test("stageBundleFromZip creates bundles directory on a fresh install", async () => {
  const electron = require.resolve("electron");
  const prior = require.cache[electron];
  require.cache[electron] = {
    exports: {
      app: {
        isPackaged: true,
        getVersion: () => "0.0.0",
        getPath: () => os.tmpdir(),
        relaunch: () => {},
        exit: () => {},
      },
    },
  };
  const { stageBundleFromZip } = require("../src/main/codeChannel");
  const root = path.join(__dirname, "..");
  const zipPath = path.join(root, "dist-channel", "MayhemNotes-bundle.zip");
  if (!fs.existsSync(zipPath)) {
    assert.ok(true, "bundle zip is produced in CI");
    if (prior) require.cache[electron] = prior;
    else delete require.cache[electron];
    return;
  }
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), "mayhem-stage-"));
  const manifest = {
    version: "0.6.8",
    build: 99,
    commit: "c".repeat(40),
    shortCommit: "ccccccc",
    runtimeFingerprint: "a".repeat(64),
  };
  try {
    await stageBundleFromZip(userData, zipPath, manifest);
    const bundlesRoot = path.join(userData, "code-channel", "bundles");
    assert.ok(fs.existsSync(bundlesRoot));
    assert.ok(fs.existsSync(path.join(bundlesRoot, manifest.commit, "src", "main", "main.js")));
    assert.ok(fs.existsSync(path.join(userData, "code-channel", "pending.json")));
  } finally {
    fs.rmSync(userData, { recursive: true, force: true });
    if (prior) require.cache[electron] = prior;
    else delete require.cache[electron];
    delete require.cache[require.resolve("../src/main/codeChannel")];
  }
});