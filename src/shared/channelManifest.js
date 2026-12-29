"use strict";

const CHANNEL_MANIFEST_URL =
  "https://github.com/MatthewBento/mayhem-notes/releases/download/continuous/manifest.json";
const CHANNEL_RELEASE_PAGE =
  "https://github.com/MatthewBento/mayhem-notes/releases/tag/continuous";

const { parseVersion, compareVersions } = require("./updates");

function parseManifest(data) {
  if (!data || typeof data !== "object" || data.schema !== 1) return null;
  const version = String(data.version || "").trim();
  if (!parseVersion(version)) return null;
  const build = Number(data.build);
  if (!Number.isFinite(build) || build < 0) return null;
  const commit = String(data.commit || "").trim();
  if (!/^[a-f0-9]{7,40}$/i.test(commit)) return null;
  const runtimeFingerprint = String(data.runtimeFingerprint || "").trim();
  if (!/^[a-f0-9]{64}$/i.test(runtimeFingerprint)) return null;
  function readAsset(key) {
    const row = data[key];
    if (!row || typeof row !== "object") return null;
    const url = String(row.url || "").trim();
    const sha256 = String(row.sha256 || "").toLowerCase();
    const size = Number(row.size);
    if (!url || !/^[a-f0-9]{64}$/.test(sha256) || !Number.isFinite(size) || size <= 0) return null;
    const name = String(row.name || "").trim();
    return { url, sha256, size, name };
  }
  const portable = readAsset("portable");
  const setup = readAsset("setup");
  const bundle = readAsset("bundle");
  if (!portable) return null;
  return {
    schema: 1,
    version,
    build,
    commit: commit.toLowerCase(),
    shortCommit: commit.slice(0, 7).toLowerCase(),
    builtAt: String(data.builtAt || ""),
    runtimeFingerprint: runtimeFingerprint.toLowerCase(),
    portable,
    setup,
    bundle,
    pageUrl: CHANNEL_RELEASE_PAGE,
  };
}

function installBuildRecord(record) {
  if (!record || typeof record !== "object") return { version: "0.0.0", build: 0, commit: "" };
  const version = String(record.version || "0.0.0");
  const build = Number(record.build);
  return {
    version,
    build: Number.isFinite(build) && build >= 0 ? build : 0,
    commit: String(record.commit || "").toLowerCase(),
    runtimeFingerprint: String(record.runtimeFingerprint || "").toLowerCase(),
  };
}

function isNewerChannelBuild(latest, current) {
  const cur = installBuildRecord(current);
  const next = installBuildRecord(latest);
  const versionCmp = compareVersions(next.version, cur.version);
  if (versionCmp > 0) return true;
  if (versionCmp < 0) return false;
  if (next.build > cur.build) return true;
  return false;
}

function interpretChannelManifest(manifest, current, kind, localRuntimeFingerprint) {
  const parsed = parseManifest(manifest);
  if (!parsed) {
    return { ok: false, available: false, message: "Couldn't read the update manifest." };
  }
  const installed = installBuildRecord(current);
  const available = isNewerChannelBuild(parsed, installed);
  const sameRuntime =
    Boolean(localRuntimeFingerprint) &&
    parsed.runtimeFingerprint === String(localRuntimeFingerprint).toLowerCase();
  const canBundle = Boolean(sameRuntime && parsed.bundle);
  const exeAsset =
    kind === "portable" ? parsed.portable : parsed.setup || parsed.portable;
  return {
    ok: true,
    available,
    channel: true,
    currentVersion: installed.version,
    currentBuild: installed.build,
    latestVersion: parsed.version,
    latestBuild: parsed.build,
    shortCommit: parsed.shortCommit,
    commit: parsed.commit,
    runtimeFingerprint: parsed.runtimeFingerprint,
    canBundle,
    bundle: canBundle ? parsed.bundle : null,
    downloadUrl: (exeAsset && exeAsset.url) || "",
    assetName: (exeAsset && exeAsset.name) || "",
    pageUrl: parsed.pageUrl,
    manifest: parsed,
    kind: kind || "setup",
    message: available
      ? `Mayhem Notes ${parsed.version} (${parsed.shortCommit}) is out.`
      : `You're on the latest build (${installed.version}${installed.build ? ` #${installed.build}` : ""}).`,
  };
}

function buildLabel(record) {
  const row = installBuildRecord(record);
  const parts = [row.version];
  if (row.build) parts.push(`#${row.build}`);
  if (row.commit) parts.push(row.commit.slice(0, 7));
  return parts.join(" · ");
}

module.exports = {
  CHANNEL_MANIFEST_URL,
  CHANNEL_RELEASE_PAGE,
  parseManifest,
  installBuildRecord,
  isNewerChannelBuild,
  interpretChannelManifest,
  buildLabel,
};