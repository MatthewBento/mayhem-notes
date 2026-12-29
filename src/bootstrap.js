"use strict";

const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { app } = require("electron");
const { channelDir } = require("./shared/appPaths");
const { wirePackagedModules } = require("./shared/bootstrapResolve");
const {
  packagedBuildRecord,
  packagedRuntimeFingerprint,
  bundleIsCompatible,
  bundleMain,
  clearActiveBundle,
  readJson,
  writeJson,
  pruneLocalBundles,
} = require("./shared/channelState");
const { isNewerChannelBuild, installBuildRecord } = require("./shared/channelManifest");

const packagedRoot = path.join(__dirname, "..");
let userData = process.env.MAYHEM_USER_DATA || "";

function defaultUserData() {
  const name = "Mayhem Notes";
  if (process.platform === "win32") {
    return path.join(
      process.env.APPDATA || path.join(require("os").homedir(), "AppData", "Roaming"),
      name,
    );
  }
  if (process.platform === "darwin") {
    return path.join(require("os").homedir(), "Library", "Application Support", name);
  }
  return path.join(require("os").homedir(), ".config", name);
}

function relaunchPackaged() {
  const portable = process.env.PORTABLE_EXECUTABLE_FILE;
  const argv = process.argv.slice(1);
  const env = { ...process.env };
  if (userData) env.MAYHEM_USER_DATA = userData;
  const spawnOpts = { detached: true, stdio: "ignore", windowsHide: true, env };
  if (portable && fs.existsSync(portable)) {
    spawn(portable, argv, spawnOpts).unref();
    process.exit(0);
    return;
  }
  if (app && typeof app.relaunch === "function") {
    app.relaunch({ execPath: process.execPath, args: argv });
    process.exit(0);
    return;
  }
  process.exit(1);
}

function recordBootFailure(userData, commit, error) {
  const file = path.join(channelDir(userData), "boot-failures.json");
  const prior = readJson(file) || { commit: "", count: 0 };
  const count = prior.commit === commit ? prior.count + 1 : 1;
  writeJson(file, { commit, count, message: String((error && error.message) || error || ""), at: Date.now() });
  return count;
}

function clearBootFailures(userData) {
  fs.rmSync(path.join(channelDir(userData), "boot-failures.json"), { force: true });
}

function rollbackActive(userData) {
  const root = channelDir(userData);
  const activeFile = path.join(root, "active.json");
  const previous = readJson(path.join(root, "previous.json"));
  if (previous && previous.commit) {
    writeJson(activeFile, { ...previous, watching: false });
  } else {
    fs.rmSync(activeFile, { force: true });
  }
}

function finalizePending(userData, packagedMeta) {
  const root = channelDir(userData);
  const pendingFile = path.join(root, "pending.json");
  const pending = readJson(pendingFile);
  if (!pending || !pending.commit) return null;
  const bundleRoot = path.join(root, "bundles", pending.commit);
  if (!bundleMain(bundleRoot)) return null;
  if (!isNewerChannelBuild(installBuildRecord(pending), packagedMeta)) {
    fs.unlinkSync(pendingFile);
    return null;
  }
  const fingerprint = packagedRuntimeFingerprint();
  if (!fingerprint || String(pending.runtimeFingerprint || "").toLowerCase() !== fingerprint) {
    fs.unlinkSync(pendingFile);
    return null;
  }
  const activeFile = path.join(root, "active.json");
  const previous = readJson(activeFile);
  if (previous && previous.commit && previous.commit !== pending.commit) {
    writeJson(path.join(root, "previous.json"), previous);
  }
  writeJson(activeFile, { ...pending, watching: true, watchStartedAt: Date.now() });
  fs.unlinkSync(pendingFile);
  return readJson(activeFile);
}

function pickBundleRoot(userData) {
  const packagedMeta = packagedBuildRecord();
  const root = channelDir(userData);
  finalizePending(userData, packagedMeta);
  const active = readJson(path.join(root, "active.json"));
  if (!active || !active.commit) return "";
  if (!isNewerChannelBuild(installBuildRecord(active), packagedMeta)) {
    clearActiveBundle(userData);
    return "";
  }
  const fingerprint = packagedRuntimeFingerprint();
  if (!fingerprint || String(active.runtimeFingerprint || "").toLowerCase() !== fingerprint) {
    clearActiveBundle(userData);
    return "";
  }
  const failures = readJson(path.join(root, "boot-failures.json"));
  if (failures && failures.commit === active.commit && failures.count >= 3) {
    clearActiveBundle(userData);
    return "";
  }
  const bundleRoot = path.join(root, "bundles", active.commit);
  if (!bundleMain(bundleRoot)) {
    rollbackActive(userData);
    return "";
  }
  if (!bundleIsCompatible(userData, packagedMeta)) {
    clearActiveBundle(userData);
    return "";
  }
  pruneLocalBundles(userData, new Set([active.commit, readJson(path.join(root, "previous.json"))?.commit].filter(Boolean)));
  return bundleRoot;
}

function handleBootFailure(userData, active, error) {
  const commit = (active && active.commit) || "";
  const count = recordBootFailure(userData, commit, error);
  rollbackActive(userData);
  if (count >= 3) clearActiveBundle(userData);
  writeJson(path.join(channelDir(userData), "rolled-back.json"), {
    commit,
    at: Date.now(),
    message: String((error && error.message) || error || ""),
  });
}

process.env.MAYHEM_PACKAGED_ROOT = packagedRoot;
wirePackagedModules(packagedRoot);

let appRoot = packagedRoot;
if (!userData) userData = defaultUserData();

if (app.isPackaged) {
  const bundleRoot = pickBundleRoot(userData);
  if (bundleRoot) appRoot = bundleRoot;
}

process.env.MAYHEM_APP_ROOT = appRoot;
process.env.MAYHEM_USER_DATA = userData;

const active = readJson(path.join(channelDir(userData), "active.json"));
try {
  require(path.join(appRoot, "src", "main", "main.js"));
  if (appRoot !== packagedRoot && active && active.commit) clearBootFailures(userData);
} catch (error) {
  handleBootFailure(userData, active, error);
  relaunchPackaged();
}