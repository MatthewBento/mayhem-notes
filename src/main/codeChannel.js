"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const https = require("https");
const { pipeline } = require("node:stream/promises");
const { createReadStream, createWriteStream } = require("fs");
const { app } = require("electron");
const { channelDir, packagedRoot } = require("../shared/appPaths");
const { installBuildRecord } = require("../shared/channelManifest");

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

function runtimeFingerprintFromPackage() {
  const root = packagedRoot();
  const parts = [String(require(path.join(root, "package.json")).version)];
  const electronVersion = require(path.join(root, "node_modules", "electron", "package.json")).version;
  parts.push("electron:" + electronVersion);
  const helper = path.join(root, "build", "GameWindow.exe");
  if (fs.existsSync(helper)) {
    const stat = fs.statSync(helper);
    parts.push(`gamewindow:${stat.size}:${Math.floor(stat.mtimeMs)}`);
  } else if (app.isPackaged) {
    const packagedHelper = path.join(process.resourcesPath, "GameWindow.exe");
    if (fs.existsSync(packagedHelper)) {
      const stat = fs.statSync(packagedHelper);
      parts.push(`gamewindow:${stat.size}:${Math.floor(stat.mtimeMs)}`);
    }
  }
  return crypto.createHash("sha256").update(parts.join("|")).digest("hex");
}

function packagedBuildMeta() {
  const file = path.join(packagedRoot(), "build", "channel-build.json");
  const meta = readJson(file);
  if (!meta || typeof meta !== "object") return null;
  const build = Number(meta.build);
  if (!Number.isFinite(build) || build < 0) return null;
  return {
    version: String(meta.version || app.getVersion()),
    build,
    commit: String(meta.commit || "").toLowerCase(),
  };
}

function loadInstallRecord(userDataDir) {
  const root = channelDir(userDataDir);
  const file = path.join(root, "install.json");
  let record = readJson(file);
  const packaged = packagedBuildMeta();
  if (!record) {
    record = {
      version: (packaged && packaged.version) || app.getVersion(),
      build: (packaged && packaged.build) || 0,
      commit: (packaged && packaged.commit) || "",
      runtimeFingerprint: runtimeFingerprintFromPackage(),
    };
    writeJson(file, record);
  }
  return installBuildRecord(record);
}

function saveInstallRecord(userDataDir, patch) {
  const root = channelDir(userDataDir);
  const file = path.join(root, "install.json");
  const next = { ...readJson(file), ...patch };
  writeJson(file, next);
  return installBuildRecord(next);
}

function bundleDir(userDataDir, commit) {
  return path.join(channelDir(userDataDir), "bundles", commit);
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
  const finalDir = bundleDir(userDataDir, commit);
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
  saveInstallRecord(userDataDir, {
    version: next.version,
    build: next.build,
    commit: next.commit,
    runtimeFingerprint: next.runtimeFingerprint || runtimeFingerprintFromPackage(),
  });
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
  }, 2000);
  return timer;
}

module.exports = {
  runtimeFingerprintFromPackage,
  loadInstallRecord,
  saveInstallRecord,
  downloadFile,
  sha256File,
  stageBundle,
  confirmBoot,
  startBootWatch,
  rollbackActive,
};