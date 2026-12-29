"use strict";

const fs = require("fs");
const path = require("path");
const { channelDir, packagedRoot, appRoot } = require("./appPaths");
const { readChannelBuildMeta } = require("./runtimeFingerprint");
const { installBuildRecord, isNewerChannelBuild } = require("./channelManifest");

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (_error) {
    return null;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value));
}

function runningBuildRecord() {
  const root = appRoot();
  const meta = readChannelBuildMeta(root);
  if (meta && meta.version) {
    return installBuildRecord({
      version: meta.version,
      build: meta.build,
      commit: meta.commit,
      runtimeFingerprint: meta.runtimeFingerprint,
    });
  }
  try {
    const pkg = require(path.join(root, "package.json"));
    return installBuildRecord({ version: pkg.version, build: 0, commit: "" });
  } catch (_error) {
    return installBuildRecord({ version: "0.0.0", build: 0, commit: "" });
  }
}

function packagedBuildRecord() {
  const meta = readChannelBuildMeta(packagedRoot());
  if (meta && meta.version) {
    return installBuildRecord({
      version: meta.version,
      build: meta.build,
      commit: meta.commit,
      runtimeFingerprint: meta.runtimeFingerprint,
    });
  }
  return runningBuildRecord();
}

function packagedRuntimeFingerprint() {
  const meta = readChannelBuildMeta(packagedRoot());
  return (meta && meta.runtimeFingerprint) || "";
}

function bundleMain(bundleRoot) {
  const mainFile = path.join(bundleRoot, "src", "main", "main.js");
  return fs.existsSync(mainFile) ? mainFile : "";
}

function clearActiveBundle(userData) {
  const root = channelDir(userData);
  for (const name of ["active.json", "pending.json", "previous.json"]) {
    fs.rmSync(path.join(root, name), { force: true });
  }
}

function activeBundleRecord(userData) {
  const active = readJson(path.join(channelDir(userData), "active.json"));
  if (!active || !active.commit) return null;
  const bundleRoot = path.join(channelDir(userData), "bundles", active.commit);
  if (!bundleMain(bundleRoot)) return null;
  const meta = readChannelBuildMeta(bundleRoot);
  return installBuildRecord({
    version: active.version || (meta && meta.version) || "",
    build: active.build != null ? active.build : meta && meta.build,
    commit: active.commit,
    runtimeFingerprint: active.runtimeFingerprint || (meta && meta.runtimeFingerprint) || "",
  });
}

function bundleIsCompatible(userData, packaged) {
  const active = readJson(path.join(channelDir(userData), "active.json"));
  if (!active || !active.commit) return false;
  const bundleRoot = path.join(channelDir(userData), "bundles", active.commit);
  if (!bundleMain(bundleRoot)) return false;
  const packagedMeta = packaged || packagedBuildRecord();
  const fingerprint = packagedRuntimeFingerprint();
  if (!fingerprint || String(active.runtimeFingerprint || "").toLowerCase() !== fingerprint.toLowerCase()) {
    return false;
  }
  const bundleMeta = readChannelBuildMeta(bundleRoot) || active;
  return isNewerChannelBuild(installBuildRecord(bundleMeta), packagedMeta);
}

function portableLaunchExe() {
  return process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
}

function syncPortableLaunch(userData) {
  const file = path.join(channelDir(userData), "portable-launch.json");
  const current = portableLaunchExe();
  const prior = readJson(file);
  if (prior && prior.exe && path.resolve(String(prior.exe)) !== path.resolve(current)) {
    clearActiveBundle(userData);
  }
}

function recordPortableLaunch(userData) {
  const record = packagedBuildRecord();
  writeJson(path.join(channelDir(userData), "portable-launch.json"), {
    exe: portableLaunchExe(),
    version: record.version,
    build: record.build,
    commit: record.commit,
    at: Date.now(),
  });
}

function writeBundleMarker(userData) {
  if (appRoot() === packagedRoot()) return;
  writeJson(path.join(userData, "channel-bundle-marker.json"), runningBuildRecord());
}

function pruneLocalBundles(userData, keepCommits = new Set()) {
  const bundlesRoot = path.join(channelDir(userData), "bundles");
  if (!fs.existsSync(bundlesRoot)) return;
  for (const entry of fs.readdirSync(bundlesRoot)) {
    if (keepCommits.has(entry)) continue;
    fs.rmSync(path.join(bundlesRoot, entry), { recursive: true, force: true });
  }
}

module.exports = {
  runningBuildRecord,
  packagedBuildRecord,
  packagedRuntimeFingerprint,
  bundleIsCompatible,
  activeBundleRecord,
  clearActiveBundle,
  bundleMain,
  readJson,
  writeJson,
  pruneLocalBundles,
  syncPortableLaunch,
  recordPortableLaunch,
  writeBundleMarker,
  portableLaunchExe,
};