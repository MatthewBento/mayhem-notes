"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

function sha256File(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function lockedProductionDependencyLines(root, pkg) {
  const deps = { ...(pkg.dependencies || {}) };
  const lockFile = path.join(root, "package-lock.json");
  let lock = null;
  if (fs.existsSync(lockFile)) {
    try {
      lock = JSON.parse(fs.readFileSync(lockFile, "utf8"));
    } catch (_error) {
      lock = null;
    }
  }
  return Object.keys(deps)
    .sort()
    .map((name) => {
      const locked =
        lock && lock.packages && lock.packages[`node_modules/${name}`]
          ? lock.packages[`node_modules/${name}`].version
          : "";
      return `${name}@${locked || String(deps[name])}`;
    });
}

function readElectronVersion(root) {
  const lock = path.join(root, "package-lock.json");
  if (fs.existsSync(lock)) {
    try {
      const data = JSON.parse(fs.readFileSync(lock, "utf8"));
      const pkg = data.packages && data.packages["node_modules/electron"];
      if (pkg && pkg.version) return String(pkg.version);
    } catch (_error) {
      /* ignore */
    }
  }
  const electronPkg = path.join(root, "node_modules", "electron", "package.json");
  if (fs.existsSync(electronPkg)) {
    return String(JSON.parse(fs.readFileSync(electronPkg, "utf8")).version);
  }
  return "";
}

function runtimeFingerprintInputs(root) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const inputs = [
    `electron:${readElectronVersion(root)}`,
    `deps:${lockedProductionDependencyLines(root, pkg).join(",")}`,
  ];
  const relativeFiles = [
    "src/bootstrap.js",
    "scripts/GameWindow.cs",
    "scripts/window-helper.js",
    "src/shared/bootstrapResolve.js",
    "src/shared/appPaths.js",
    "src/shared/channelState.js",
    "src/shared/runtimeFingerprint.js",
    "src/shared/channelManifest.js",
  ];
  for (const rel of relativeFiles) {
    const file = path.join(root, rel);
    if (!fs.existsSync(file)) continue;
    inputs.push(`${rel}:${sha256File(file)}`);
  }
  const helper = path.join(root, "build", "GameWindow.exe");
  if (fs.existsSync(helper)) {
    inputs.push(`build/GameWindow.exe:${sha256File(helper)}`);
  }
  return inputs;
}

function computeRuntimeFingerprint(root) {
  return crypto.createHash("sha256").update(runtimeFingerprintInputs(root).join("|")).digest("hex");
}

function readChannelBuildMeta(root) {
  const file = path.join(root, "build", "channel-build.json");
  try {
    const meta = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!meta || typeof meta !== "object") return null;
    const build = Number(meta.build);
    if (!Number.isFinite(build) || build < 0) return null;
    return {
      version: String(meta.version || ""),
      build,
      commit: String(meta.commit || "").toLowerCase(),
      runtimeFingerprint: String(meta.runtimeFingerprint || "").toLowerCase(),
      electronVersion: String(meta.electronVersion || ""),
      builtAt: String(meta.builtAt || ""),
    };
  } catch (_error) {
    return null;
  }
}

module.exports = {
  computeRuntimeFingerprint,
  readChannelBuildMeta,
  runtimeFingerprintInputs,
  readElectronVersion,
  lockedProductionDependencyLines,
};