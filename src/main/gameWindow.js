"use strict";

const { app, screen } = require("electron");
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const run = require("util").promisify(execFile);
const { lockfileCandidates } = require("../shared/lockfile");
const { readHudScale } = require("../shared/hud");

function helperPath() {
  return app.isPackaged ? path.join(process.resourcesPath, "GameWindow.exe")
    : path.join(__dirname, "../../build/GameWindow.exe");
}

function configScale() {
  const dir = require("./lcu").clientDirectory();
  const files = dir ? [path.join(dir, "lockfile")] : lockfileCandidates().filter(file => fs.existsSync(file));
  for (const file of files) {
    try {
      const cfg = path.join(path.dirname(file), "Config", "game.cfg");
      const value = readHudScale(fs.readFileSync(cfg, "utf8"));
      if (value != null) return value;
    } catch { /* Try the next active installation. */ }
  }
  return null;
}

function hwndFromHandle(nativeHandle) {
  if (!nativeHandle || !nativeHandle.length) return "";
  if (nativeHandle.length >= 8) return nativeHandle.readBigUInt64LE(0).toString();
  return String(nativeHandle.readUInt32LE(0));
}

async function gameWindow() {
  const helper = helperPath();
  let bounds = screen.getPrimaryDisplay().bounds;
  let active = true;
  let detected = false;
  if (process.platform === "win32" && fs.existsSync(helper)) {
    const { stdout } = await run(helper, [], { windowsHide: true, timeout: 1500 });
    const [x, y, width, height, visible] = stdout.trim().split(/\s+/).map(Number);
    if (width > 0 && height > 0) {
      active = visible === 1;
      detected = true;
      if (active) bounds = screen.screenToDipRect(null, { x, y, width, height });
    } else active = false;
  }
  return { active, detected, bounds, scale: configScale() };
}

async function applyClickThrough(nativeHandle) {
  if (process.platform !== "win32") return false;
  const helper = helperPath();
  const hwnd = hwndFromHandle(nativeHandle);
  if (!hwnd || !fs.existsSync(helper)) return false;
  await run(helper, ["clickthrough", hwnd], { windowsHide: true, timeout: 1500 });
  return true;
}

function watchCards(frame, onGone, onChanged) {
  if (process.platform !== "win32" || !fs.existsSync(helperPath())) return null;
  const args = [frame.center, frame.pitch, frame.top].map(n => String(Math.round(n * 10000)));
  const child = execFile(helperPath(), ["watch", ...args], {windowsHide:true, timeout:75000});
  child.on("error", () => {}); // Periodic screen checks remain available.
  require("readline").createInterface({input:child.stdout}).on("line", line => {
    if (line === "gone") onGone();
    else if (/^changed [1-7]$/.test(line)) onChanged(Number(line.slice(-1)));
  });
  return child;
}

async function scoutBounds() {
  if (process.platform !== "win32") return null;
  const {stdout}=await run(helperPath(),["scout"],{windowsHide:true,timeout:1000});
  const [x,y,width,height]=stdout.trim().split(/\s+/).map(Number);
  return width>=640 && height>=480 ? screen.screenToDipRect(null,{x,y,width,height}) : null;
}

module.exports = { scoutBounds, watchCards, gameWindow, applyClickThrough, hwndFromHandle };
