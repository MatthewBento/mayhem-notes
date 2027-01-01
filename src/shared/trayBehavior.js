"use strict";

function shouldHideToTrayOnClose({ isQuitting = false, headless = false, simDesktop = false, screenshotPath = "" } = {}) {
  if (isQuitting || headless || simDesktop || Boolean(screenshotPath)) return false;
  return true;
}

function defaultStartWithWindows(installKind) {
  return installKind === "setup";
}

function resolveStartWithWindows(settingValue, installKind) {
  if (typeof settingValue === "boolean") return settingValue;
  return defaultStartWithWindows(installKind);
}

function shouldStartHidden(argv = []) {
  if (!Array.isArray(argv)) return false;
  return argv.includes("--tray") || argv.includes("--hidden");
}

function loginItemOptions(enabled) {
  const openAtLogin = Boolean(enabled);
  return {
    openAtLogin,
    args: openAtLogin ? ["--tray"] : [],
  };
}

module.exports = {
  shouldHideToTrayOnClose,
  defaultStartWithWindows,
  resolveStartWithWindows,
  shouldStartHidden,
  loginItemOptions,
};
