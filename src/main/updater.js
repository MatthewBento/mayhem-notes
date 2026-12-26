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
} = require("../shared/updates");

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
  // Only open the destination after the final redirect, so no earlier request can unlink it.
  const response = await releaseResponse(url, {}, 30000);
  await pipeline(response, fs.createWriteStream(dest));
}

function createUpdater(options = {}) {
  const currentVersion = options.currentVersion || app.getVersion();
  const kind = detectInstallKind(process.env, app.isPackaged);
  let state = {
    kind,
    currentVersion,
    available: false,
    checking: false,
    status: "idle",
    message: "",
    latestVersion: "",
    downloadUrl: "",
    pageUrl: "",
    localFile: "",
    progress: 0,
  };
  let autoUpdater = null;

  function snapshot() {
    return { ...state };
  }

  function emit() {
    if (typeof options.onChange === "function") options.onChange(snapshot());
  }

  function setState(patch) {
    state = { ...state, ...patch };
    emit();
    return snapshot();
  }

  function loadAutoUpdater() {
    if (kind !== "setup" || !app.isPackaged) return null;
    if (autoUpdater) return autoUpdater;
    try {
      autoUpdater = require("electron-updater").autoUpdater;
      autoUpdater.autoDownload = false;
      autoUpdater.autoInstallOnAppQuit = true;
      autoUpdater.on("download-progress", (progress) => {
        setState({ status: "downloading", progress: Number(progress && progress.percent) || 0 });
      });
      autoUpdater.on("update-downloaded", () => {
        setState({ status: "downloaded", progress: 100, message: "Update downloaded. Restart to finish installing." });
      });
      autoUpdater.on("error", (error) => {
        setState({ status: "error", message: (error && error.message) || "Couldn't download the update." });
      });
    } catch (_error) {
      autoUpdater = null;
    }
    return autoUpdater;
  }

  async function check() {
    if (state.checking || state.status === "downloading") return snapshot();
    setState({ checking: true, message: "Checking GitHub Releases…" });
    try {
      const release = await fetchJson(RELEASES_URL);
      const interpreted = interpretRelease(release, currentVersion, kind);
      const sameAsset = interpreted.latestVersion === state.latestVersion &&
        interpreted.downloadUrl === state.downloadUrl && interpreted.assetName === state.assetName;
      const ready = sameAsset && state.status === "downloaded";
      setState({
        localFile: sameAsset ? state.localFile : "",
        progress: sameAsset ? state.progress : 0,
        checking: false,
        available: Boolean(interpreted.available),
        latestVersion: interpreted.latestVersion || "",
        downloadUrl: interpreted.downloadUrl || "",
        pageUrl: interpreted.pageUrl || "",
        assetName: interpreted.assetName || "",
        status: !interpreted.available ? "idle" : ready ? "downloaded" : "available",
        message: interpreted.message,
      });
      const updater = loadAutoUpdater();
      if (updater && interpreted.available && !ready) {
        updater.checkForUpdates().catch(() => {});
      }
      return snapshot();
    } catch (error) {
      return setState({
        checking: false,
        status: "error",
        message: error.message || "Couldn't check for updates.",
      });
    }
  }

  async function switchPortable(file){
    try{
      setState({status:"downloading",message:"Testing update in a separate profile…"});
      await require("./portableCheck").probe(file,path.dirname(file));
      if(!app.isPackaged)return setState({status:"downloaded",message:"Portable startup test passed."});
      if(options.busy?.())return setState({status:"downloaded",message:"Wait until after the game to switch."});
      const previous=process.env.PORTABLE_EXECUTABLE_FILE;
      const token=require("crypto").randomBytes(16).toString("hex");
      if(previous){
        if(path.resolve(previous)===path.resolve(file))throw Error("Update path collision");
        await require("./portableCheck").launch(previous,["--watch-start",token]);
      }
      app.relaunch({execPath:file,args:previous?["--confirm-start",token]:[]});
      app.quit();
      return snapshot();
    }catch(error){
      return setState({status:"error",localFile:null,message:"Update failed its startup test. Kept the running version."});
    }
  }
  async function downloadAndInstall() {
    if (!state.available || state.checking || state.status === "downloading") return snapshot();
    if (kind === "portable" || kind === "dev" || !app.isPackaged) {
      if (state.localFile && fs.existsSync(state.localFile)) {
        return switchPortable(state.localFile);
      }
      if (!state.downloadUrl) {
        if (state.pageUrl) await shell.openExternal(state.pageUrl);
        return setState({ message: "Opened the GitHub release page." });
      }
      const dest = path.join(options.userDataDir || app.getPath("userData"), "updates", path.basename(state.assetName || "MayhemNotes-update.exe"));
      if(process.env.PORTABLE_EXECUTABLE_FILE&&path.resolve(dest)===path.resolve(process.env.PORTABLE_EXECUTABLE_FILE))
        return setState({status:"error",message:"Update path is already in use."});
      setState({ status: "downloading", localFile: "", message: "Downloading the portable update…" });
      try {
        await downloadFile(state.downloadUrl, dest);
        setState({ localFile: dest });
        return switchPortable(dest);
      } catch (error) {
        if (state.pageUrl) await shell.openExternal(state.pageUrl).catch(() => {});
        return setState({ status: "error", message: error.message || "Couldn't download the portable update." });
      }
    }

    const updater = loadAutoUpdater();
    if (!updater) {
      if (state.downloadUrl) await shell.openExternal(state.downloadUrl);
      else if (state.pageUrl) await shell.openExternal(state.pageUrl);
      return setState({ message: "Opened the Setup download." });
    }
    if (state.status === "downloaded") {
      updater.quitAndInstall(false, true);
      return snapshot();
    }
    setState({ status: "downloading", message: "Downloading the Setup update…" });
    try {
      await updater.downloadUpdate();
      return snapshot();
    } catch (error) {
      if (state.downloadUrl) await shell.openExternal(state.downloadUrl);
      return setState({ status: "error", message: error.message || "Couldn't download the Setup update." });
    }
  }

  return { snapshot, check, downloadAndInstall, kind };
}

module.exports = {
  createUpdater,
  fetchJson,
};
