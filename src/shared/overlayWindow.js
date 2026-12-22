"use strict";

// Click-through overlay flags. `{ forward: true }` installs a Windows mouse
// hook that fights League's raw input and must never be used.
const IGNORE_MOUSE_EVENTS = true;

function overlayWindowOptions({ sim = false, x = 0, y = 0, width = 1920, height = 1080 } = {}) {
  return {
    x,
    y,
    width,
    height,
    frame: false,
    transparent: !sim,
    backgroundColor: sim ? "#0b1218" : "#00000000",
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    hasShadow: false,
    show: false,
    acceptFirstMouse: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  };
}

function overlayIgnoreMouseEvents() {
  return { ignore: IGNORE_MOUSE_EVENTS, forward: false };
}

function boundsEqual(a, b) {
  if (!a || !b) return false;
  return Number(a.x) === Number(b.x)
    && Number(a.y) === Number(b.y)
    && Number(a.width) === Number(b.width)
    && Number(a.height) === Number(b.height);
}

function shouldApplyBounds(current, next) {
  return Boolean(next) && !boundsEqual(current, next);
}

function overlayAlwaysOnTopLevel() {
  return "screen-saver";
}

const WIN_CLICKTHROUGH_STYLES = {
  WS_EX_TRANSPARENT: 0x00000020,
  WS_EX_TOOLWINDOW: 0x00000080,
  WS_EX_LAYERED: 0x00080000,
  WS_EX_NOACTIVATE: 0x08000000,
};

function clickThroughExStyle(existing = 0) {
  return existing
    | WIN_CLICKTHROUGH_STYLES.WS_EX_TRANSPARENT
    | WIN_CLICKTHROUGH_STYLES.WS_EX_TOOLWINDOW
    | WIN_CLICKTHROUGH_STYLES.WS_EX_LAYERED
    | WIN_CLICKTHROUGH_STYLES.WS_EX_NOACTIVATE;
}

module.exports = {
  overlayWindowOptions,
  overlayIgnoreMouseEvents,
  boundsEqual,
  shouldApplyBounds,
  overlayAlwaysOnTopLevel,
  WIN_CLICKTHROUGH_STYLES,
  clickThroughExStyle,
};
