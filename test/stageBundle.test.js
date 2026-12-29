"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("node:child_process");

function buildFixtureZip(destZip) {
  const bundleRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mayhem-bundle-fixture-"));
  fs.mkdirSync(path.join(bundleRoot, "src", "main"), { recursive: true });
  fs.mkdirSync(path.join(bundleRoot, "build"), { recursive: true });
  fs.writeFileSync(path.join(bundleRoot, "src", "main", "main.js"), "'use strict';\n");
  fs.writeFileSync(
    path.join(bundleRoot, "build", "channel-build.json"),
    JSON.stringify({ version: "0.6.8", build: 1, commit: "c".repeat(40) }),
  );
  fs.mkdirSync(path.dirname(destZip), { recursive: true });
  if (process.platform === "win32") {
    execFileSync("tar", ["-caf", destZip, "-C", bundleRoot, "."], { stdio: "ignore" });
  } else {
    execFileSync("zip", ["-qr", destZip, "."], { cwd: bundleRoot, stdio: "ignore" });
  }
  fs.rmSync(bundleRoot, { recursive: true, force: true });
}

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
  const zipPath = path.join(os.tmpdir(), `mayhem-stage-${Date.now()}.zip`);
  buildFixtureZip(zipPath);
  const { stageBundleFromZip } = require("../src/main/codeChannel");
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
    fs.rmSync(zipPath, { force: true });
    if (prior) require.cache[electron] = prior;
    else delete require.cache[electron];
    delete require.cache[require.resolve("../src/main/codeChannel")];
  }
});