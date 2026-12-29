#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { extractZip } from "./zip-util.mjs";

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

function stageBundle(userData, packagedRoot, bumpBuild = 1) {
  const packagedMeta = readChannelBuildMeta(root);
  if (!packagedMeta) throw new Error("Missing build/channel-build.json");
  const zipPath = path.join(root, "dist-channel", "MayhemNotes-bundle.zip");
  const bundleRoot = path.join(userData, "code-channel", "bundles", packagedMeta.commit);
  fs.mkdirSync(bundleRoot, { recursive: true });
  extractZip(zipPath, bundleRoot);
  const bundleMetaPath = path.join(bundleRoot, "build", "channel-build.json");
  const bundleMeta = {
    ...JSON.parse(fs.readFileSync(bundleMetaPath, "utf8")),
    build: packagedMeta.build + bumpBuild,
    commit: packagedMeta.commit,
    runtimeFingerprint: packagedMeta.runtimeFingerprint,
  };
  fs.writeFileSync(bundleMetaPath, JSON.stringify(bundleMeta));
  const channelRoot = path.join(userData, "code-channel");
  fs.mkdirSync(channelRoot, { recursive: true });
  fs.writeFileSync(
    path.join(channelRoot, "active.json"),
    JSON.stringify({
      version: bundleMeta.version,
      build: bundleMeta.build,
      commit: bundleMeta.commit,
      shortCommit: bundleMeta.commit.slice(0, 7),
      runtimeFingerprint: bundleMeta.runtimeFingerprint,
      watching: false,
    }),
  );
  return { packagedMeta, bundleMeta };
}

if (process.platform !== "win32") {
  console.log("Skipping channel smoke test off Windows.");
  process.exit(0);
}

wirePackagedModules(root);
verifyBareSpecifier("tesseract.js", root);
console.log("Resolved tesseract.js from packaged node_modules.");

const exe = findPackagedExe();
const userData = fs.mkdtempSync(path.join(os.tmpdir(), "mayhem-channel-smoke-"));
const screenshot = path.join(userData, "bundle-ok.png");
stageBundle(userData, root);
runExe(exe, ["--sim-desktop", "overlay", "--screenshot", screenshot], {
  MAYHEM_USER_DATA: userData,
});
if (!fs.existsSync(screenshot) || fs.statSync(screenshot).size < 10000) {
  throw new Error("Bundle boot smoke test did not produce a screenshot.");
}
console.log("Bundle boot smoke test passed.");

const activePath = path.join(userData, "code-channel", "active.json");
const { bundleMeta } = stageBundle(userData, root);
const brokenMain = path.join(
  userData,
  "code-channel",
  "bundles",
  bundleMeta.commit,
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
  const active = JSON.parse(fs.readFileSync(activePath, "utf8"));
  if (active && active.commit === bundleMeta.commit) {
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