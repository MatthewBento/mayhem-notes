"use strict";

const fs = require("fs");
const path = require("path");
const https = require("https");
const { pipeline } = require("node:stream/promises");
const { app, shell } = require("electron");
const {
  RELEASES_URL,
  detectInstallKind,
  interpretRelease,
  isNewerVersion,
} = require("../shared/updates");
const {
  CHANNEL_MANIFEST_URL,
  interpretChannelManifest,
  buildLabel,
} = require("../shared/channelManifest");
const codeChannel = require("./codeChannel");

async function releaseResponse(url, headers, timeout, redirects = 5) {
  const response = await new Promise((resolve, reject) => {
    const request = https.get(url, { headers: { "User-Agent": "mayhem-notes", ...headers } }, resolve);
    request.on("error", reject);
    request.setTimeout(timeout, () => request.destroy(new Error("Update request timed out")));
  });
  if (response.statusCode === 200) return response;
  response.destroy();
  const location = response.headers.location;
  if (response.statusCode >= 300 && response.statusCode < 400 && location) {
    if (!redirects) throw new Error("Too many update redirects");
    return releaseResponse(new URL(location, url), headers, timeout, redirects - 1);
  }
  throw new Error(`GitHub returned ${response.statusCode}`);
}

async function fetchJson(url) {
  const response = await releaseResponse(url, { Accept: "application/vnd.github+json" }, 8000);
  const chunks = [];
  for await (const chunk of response) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function downloadFile(url, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const response = await releaseResponse(url, {}, 30000);
  await pipeline(response, fs.createWriteStream(dest));
}

function createUpdater(options = {}) {
  const packagedVersion = options.currentVersion || app.getVersion();
  const kind = detectInstallKind(process.env, app.isPackaged);
  const userDataDir = options.userDataDir || app.getPath("userData");
  const installRecord = () => codeChannel.runningBuildRecord();
  const running = installRecord();
  // Incremental updates can advance the running code without replacing the executable.
  const currentVersion = isNewerVersion(running.version, packagedVersion) ? running.version : packagedVersion;
  const localRuntime = () => codeChannel.packagedRuntimeFingerprint();
  let state = {
    kind,
    currentVersion,
    currentBuild: running.build,
    buildLabel: buildLabel(running),
    available: false,
    checking: false,
    status: "idle",
    message: "",
    latestVersion: "",
    latestBuild: 0,
    shortCommit: "",
    updateMode: "",
    downloadUrl: "",
    pageUrl: "",
    localFile: "",
    progress: 0,
  };
  let activeManifest = null;
  let releaseOffer = null;
  let downloadGeneration = 0;

  function snapshot() {
    const record = installRecord();
    return {
      ...state,
      currentBuild: record.build,
      buildLabel: buildLabel(record),
    };
  }

  function emit() {
    if (typeof options.onChange === "function") options.onChange(snapshot());
  }

  function setState(patch) {
    state = { ...state, ...patch };
    emit();
    return snapshot();
  }

  function sameOffer(a, b) {
    return Boolean(
      a &&
        b &&
        a.latestVersion === b.latestVersion &&
        a.latestBuild === b.latestBuild &&
        a.commit === b.commit &&
        a.downloadUrl === b.downloadUrl,
    );
  }

  async function checkChannel() {
    const manifest = await fetchJson(CHANNEL_MANIFEST_URL);
    const interpreted = interpretChannelManifest(manifest, installRecord(), kind, localRuntime());
    if (!interpreted.ok) return interpreted;
      activeManifest = interpreted.manifest;
      releaseOffer = null;
      interpreted.updateMode = interpreted.canBundle ? "bundle" : "full";
      return interpreted;
  }

  async function checkReleaseFallback() {
    const release = await fetchJson(RELEASES_URL);
    return interpretRelease(release, currentVersion, kind);
  }

  async function check() {
    if (state.checking || state.status === "downloading") return snapshot();
    setState({ checking: true, message: "Checking for updates…" });
    try {
      const interpreted = await checkChannel();
      if (!interpreted.ok) {
        return setState({
          checking: false,
          status: "error",
          available: false,
          message: interpreted.message || "Couldn't check continuous updates.",
        });
      }
      let offer = interpreted;
      releaseOffer = null;
      if (!interpreted.available) {
        try {
          const fallback = await checkReleaseFallback();
          if (fallback.available) {
            offer = { ...fallback, channel: false, updateMode: "full" };
            activeManifest = null;
            releaseOffer = fallback;
          }
        } catch (_error) {
          /* keep channel "up to date" result */
        }
      }
      const sameAsset =
        sameOffer(
          {
            latestVersion: state.latestVersion,
            latestBuild: state.latestBuild,
            commit: activeManifest && activeManifest.commit,
            downloadUrl: state.downloadUrl,
          },
          {
            latestVersion: offer.latestVersion,
            latestBuild: offer.latestBuild,
            commit: activeManifest && activeManifest.commit,
            downloadUrl: offer.downloadUrl,
          },
        ) && state.updateMode === offer.updateMode;
      const ready = sameAsset && state.status === "downloaded";
      setState({
        localFile: sameAsset ? state.localFile : "",
        progress: sameAsset ? state.progress : 0,
        checking: false,
        available: Boolean(offer.available),
        latestVersion: offer.latestVersion || "",
        latestBuild: offer.latestBuild || 0,
        shortCommit: offer.shortCommit || (activeManifest && activeManifest.shortCommit) || "",
        updateMode: offer.updateMode || "",
        downloadUrl: offer.downloadUrl || "",
        pageUrl: offer.pageUrl || "",
        assetName: offer.assetName || "",
        status: !offer.available ? "idle" : ready ? "downloaded" : "available",
        message: offer.message,
      });
      return snapshot();
    } catch (error) {
      return setState({
        checking: false,
        status: "error",
        available: false,
        message: error.message || "Couldn't check continuous updates.",
      });
    }
  }

  async function switchPortable(file) {
    try {
      setState({ status: "downloading", message: "Testing update in a separate profile…" });
      await require("./portableCheck").probe(file, path.dirname(file));
      if (!app.isPackaged) return setState({ status: "downloaded", message: "Portable startup test passed." });
      if (options.busy?.()) return setState({ status: "downloaded", message: "Wait until after the game to switch." });
      const portableOuter = process.env.PORTABLE_EXECUTABLE_FILE;
      const token = require("crypto").randomBytes(16).toString("hex");
      if (portableOuter) {
        if (path.resolve(portableOuter) === path.resolve(file)) throw Error("Update path collision");
        await require("./portableCheck").launch(portableOuter, ["--watch-start", token]);
        codeChannel.clearActiveBundle(userDataDir);
        app.relaunch({ execPath: file, args: ["--confirm-start", token] });
      } else {
        codeChannel.clearActiveBundle(userDataDir);
        app.relaunch({ execPath: file, args: [] });
      }
      app.quit();
      return snapshot();
    } catch (error) {
      return setState({
        status: "error",
        localFile: null,
        message: "Update failed its startup test. Kept the running version.",
      });
    }
  }

  async function installBundle(generation) {
    if (!activeManifest || !activeManifest.bundle) {
      return setState({ status: "error", message: "No code bundle is available for this update." });
    }
    setState({ status: "downloading", message: "Downloading app update…", progress: 0 });
    try {
      await codeChannel.stageBundle(userDataDir, activeManifest.bundle, activeManifest);
      if (generation !== downloadGeneration) return snapshot();
      if (options.busy?.()) {
        return setState({
          status: "downloaded",
          message: "Update downloaded. Wait until after the game to restart.",
        });
      }
      codeChannel.relaunchApp();
      return snapshot();
    } catch (error) {
      if (generation !== downloadGeneration) return snapshot();
      return setState({ status: "error", message: error.message || "Couldn't download the code update." });
    }
  }

  function expectedExeDigest() {
    if (!activeManifest || releaseOffer) return "";
    if (kind === "portable") return (activeManifest.portable && activeManifest.portable.sha256) || "";
    return (
      (activeManifest.setup && activeManifest.setup.sha256) ||
      (activeManifest.portable && activeManifest.portable.sha256) ||
      ""
    );
  }

  async function downloadVerifiedExe(generation) {
    if (state.localFile && fs.existsSync(state.localFile)) return state.localFile;
    if (!state.downloadUrl) {
      if (state.pageUrl) await shell.openExternal(state.pageUrl);
      throw new Error("Opened the update page.");
    }
    const dest = activeManifest
      ? codeChannel.updateDestName(userDataDir, activeManifest, kind === "portable" ? "portable" : "setup")
      : path.join(
          userDataDir,
          "updates",
          path.basename(state.assetName || releaseOffer?.assetName || "MayhemNotes-update.exe"),
        );
    setState({ status: "downloading", localFile: "", message: "Downloading the app update…" });
    await downloadFile(state.downloadUrl, dest);
    if (generation !== downloadGeneration) return "";
    const digest = await codeChannel.sha256File(dest);
    const expected = expectedExeDigest();
    if (expected && digest !== expected) throw new Error("Installer checksum mismatch.");
    setState({ localFile: dest });
    return dest;
  }

  async function installFullExe() {
    const generation = ++downloadGeneration;
    try {
      if (kind === "portable" || kind === "dev" || !app.isPackaged) {
        const dest =
          state.localFile && fs.existsSync(state.localFile)
            ? state.localFile
            : await downloadVerifiedExe(generation);
        if (!dest) return snapshot();
        return switchPortable(dest);
      }
      if (state.status === "downloaded" && state.localFile && fs.existsSync(state.localFile)) {
        codeChannel.clearActiveBundle(userDataDir);
        codeChannel.launchInstaller(state.localFile);
        return snapshot();
      }
      const dest = await downloadVerifiedExe(generation);
      if (!dest) return snapshot();
      if (options.busy?.()) {
        return setState({
          status: "downloaded",
          message: "Update downloaded. Wait until after the game to install.",
        });
      }
      codeChannel.clearActiveBundle(userDataDir);
      codeChannel.launchInstaller(dest);
      return snapshot();
    } catch (error) {
      if (generation !== downloadGeneration) return snapshot();
      if (state.pageUrl && error.message === "Opened the update page.") {
        return setState({ message: error.message });
      }
      if (state.pageUrl) await shell.openExternal(state.pageUrl).catch(() => {});
      return setState({ status: "error", message: error.message || "Couldn't download the update." });
    }
  }

  async function downloadAndInstall() {
    if (!state.available || state.checking || state.status === "downloading") return snapshot();
    const generation = ++downloadGeneration;
    if (state.updateMode === "bundle" && activeManifest && activeManifest.bundle) {
      return installBundle(generation);
    }
    return installFullExe();
  }

  return { snapshot, check, downloadAndInstall, kind };
}

module.exports = {
  createUpdater,
  fetchJson,
};
