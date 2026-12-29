"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

function sha256File(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function productionDependencyLines(pkg) {
  const deps = { ...(pkg.dependencies || {}) };
  return Object.keys(deps)
    .sort()
    .map((name) => `${name}@${String(deps[name])}`);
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
    `deps:${productionDependencyLines(pkg).join(",")}`,
  ];
  const contentFiles = [
    path.join(root, "src", "bootstrap.js"),
    path.join(root, "build", "GameWindow.exe"),
  ];
  for (const file of contentFiles) {
    if (!fs.existsSync(file)) continue;
    inputs.push(`${path.basename(file)}:${sha256File(file)}`);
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
};