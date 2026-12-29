"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const https = require("https");
const { pipeline } = require("node:stream/promises");
const { createReadStream, createWriteStream } = require("fs");
const { spawn } = require("child_process");
const { app } = require("electron");
const { channelDir } = require("../shared/appPaths");
const {
  runningBuildRecord,
  packagedRuntimeFingerprint,
  clearActiveBundle,
  readJson,
  writeJson,
  pruneLocalBundles,
} = require("../shared/channelState");

const WATCH_MS = 90000;

async function fetchResponse(url, redirects = 5) {
  const response = await new Promise((resolve, reject) => {
    const request = https.get(url, { headers: { "User-Agent": "mayhem-notes" } }, resolve);
    request.on("error", reject);
    request.setTimeout(30000, () => request.destroy(new Error("Update request timed out")));
  });
  if (response.statusCode === 200) return response;
  response.destroy();
  const location = response.headers.location;
  if (response.statusCode >= 300 && response.statusCode < 400 && location) {
    if (!redirects) throw new Error("Too many redirects");
    return fetchResponse(new URL(location, url).toString(), redirects - 1);
  }
  throw new Error(`Download failed (${response.statusCode})`);
}

async function downloadFile(url, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const response = await fetchResponse(url);
  await pipeline(response, createWriteStream(dest));
}

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    createReadStream(file)
      .on("data", (chunk) => hash.update(chunk))
      .on("error", reject)
      .on("end", () => resolve(hash.digest("hex")));
  });
}

function relaunchApp(extraArgs = []) {
  const portable = process.env.PORTABLE_EXECUTABLE_FILE;
  const argv = [...process.argv.slice(1), ...extraArgs];
  const execPath =
    portable && fs.existsSync(portable) ? portable : process.execPath;
  app.relaunch({ execPath, args: argv });
  app.exit(0);
}

function launchInstaller(file) {
  spawn(file, [], { detached: true, stdio: "ignore", windowsHide: true }).unref();
  app.quit();
}

function updateDestName(userDataDir, manifest, kind) {
  const label = kind === "portable" ? "Portable" : "Setup";
  const build = manifest && manifest.build != null ? `-b${manifest.build}` : "";
  return path.join(
    userDataDir,
    "updates",
    `MayhemNotes-${label}-${manifest.version}${build}.exe`,
  );
}

async function extractZip(zipPath, dest) {
  fs.mkdirSync(dest, { recursive: true });
  if (process.platform === "win32") {
    const { execFile } = require("child_process");
    const { promisify } = require("util");
    const run = promisify(execFile);
    await run(
      "powershell",
      [
        "-NoProfile",
        "-Command",
        `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${dest.replace(/'/g, "''")}' -Force`,
      ],
      { windowsHide: true },
    );
    return;
  }
  const { execFile } = require("child_process");
  const { promisify } = require("util");
  await promisify(execFile)("unzip", ["-oq", zipPath, "-d", dest]);
}

async function stageBundle(userDataDir, asset, manifest) {
  const commit = manifest.commit;
  const root = channelDir(userDataDir);
  fs.mkdirSync(path.join(root, "staging"), { recursive: true });
  const zipPath = path.join(root, "staging", `${commit}.zip`);
  const extractPath = path.join(root, "staging", commit);
  await downloadFile(asset.url, zipPath);
  const digest = await sha256File(zipPath);
  if (digest !== asset.sha256) throw new Error("Bundle checksum mismatch.");
  fs.rmSync(extractPath, { recursive: true, force: true });
  await extractZip(zipPath, extractPath);
  const mainFile = path.join(extractPath, "src", "main", "main.js");
  if (!fs.existsSync(mainFile)) throw new Error("Bundle is missing app code.");
  const finalDir = path.join(root, "bundles", commit);
  fs.rmSync(finalDir, { recursive: true, force: true });
  fs.renameSync(extractPath, finalDir);
  fs.unlinkSync(zipPath);
  const pending = {
    version: manifest.version,
    build: manifest.build,
    commit,
    shortCommit: manifest.shortCommit,
    sha256: asset.sha256,
    runtimeFingerprint: manifest.runtimeFingerprint,
  };
  writeJson(path.join(root, "pending.json"), pending);
  const keep = new Set([commit, readJson(path.join(root, "active.json"))?.commit].filter(Boolean));
  pruneLocalBundles(userDataDir, keep);
  return pending;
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

function confirmBoot(userDataDir) {
  const root = channelDir(userDataDir);
  const activeFile = path.join(root, "active.json");
  const active = readJson(activeFile);
  if (!active || !active.watching) return;
  const next = { ...active, watching: false };
  delete next.watchStartedAt;
  writeJson(activeFile, next);
  fs.rmSync(path.join(root, "boot-failures.json"), { force: true });
}

function startBootWatch(userDataDir, onRollback) {
  const root = channelDir(userDataDir);
  const active = readJson(path.join(root, "active.json"));
  if (!active || !active.watching) return null;
  const started = Number(active.watchStartedAt) || Date.now();
  const deadline = started + WATCH_MS;
  const timer = setInterval(() => {
    const live = readJson(path.join(root, "active.json"));
    if (!live || !live.watching) {
      clearInterval(timer);
      return;
    }
    if (Date.now() < deadline) return;
    rollbackActive(userDataDir);
    clearInterval(timer);
    if (typeof onRollback === "function") onRollback();
    relaunchApp();
  }, 2000);
  return timer;
}

module.exports = {
  runningBuildRecord,
  packagedRuntimeFingerprint,
  clearActiveBundle,
  downloadFile,
  sha256File,
  stageBundle,
  confirmBoot,
  startBootWatch,
  rollbackActive,
  relaunchApp,
  launchInstaller,
  updateDestName,
};