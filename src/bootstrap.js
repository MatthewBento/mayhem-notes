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
  syncPortableLaunch,
} = require("./shared/channelState");
const { isNewerChannelBuild, installBuildRecord } = require("./shared/channelManifest");

const packagedRoot = path.join(__dirname, "..");
const WATCH_MS = 90000;
let userData = process.env.MAYHEM_USER_DATA || "";
let loadedFromBundle = false;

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

function recordBootFailure(userDataDir, commit, error) {
  const file = path.join(channelDir(userDataDir), "boot-failures.json");
  const prior = readJson(file) || { commit: "", count: 0 };
  const count = prior.commit === commit ? prior.count + 1 : 1;
  writeJson(file, {
    commit,
    count,
    message: String((error && error.message) || error || ""),
    at: Date.now(),
  });
  return count;
}

function clearBootFailures(userDataDir) {
  fs.rmSync(path.join(channelDir(userDataDir), "boot-failures.json"), { force: true });
}

function rollbackActive(userDataDir) {
  const root = channelDir(userDataDir);
  const activeFile = path.join(root, "active.json");
  const previous = readJson(path.join(root, "previous.json"));
  if (previous && previous.commit) {
    writeJson(activeFile, { ...previous, watching: false });
  } else {
    fs.rmSync(activeFile, { force: true });
  }
}

function handleBundleBootFailure(userDataDir, active, error) {
  const commit = (active && active.commit) || "";
  const count = recordBootFailure(userDataDir, commit, error);
  rollbackActive(userDataDir);
  if (count >= 3) clearActiveBundle(userDataDir);
  writeJson(path.join(channelDir(userDataDir), "rolled-back.json"), {
    commit,
    at: Date.now(),
    message: String((error && error.message) || error || ""),
  });
}

function abandonUnconfirmedBoot(userDataDir, active) {
  recordBootFailure(userDataDir, active.commit, new Error("Previous bundle boot was not confirmed"));
  rollbackActive(userDataDir);
  writeJson(path.join(channelDir(userDataDir), "rolled-back.json"), {
    commit: active.commit,
    at: Date.now(),
    message: "Unconfirmed bundle boot",
  });
}

function finalizePending(userDataDir, packagedMeta) {
  const root = channelDir(userDataDir);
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

function pickBundleRoot(userDataDir) {
  syncPortableLaunch(userDataDir);
  const packagedMeta = packagedBuildRecord();
  const root = channelDir(userDataDir);
  finalizePending(userDataDir, packagedMeta);
  const active = readJson(path.join(root, "active.json"));
  if (!active || !active.commit) return "";
  if (active.watching) {
    const started = Number(active.watchStartedAt) || 0;
    if (!started || Date.now() - started > WATCH_MS) {
      abandonUnconfirmedBoot(userDataDir, active);
      return "";
    }
  }
  if (!isNewerChannelBuild(installBuildRecord(active), packagedMeta)) {
    clearActiveBundle(userDataDir);
    return "";
  }
  const fingerprint = packagedRuntimeFingerprint();
  if (!fingerprint || String(active.runtimeFingerprint || "").toLowerCase() !== fingerprint) {
    clearActiveBundle(userDataDir);
    return "";
  }
  const failures = readJson(path.join(root, "boot-failures.json"));
  if (failures && failures.commit === active.commit && failures.count >= 3) {
    clearActiveBundle(userDataDir);
    return "";
  }
  const bundleRoot = path.join(root, "bundles", active.commit);
  if (!bundleMain(bundleRoot)) {
    rollbackActive(userDataDir);
    return "";
  }
  if (!bundleIsCompatible(userDataDir, packagedMeta)) {
    clearActiveBundle(userDataDir);
    return "";
  }
  pruneLocalBundles(
    userDataDir,
    new Set([active.commit, readJson(path.join(root, "previous.json"))?.commit].filter(Boolean)),
  );
  return bundleRoot;
}

process.env.MAYHEM_PACKAGED_ROOT = packagedRoot;
wirePackagedModules(packagedRoot);

let appRoot = packagedRoot;
if (!userData) userData = defaultUserData();

if (app.isPackaged) {
  const bundleRoot = pickBundleRoot(userData);
  if (bundleRoot) {
    appRoot = bundleRoot;
    loadedFromBundle = true;
  }
}

process.env.MAYHEM_APP_ROOT = appRoot;
process.env.MAYHEM_USER_DATA = userData;

const active = readJson(path.join(channelDir(userData), "active.json"));
try {
  require(path.join(appRoot, "src", "main", "main.js"));
  if (loadedFromBundle && active && active.commit) clearBootFailures(userData);
} catch (error) {
  if (loadedFromBundle) {
    handleBundleBootFailure(userData, active, error);
    relaunchPackaged();
  } else {
    throw error;
  }
}

if (loadedFromBundle) {
  process.on("uncaughtException", (error) => {
    handleBundleBootFailure(userData, active, error);
    relaunchPackaged();
  });
  process.on("unhandledRejection", (reason) => {
    handleBundleBootFailure(userData, active, reason instanceof Error ? reason : new Error(String(reason)));
    relaunchPackaged();
  });
}