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
const {
  abandonUnconfirmedBoot,
  handleBundleBootFailure,
  installBundleBootGuard,
} = require("./shared/channelRollback");
const {
  tryHandoffToConfirmedPortable,
  skipChannelStateChanges,
  skipPortableHandoff,
} = require("./shared/portableHandoff");
const { sanitizeRelaunchArgs, scrubEphemeralEnv } = require("./shared/relaunchArgs");

const packagedRoot = path.join(__dirname, "..");
let userData = process.env.MAYHEM_USER_DATA || "";
let loadedFromBundle = false;
let activeForGuard = null;

function defaultUserData() {
  const name = "Mayhem Notes";
  if (process.platform === "win32") {
    return path.join(
      process.env.APPDATA || path.join(require("os").homedir(), "AppData", "Roaming"),
      name,
    );
  }
  if (process.platform === "darwin") {
    return path.join(require("os").homedir(), "Library/Application Support", name);
  }
  return path.join(require("os").homedir(), ".config", name);
}

function relaunchPackaged(options = {}) {
  const portable = process.env.PORTABLE_EXECUTABLE_FILE;
  const argv = options.args || sanitizeRelaunchArgs(process.argv.slice(1));
  const env = scrubEphemeralEnv(process.env);
  if (userData) env.MAYHEM_USER_DATA = userData;
  const execPath = options.execPath || (portable && fs.existsSync(portable) ? portable : process.execPath);
  const spawnOpts = { detached: true, stdio: "ignore", windowsHide: true, env };
  if (portable && fs.existsSync(portable) && path.resolve(execPath) === path.resolve(portable)) {
    spawn(portable, argv, spawnOpts).unref();
    process.exit(0);
    return;
  }
  if (path.resolve(execPath) !== path.resolve(process.execPath)) {
    spawn(execPath, argv, spawnOpts).unref();
    process.exit(0);
    return;
  }
  if (app && typeof app.relaunch === "function") {
    app.relaunch({ execPath, args: argv });
    process.exit(0);
    return;
  }
  process.exit(1);
}

function shouldManageChannel() {
  return app.isPackaged && !skipChannelStateChanges();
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
  const packagedMeta = packagedBuildRecord();
  const root = channelDir(userDataDir);
  const activated = finalizePending(userDataDir, packagedMeta);
  const active = readJson(path.join(root, "active.json"));
  if (!active || !active.commit) return "";
  if (active.watching && !activated) {
    abandonUnconfirmedBoot(userDataDir, active);
    return "";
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
    require("./shared/channelRollback").rollbackActive(userDataDir);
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
let ownsSingleInstance = true;
if (!userData) userData = defaultUserData();

if (shouldManageChannel()) {
  ownsSingleInstance = app.requestSingleInstanceLock();
}

if (shouldManageChannel() && ownsSingleInstance) {
  if (tryHandoffToConfirmedPortable(userData, (handoff) => relaunchPackaged(handoff))) {
    process.exit(0);
  }
  const bundleRoot = pickBundleRoot(userData);
  if (bundleRoot) {
    appRoot = bundleRoot;
    loadedFromBundle = true;
  }
}

process.env.MAYHEM_APP_ROOT = appRoot;
process.env.MAYHEM_USER_DATA = userData;

activeForGuard = readJson(path.join(channelDir(userData), "active.json"));
if (loadedFromBundle && activeForGuard && activeForGuard.watching) {
  installBundleBootGuard(
    userData,
    () => readJson(path.join(channelDir(userData), "active.json")),
    () => relaunchPackaged(),
  );
}

try {
  require(path.join(appRoot, "src", "main", "main.js"));
} catch (error) {
  if (loadedFromBundle) {
    handleBundleBootFailure(userData, activeForGuard, error);
    relaunchPackaged();
  } else {
    throw error;
  }
}