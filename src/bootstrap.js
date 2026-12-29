"use strict";

const fs = require("fs");
const path = require("path");
const { app } = require("electron");
const { channelDir } = require("./shared/appPaths");

const packagedRoot = path.join(__dirname, "..");

function defaultUserData() {
  const name = "Mayhem Notes";
  if (process.platform === "win32") {
    return path.join(process.env.APPDATA || path.join(require("os").homedir(), "AppData", "Roaming"), name);
  }
  if (process.platform === "darwin") {
    return path.join(require("os").homedir(), "Library", "Application Support", name);
  }
  return path.join(require("os").homedir(), ".config", name);
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (_error) {
    return null;
  }
}

function bundleMain(bundleRoot) {
  const mainFile = path.join(bundleRoot, "src", "main", "main.js");
  return fs.existsSync(mainFile) ? mainFile : "";
}

function finalizePending(userData) {
  const root = channelDir(userData);
  const pendingFile = path.join(root, "pending.json");
  const pending = readJson(pendingFile);
  if (!pending || !pending.commit) return null;
  const bundleRoot = path.join(root, "bundles", pending.commit);
  if (!bundleMain(bundleRoot)) return null;
  const activeFile = path.join(root, "active.json");
  const previous = readJson(activeFile);
  if (previous && previous.commit && previous.commit !== pending.commit) {
    fs.writeFileSync(path.join(root, "previous.json"), JSON.stringify(previous));
  }
  fs.writeFileSync(activeFile, JSON.stringify({ ...pending, watching: true, watchStartedAt: Date.now() }));
  fs.unlinkSync(pendingFile);
  return readJson(activeFile);
}

function pickBundleRoot(userData) {
  const root = channelDir(userData);
  finalizePending(userData);
  const active = readJson(path.join(root, "active.json"));
  if (!active || !active.commit) return "";
  const bundleRoot = path.join(root, "bundles", active.commit);
  return bundleMain(bundleRoot) ? bundleRoot : "";
}

function ensureNodeModulesSearch(packaged) {
  const nodeModules = path.join(packaged, "node_modules");
  if (!fs.existsSync(nodeModules)) return;
  const Module = require("module");
  const bundledPaths = Module._nodeModulePaths(path.join(packaged, "src", "main"));
  if (!bundledPaths.includes(nodeModules)) {
    Module._nodeModulePaths = (from) => [nodeModules, ...Module._nodeModulePaths(from)];
  }
}

process.env.MAYHEM_PACKAGED_ROOT = packagedRoot;
let appRoot = packagedRoot;

if (app.isPackaged) {
  const userData = process.env.MAYHEM_USER_DATA || defaultUserData();
  const bundleRoot = pickBundleRoot(userData);
  if (bundleRoot) appRoot = bundleRoot;
  ensureNodeModulesSearch(packagedRoot);
}

process.env.MAYHEM_APP_ROOT = appRoot;
require(path.join(appRoot, "src", "main", "main.js"));