"use strict";
const { BrowserWindow, screen } = require("electron");
const path = require("path");
const { panelModel, withAvoidAlert } = require("../shared/scoutPanel");
const { scoutBounds } = require("./gameWindow");

let win, last, revision = 0, ready, saved, locating;
const headerHeight = 30;

function panelBounds(model, previous, client) {
  const display = previous || client
    ? screen.getDisplayMatching(previous || client)
    : screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const area = display.workArea;
  const width = Math.min(750, area.width);
  // scout.html hides the column headings for teams with no revealed players.
  const teamHeight = (rows) => (rows.length ? 22 + rows.length * 26 : 24);
  const alertHeight = model.avoidAlert && model.avoidAlert.length ? 30 + model.avoidAlert.length * 22 : 0;
  const height = Math.min(area.height, 2 + headerHeight + 24 + alertHeight + teamHeight(model.allies) + teamHeight(model.enemies));
  const right = area.x + area.width - width;
  const bottom = area.y + area.height - height;
  return {
    width,
    height,
    x: Math.max(area.x, Math.min(previous?.x ?? right - 10, right)),
    y: Math.max(area.y, Math.min(previous?.y ?? area.y + 10, bottom)),
  };
}

// A click-through window cannot receive a native drag. Enable input only over the title.
function watchHeader(panel) {
  let ignoring = null;
  const check = () => {
    if (panel.isDestroyed() || !panel.isVisible()) return;
    const cursor = screen.getCursorScreenPoint();
    const { x, y, width } = panel.getBounds();
    const outside = cursor.x < x || cursor.x >= x + width || cursor.y < y || cursor.y >= y + headerHeight;
    if (outside !== ignoring) {
      ignoring = outside;
      panel.setIgnoreMouseEvents(ignoring);
    }
  };
  check();
  const timer = setInterval(check, 40);
  panel.once("closed", () => clearInterval(timer));
}

function close() {
  revision++;
  if (win && !win.isDestroyed()) {
    saved = win.getBounds();
    if (typeof win.hide === "function") {
      if (win.isVisible()) win.hide();
      return;
    }
    win.destroy();
  }
  win = null;
  last = "";
}

function destroy() {
  revision++;
  if (win && !win.isDestroyed()) {
    saved = win.getBounds();
    win.destroy();
  }
  win = null;
  last = "";
}

async function update(snapshot, enabled) {
  const baseModel = enabled && panelModel(snapshot);
  const model = baseModel && typeof withAvoidAlert === "function" ? withAvoidAlert(baseModel, snapshot && snapshot.avoidAlert) : baseModel;
  if (!model) return close();
  const token = ++revision;
  if (!win || win.isDestroyed()) {
    // League is only a hint for the initial monitor, even if it loses focus.
    // Progressive lobby updates can arrive while the native helper is still running.
    if (!saved && !locating) {
      locating = scoutBounds().catch(() => null).finally(() => { locating = null; });
    }
    const client = saved ? null : await locating;
    if (revision !== token) return;
    last = "";
    win = new BrowserWindow({
      ...panelBounds(model, saved, client),
      show: false,
      frame: false,
      focusable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      resizable: false,
      backgroundColor: "#0b1624",
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        preload: path.join(__dirname, "scoutPreload.js"),
      },
    });
    watchHeader(win);
    ready = win.loadFile(path.join(__dirname, "../renderer/scout.html"));
  }
  await ready;
  if (revision !== token || win.isDestroyed()) return;
  const key = JSON.stringify(model);
  if (key !== last) {
    const current = win.getBounds();
    const rect = panelBounds(model, current);
    if (current.height !== rect.height || current.width !== rect.width) win.setBounds(rect);
    win.webContents.send("scout", model);
    last = key;
  }
  if (!win.isVisible()) win.showInactive();
}

module.exports = { update, close, destroy };
