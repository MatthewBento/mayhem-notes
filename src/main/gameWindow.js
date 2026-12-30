"use strict";

const { app, screen } = require("electron");
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const run = require("util").promisify(execFile);
const readline = require("readline");
const { lockfileCandidates } = require("../shared/lockfile");
const { readHudScale } = require("../shared/hud");

function helperPath() {
  return app.isPackaged ? path.join(process.resourcesPath, "GameWindow.exe")
    : path.join(__dirname, "../../build/GameWindow.exe");
}

let scaleCache = { path: "", mtimeMs: 0, value: null };

function gameCfgPath() {
  const dir = require("./lcu").clientDirectory();
  const files = dir ? [path.join(dir, "lockfile")] : lockfileCandidates().filter((file) => fs.existsSync(file));
  for (const file of files) {
    const cfg = path.join(path.dirname(file), "Config", "game.cfg");
    if (fs.existsSync(cfg)) return cfg;
  }
  return "";
}

function configScale() {
  const cfg = gameCfgPath();
  if (!cfg) return null;
  try {
    const mtimeMs = fs.statSync(cfg).mtimeMs;
    if (scaleCache.path === cfg && scaleCache.mtimeMs === mtimeMs) return scaleCache.value;
    const value = readHudScale(fs.readFileSync(cfg, "utf8"));
    scaleCache = { path: cfg, mtimeMs, value: value != null ? value : null };
    return scaleCache.value;
  } catch {
    return scaleCache.path === cfg ? scaleCache.value : null;
  }
}

function hwndFromHandle(nativeHandle) {
  if (!nativeHandle || !nativeHandle.length) return "";
  if (nativeHandle.length >= 8) return nativeHandle.readBigUInt64LE(0).toString();
  return String(nativeHandle.readUInt32LE(0));
}

function parseWindowLine(stdout) {
  const parts = stdout.trim().split(/\s+/).map(Number);
  if (parts.length < 4 || !(parts[2] > 0 && parts[3] > 0)) {
    return { active: false, detected: false, bounds: null };
  }
  const active = parts.length >= 5 ? parts[4] === 1 : true;
  const bounds = screen.screenToDipRect(null, { x: parts[0], y: parts[1], width: parts[2], height: parts[3] });
  return { active, detected: true, bounds };
}

async function gameFocusSample() {
  let bounds = screen.getPrimaryDisplay().bounds;
  let active = true;
  let detected = false;
  if (process.platform === "win32" && fs.existsSync(helperPath())) {
    const { stdout } = await run(helperPath(), [], { windowsHide: true, timeout: 1500 });
    const parsed = parseWindowLine(stdout);
    active = parsed.active;
    detected = parsed.detected;
    if (parsed.bounds) bounds = parsed.bounds;
    else active = false;
  }
  return { active, detected, bounds, scale: configScale() };
}

async function gameWindow() {
  const sample = await gameFocusSample();
  return { ...sample };
}

let focusChild = null;
let focusLineHandler = null;
let focusExitHandler = null;
let focusRestartTimer = null;
let focusRestartDelay = 200;

function stopFocusWatch() {
  if (focusRestartTimer) {
    clearTimeout(focusRestartTimer);
    focusRestartTimer = null;
  }
  if (focusChild) {
    focusChild.removeAllListeners();
    try {
      focusChild.kill();
    } catch {
      /* already gone */
    }
    focusChild = null;
  }
  focusLineHandler = null;
  focusExitHandler = null;
}

function scheduleFocusWatchRestart() {
  if (focusRestartTimer || !focusExitHandler) return;
  focusRestartTimer = setTimeout(() => {
    focusRestartTimer = null;
    if (typeof focusExitHandler === "function") startFocusWatch(focusLineHandler, focusExitHandler);
  }, focusRestartDelay);
  focusRestartDelay = Math.min(focusRestartDelay * 2, 4000);
}

function startFocusWatch(onLine, onExit) {
  stopFocusWatch();
  if (process.platform !== "win32" || !fs.existsSync(helperPath())) return false;
  focusLineHandler = onLine;
  focusExitHandler = onExit;
  const child = execFile(helperPath(), ["focuswatch"], { windowsHide: true, timeout: 0 });
  focusChild = child;
  child.on("error", () => {
    stopFocusWatch();
    if (typeof onExit === "function") onExit();
  });
  child.on("close", () => {
    const exited = focusChild === child;
    focusChild = null;
    if (exited && typeof onExit === "function") {
      scheduleFocusWatchRestart();
      onExit();
    }
  });
  const iface = readline.createInterface({ input: child.stdout });
  iface.on("line", (line) => {
    const parsed = parseWindowLine(line);
    if (!parsed.detected) return;
    focusRestartDelay = 200;
    onLine({ active: parsed.active, detected: true, bounds: parsed.bounds, scale: configScale() });
  });
  return true;
}

async function applyClickThrough(nativeHandle) {
  if (process.platform !== "win32") return false;
  const helper = helperPath();
  const hwnd = hwndFromHandle(nativeHandle);
  if (!hwnd || !fs.existsSync(helper)) return false;
  await run(helper, ["clickthrough", hwnd], { windowsHide: true, timeout: 1500 });
  return true;
}

function watchCards(frame, onGone, onChanged, regions) {
  if (process.platform !== "win32" || !fs.existsSync(helperPath())) return null;
  const args = [frame.center, frame.pitch, frame.top,
    ...regions.map(r => r.x), regions[0].width, regions[0].y, regions[0].height]
    .map(n => String(Math.round(n * 10000)));
  const child = execFile(helperPath(), ["watch", ...args], { windowsHide: true, timeout: 75000 });
  child.on("error", () => {}); // Periodic screen checks remain available.
  readline.createInterface({ input: child.stdout }).on("line", (line) => {
    if (line === "gone") onGone();
    else if (/^changed ([1-9]|1[0-5])$/.test(line)) onChanged(Number(line.slice(8)));
  });
  return child;
}

async function scoutBounds() {
  if (process.platform !== "win32") return null;
  const { stdout } = await run(helperPath(), ["scout"], { windowsHide: true, timeout: 1000 });
  const [x, y, width, height] = stdout.trim().split(/\s+/).map(Number);
  return width >= 640 && height >= 480 ? screen.screenToDipRect(null, { x, y, width, height }) : null;
}

function resetScaleCacheForTests() {
  scaleCache = { path: "", mtimeMs: 0, value: null };
}

module.exports = {
  scoutBounds,
  watchCards,
  gameWindow,
  gameFocusSample,
  startFocusWatch,
  stopFocusWatch,
  parseWindowLine,
  applyClickThrough,
  hwndFromHandle,
  configScale,
  resetScaleCacheForTests,
};
