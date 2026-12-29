"use strict";

const RELEASES_URL = "https://api.github.com/repos/MatthewBento/mayhem-notes/releases/latest";
const RELEASES_PAGE = "https://github.com/MatthewBento/mayhem-notes/releases";

function parseVersion(value) {
  const text = String(value || "")
    .trim()
    .replace(/^v/i, "");
  const parts = text.split(".").map((part) => Number.parseInt(part, 10));
  if (!parts.length || parts.some((part) => !Number.isFinite(part))) return null;
  while (parts.length < 3) parts.push(0);
  return parts.slice(0, 3);
}

function compareVersions(left, right) {
  const a = parseVersion(left);
  const b = parseVersion(right);
  if (!a || !b) return 0;
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) return 1;
    if (a[i] < b[i]) return -1;
  }
  return 0;
}

function isNewerVersion(latest, current) {
  return compareVersions(latest, current) > 0;
}

function detectInstallKind(env = process.env, packaged = false) {
  if (env.PORTABLE_EXECUTABLE_DIR || env.PORTABLE_EXECUTABLE_FILE) return "portable";
  if (packaged) return "setup";
  return "dev";
}

function assetNameFor(kind, version) {
  const ver = String(version || "").replace(/^v/i, "");
  if (kind === "portable") return `MayhemNotes-Portable-${ver}.exe`;
  return `MayhemNotes-Setup-${ver}.exe`;
}

function pickReleaseAsset(release, kind) {
  const assets = Array.isArray(release && release.assets) ? release.assets : [];
  const version = String((release && (release.tag_name || release.name)) || "").replace(/^v/i, "");
  const wanted = assetNameFor(kind === "portable" ? "portable" : "setup", version);
  const exact = assets.find((asset) => asset && asset.name === wanted);
  if (exact) return exact;
  const needle = kind === "portable" ? /portable/i : /setup/i;
  return assets.find((asset) => asset && needle.test(String(asset.name || "")) && /\.exe$/i.test(asset.name)) || null;
}

function interpretRelease(release, currentVersion, kind) {
  if (!release || typeof release !== "object") {
    return { ok: false, available: false, message: "Couldn't read the latest GitHub release." };
  }
  const latest = String(release.tag_name || release.name || "").replace(/^v/i, "");
  if (!parseVersion(latest)) {
    return { ok: false, available: false, message: "The latest release is missing a version number." };
  }
  const available = isNewerVersion(latest, currentVersion);
  const asset = pickReleaseAsset(release, kind === "portable" ? "portable" : "setup");
  return {
    ok: true,
    available,
    currentVersion: String(currentVersion || ""),
    latestVersion: latest,
    notes: String(release.body || "").trim(),
    pageUrl: release.html_url || RELEASES_PAGE,
    downloadUrl: (asset && asset.browser_download_url) || "",
    assetName: (asset && asset.name) || "",
    kind: kind || "setup",
    message: available
      ? `Mayhem Notes ${latest} is out.`
      : `You're on the latest version (${currentVersion}).`,
  };
}

function updateBannerCopy(update) {
  if (!update || !update.available) return null;
  const version = update.latestVersion || "";
  const tag = update.shortCommit ? `${version} (${update.shortCommit})` : version;
  if (update.status === "downloading") {
    return {
      title: `Downloading Mayhem Notes ${tag}`,
      detail: update.progress ? `${Math.round(update.progress)}%` : update.message || "This stays in the background.",
      action: "",
    };
  }
  if (update.updateMode === "bundle") {
    return {
      title: `Mayhem Notes ${tag} is ready`,
      detail: update.status === "downloaded" ? "Restart when you're free." : "A small app update is available.",
      action: update.status === "downloaded" ? "Restart now" : "Download update",
    };
  }
  if (update.kind === "portable") {
    return {
      title: `Mayhem Notes ${tag} is ready`,
      detail: "Download the new portable build and switch over.",
      action: update.status === "downloaded" ? "Switch now" : "Download update",
    };
  }
  if (update.status === "downloaded") {
    return {
      title: `Mayhem Notes ${tag} is ready`,
      detail: "Run the installer when you're free.",
      action: "Open installer",
    };
  }
  return {
    title: `Mayhem Notes ${tag} is ready`,
    detail: "Download the installer when you're free.",
    action: "Download and install",
  };
}

module.exports = {
  RELEASES_URL,
  RELEASES_PAGE,
  parseVersion,
  compareVersions,
  isNewerVersion,
  detectInstallKind,
  assetNameFor,
  pickReleaseAsset,
  interpretRelease,
  updateBannerCopy,
};
