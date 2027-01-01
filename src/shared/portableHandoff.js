"use strict";

const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { channelDir } = require("./appPaths");
const { packagedBuildRecord, readJson, writeJson } = require("./channelState");
const { installBuildRecord, isNewerChannelBuild } = require("./channelManifest");
const { sanitizeRelaunchArgs } = require("./relaunchArgs");

function updatesDir(userDataDir) {
  return path.join(userDataDir, "updates");
}

function confirmedPortableFile(userDataDir) {
  return path.join(updatesDir(userDataDir), "confirmed-portable.json");
}

function handoffAttemptFile(userDataDir) {
  return path.join(channelDir(userDataDir), "handoff-attempt.json");
}

function exeInUpdatesDir(userDataDir, exePath) {
  const updates = path.resolve(updatesDir(userDataDir));
  const resolved = path.resolve(exePath);
  return resolved === updates || resolved.startsWith(`${updates}${path.sep}`);
}

function skipChannelStateChanges(argv = process.argv) {
  if (argv.includes("--watch-start")) return true;
  if (argv.some((arg) => arg === "--confirm-start" || arg.startsWith("--confirm-start="))) return true;
  return false;
}

function skipPortableHandoff(argv = process.argv, env = process.env) {
  return !env.PORTABLE_EXECUTABLE_FILE || skipChannelStateChanges(argv) || argv.includes("--sim-desktop");
}

function recordConfirmedPortableUpdate(userDataDir) {
  const exe = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
  if (!exeInUpdatesDir(userDataDir, exe)) return;
  const packaged = packagedBuildRecord();
  writeJson(confirmedPortableFile(userDataDir), {
    exe: path.resolve(exe),
    version: packaged.version,
    build: packaged.build,
    commit: packaged.commit,
    at: Date.now(),
  });
  pruneSupersededPortableExes(userDataDir, path.resolve(exe));
}

function pruneSupersededPortableExes(userDataDir, keepExe) {
  const dir = updatesDir(userDataDir);
  if (!fs.existsSync(dir)) return;
  for (const name of fs.readdirSync(dir)) {
    if (!/^MayhemNotes-Portable-.*\.exe$/i.test(name)) continue;
    const full = path.join(dir, name);
    if (path.resolve(full) === path.resolve(keepExe)) continue;
    try {
      fs.rmSync(full, { force: true });
    } catch (_error) {
      /* exe may still be locked by the outer portable watch process */
    }
  }
}

function tryHandoffToConfirmedPortable(userDataDir, relaunch) {
  if (skipPortableHandoff()) return false;
  const confirmed = readJson(confirmedPortableFile(userDataDir));
  if (!confirmed || !confirmed.exe) return false;
  const target = path.resolve(String(confirmed.exe));
  if (!exeInUpdatesDir(userDataDir, target) || !fs.existsSync(target)) return false;
  const currentExe = path.resolve(process.env.PORTABLE_EXECUTABLE_FILE || process.execPath);
  if (currentExe === target) return false;
  const packaged = packagedBuildRecord();
  if (!isNewerChannelBuild(installBuildRecord(confirmed), packaged)) return false;
  const attempt = readJson(handoffAttemptFile(userDataDir));
  if (
    attempt &&
    path.resolve(String(attempt.target || "")) === target &&
    path.resolve(String(attempt.from || "")) === currentExe &&
    Date.now() - Number(attempt.at || 0) < 120000
  ) {
    return false;
  }
  writeJson(handoffAttemptFile(userDataDir), { target, from: currentExe, at: Date.now() });
  const args = sanitizeRelaunchArgs(process.argv.slice(1));
  if (typeof relaunch === "function") {
    relaunch({ execPath: target, args });
    return true;
  }
  spawn(target, args, { detached: true, stdio: "ignore", windowsHide: true, env: process.env }).unref();
  return true;
}

module.exports = {
  confirmedPortableFile,
  exeInUpdatesDir,
  pruneSupersededPortableExes,
  recordConfirmedPortableUpdate,
  skipChannelStateChanges,
  skipPortableHandoff,
  tryHandoffToConfirmedPortable,
  updatesDir,
};