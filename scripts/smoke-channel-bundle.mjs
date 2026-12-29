#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const { wirePackagedModules, verifyBareSpecifier } = require(path.join(root, "src/shared/bootstrapResolve.js"));
const { readChannelBuildMeta } = require(path.join(root, "src/shared/runtimeFingerprint.js"));

function findPackagedExe() {
  const dist = path.join(root, "dist");
  const portable = fs
    .readdirSync(dist)
    .find((name) => /^MayhemNotes-Portable-.*\.exe$/i.test(name));
  if (portable) return path.join(dist, portable);
  const unpacked = path.join(dist, "win-unpacked", "Mayhem Notes.exe");
  if (fs.existsSync(unpacked)) return unpacked;
  throw new Error("No packaged Windows binary found in dist/.");
}

function runExe(exe, args, env) {
  execFileSync(exe, args, {
    env: { ...process.env, ...env },
    timeout: 120000,
    windowsHide: true,
    stdio: "inherit",
  });
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

async function waitForFile(file, timeoutMs = 90000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fs.existsSync(file)) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Timed out waiting for ${file}`);
}

if (process.platform !== "win32") {
  console.log("Skipping channel smoke test off Windows.");
  process.exit(0);
}

require.cache[require.resolve("electron")] = {
  exports: {
    app: {
      isPackaged: true,
      getVersion: () => JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version,
      getPath: () => root,
      relaunch: () => {},
      exit: () => process.exit(0),
    },
  },
};

wirePackagedModules(root);
verifyBareSpecifier("tesseract.js", root);
console.log("Resolved tesseract.js from packaged node_modules.");

const { stageBundleFromZip } = require(path.join(root, "src/main/codeChannel.js"));
const packagedMeta = readChannelBuildMeta(root);
if (!packagedMeta) throw new Error("Missing build/channel-build.json");
const zipPath = path.join(root, "dist-channel", "MayhemNotes-bundle.zip");
const manifest = {
  version: packagedMeta.version,
  build: packagedMeta.build + 1,
  commit: packagedMeta.commit,
  shortCommit: packagedMeta.commit.slice(0, 7),
  runtimeFingerprint: packagedMeta.runtimeFingerprint,
};

const exe = findPackagedExe();
const userData = fs.mkdtempSync(path.join(os.tmpdir(), "mayhem-channel-smoke-"));
const pendingPath = path.join(userData, "code-channel", "pending.json");
const activePath = path.join(userData, "code-channel", "active.json");
const markerPath = path.join(userData, "channel-bundle-marker.json");
const screenshot = path.join(userData, "bundle-ok.png");

await stageBundleFromZip(userData, zipPath, manifest);
if (!fs.existsSync(pendingPath)) {
  throw new Error("stageBundleFromZip did not create pending.json");
}
if (fs.existsSync(path.join(userData, "code-channel", "active.json"))) {
  throw new Error("pending bundle must not activate before restart");
}
if (!fs.existsSync(path.join(userData, "code-channel", "bundles", manifest.commit))) {
  throw new Error("stageBundleFromZip did not install the bundle directory");
}

runExe(exe, ["--sim-desktop", "overlay", "--screenshot", screenshot], {
  MAYHEM_USER_DATA: userData,
});
if (!fs.existsSync(screenshot) || fs.statSync(screenshot).size < 10000) {
  throw new Error("Bundle boot smoke test did not produce a screenshot.");
}
if (!fs.existsSync(markerPath)) {
  throw new Error("Bundled app code did not write channel-bundle-marker.json");
}
const marker = readJson(markerPath);
if (marker.build !== manifest.build) {
  throw new Error(`Bundle marker build ${marker.build} != ${manifest.build}`);
}
console.log("Bundle staging and boot smoke test passed.");

const manifest2 = {
  ...manifest,
  build: manifest.build + 2,
};
await stageBundleFromZip(userData, zipPath, manifest2);
const asyncRollbackMarker = path.join(userData, "code-channel", "rolled-back.json");
fs.rmSync(asyncRollbackMarker, { force: true });
spawn(exe, ["--sim-desktop", "overlay"], {
  env: { ...process.env, MAYHEM_USER_DATA: userData, MAYHEM_SMOKE_ASYNC_FAIL: "1" },
  detached: true,
  stdio: "ignore",
  windowsHide: true,
}).unref();
waitForFile(asyncRollbackMarker, 120000);
const activeAfterAsync = fs.existsSync(activePath) ? readJson(activePath) : null;
if (activeAfterAsync && activeAfterAsync.commit === manifest2.commit) {
  throw new Error("Async bundle failure did not roll back.");
}
const asyncRollbackShot = path.join(userData, "async-rollback-ok.png");
runExe(exe, ["--sim-desktop", "overlay", "--screenshot", asyncRollbackShot], {
  MAYHEM_USER_DATA: userData,
});
if (!fs.existsSync(asyncRollbackShot) || fs.statSync(asyncRollbackShot).size < 10000) {
  throw new Error("Async rollback recovery did not produce a screenshot.");
}
console.log("Async rollback smoke test passed.");

const brokenMain = path.join(
  userData,
  "code-channel",
  "bundles",
  manifest.commit,
  "src",
  "main",
  "main.js",
);
fs.writeFileSync(brokenMain, "throw new Error('broken bundle');\n");
runExe(exe, ["--sim-desktop", "overlay"], { MAYHEM_USER_DATA: userData });
const rolledBackFile = path.join(userData, "code-channel", "rolled-back.json");
const failuresFile = path.join(userData, "code-channel", "boot-failures.json");
if (!fs.existsSync(rolledBackFile) && !fs.existsSync(failuresFile)) {
  throw new Error("Bootstrap did not record a failed bundle boot or rollback.");
}
if (fs.existsSync(activePath)) {
  const active = readJson(activePath);
  if (active && active.commit === manifest.commit) {
    throw new Error("Broken bundle was not rolled back.");
  }
}
const rollbackShot = path.join(userData, "rollback-ok.png");
runExe(exe, ["--sim-desktop", "overlay", "--screenshot", rollbackShot], {
  MAYHEM_USER_DATA: userData,
});
if (!fs.existsSync(rollbackShot) || fs.statSync(rollbackShot).size < 10000) {
  throw new Error("Rollback smoke test did not produce a screenshot.");
}
console.log("Rollback smoke test passed.");