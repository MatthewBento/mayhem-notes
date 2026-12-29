"use strict";

const fs = require("fs");
const path = require("path");
const { channelDir } = require("./appPaths");
const { bundleMain, readJson, writeJson, clearActiveBundle } = require("./channelState");

const BOOT_CONFIRMED_EVENT = "mayhem:bundle-boot-confirmed";
const WATCH_MS = 90000;

let bootGuard = null;

function failedCommitsFile(userDataDir) {
  return path.join(channelDir(userDataDir), "failed-commits.json");
}

function readFailedCommits(userDataDir) {
  const file = readJson(failedCommitsFile(userDataDir));
  if (!file || !Array.isArray(file.commits)) return new Set();
  return new Set(file.commits.map((commit) => String(commit).toLowerCase()));
}

function rememberFailedCommit(userDataDir, commit) {
  const normalized = String(commit || "").toLowerCase();
  if (!normalized) return;
  const failed = readFailedCommits(userDataDir);
  if (failed.has(normalized)) return;
  failed.add(normalized);
  writeJson(failedCommitsFile(userDataDir), { commits: [...failed] });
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
  rememberFailedCommit(userDataDir, commit);
  return count;
}

function rollbackActive(userDataDir) {
  const root = channelDir(userDataDir);
  const activeFile = path.join(root, "active.json");
  const previousFile = path.join(root, "previous.json");
  const active = readJson(activeFile);
  const failed = readFailedCommits(userDataDir);
  if (active && active.commit) rememberFailedCommit(userDataDir, active.commit);
  const previous = readJson(previousFile);
  if (previous && previous.commit) {
    fs.rmSync(previousFile, { force: true });
    const previousCommit = String(previous.commit).toLowerCase();
    const bundleRoot = path.join(root, "bundles", previousCommit);
    if (!failed.has(previousCommit) && bundleMain(bundleRoot)) {
      writeJson(activeFile, { ...previous, commit: previousCommit, watching: false });
      delete previous.watchStartedAt;
      return readJson(activeFile);
    }
    rememberFailedCommit(userDataDir, previousCommit);
  }
  fs.rmSync(activeFile, { force: true });
  return null;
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

function removeBundleBootGuard() {
  if (!bootGuard) return;
  process.off("uncaughtException", bootGuard.onException);
  process.off("unhandledRejection", bootGuard.onRejection);
  process.off(BOOT_CONFIRMED_EVENT, bootGuard.onConfirmed);
  bootGuard = null;
}

function installBundleBootGuard(userDataDir, getActive, relaunch) {
  if (bootGuard) return;
  const onFailure = (error) => {
    const active = getActive();
    if (!active || !active.watching) return;
    removeBundleBootGuard();
    handleBundleBootFailure(userDataDir, active, error);
    relaunch();
  };
  const onRejection = (reason) => {
    onFailure(reason instanceof Error ? reason : new Error(String(reason)));
  };
  const onConfirmed = () => removeBundleBootGuard();
  bootGuard = { onException: onFailure, onRejection, onConfirmed };
  process.on("uncaughtException", onFailure);
  process.on("unhandledRejection", onRejection);
  process.on(BOOT_CONFIRMED_EVENT, onConfirmed);
}

function emitBundleBootConfirmed() {
  process.emit(BOOT_CONFIRMED_EVENT);
}

function bundleBootIsUnconfirmed(userDataDir) {
  const active = readJson(path.join(channelDir(userDataDir), "active.json"));
  return Boolean(active && active.watching);
}

module.exports = {
  BOOT_CONFIRMED_EVENT,
  WATCH_MS,
  abandonUnconfirmedBoot,
  bundleBootIsUnconfirmed,
  emitBundleBootConfirmed,
  handleBundleBootFailure,
  installBundleBootGuard,
  readFailedCommits,
  rememberFailedCommit,
  recordBootFailure,
  rollbackActive,
  removeBundleBootGuard,
};