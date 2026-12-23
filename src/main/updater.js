"use strict";

const fs = require("fs");
const path = require("path");
const https = require("https");
const { app, shell } = require("electron");
const {
  RELEASES_URL,
  detectInstallKind,
  interpretRelease,
} = require("../shared/updates");

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    const request = https.get(
      url,
      {
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": "mayhem-notes",
        },
      },
      (response) => {
        if (response.statusCode && response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
          fetchJson(response.headers.location).then(resolve, reject);
          return;
        }
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("end", () => {
          const body = Buffer.concat(chunks).toString("utf8");
          if (response.statusCode !== 200) {
            reject(new Error(`GitHub returned ${response.statusCode}`));
            return;
          }
          try {
            resolve(JSON.parse(body));
          } catch (error) {
            reject(error);
          }
        });
      },
    );
    request.on("error", reject);
    request.setTimeout(8000, () => {
      request.destroy();
      reject(new Error("Update check timed out"));
    });
  });
}

function downloadFile(url, dest) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const file = fs.createWriteStream(dest);
    const request = https.get(
      url,
      { headers: { "User-Agent": "mayhem-notes" } },
      (response) => {
        if (response.statusCode && response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
          file.close();
          fs.unlink(dest, () => {});
          downloadFile(response.headers.location, dest).then(resolve, reject);
          return;
        }
        if (response.statusCode !== 200) {
          file.close();
          reject(new Error(`Download failed (${response.statusCode})`));
          return;
        }
        response.pipe(file);
        file.on("finish", () => file.close(() => resolve(dest)));
      },
    );
    request.on("error", (error) => {
      file.close();
      reject(error);
    });
  });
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
    setState({ checking: true, message: "Checking GitHub Releases…" });
    try {
      const release = await fetchJson(RELEASES_URL);
      const interpreted = interpretRelease(release, currentVersion, kind);
      setState({
        checking: false,
        available: Boolean(interpreted.available),
        latestVersion: interpreted.latestVersion || "",
        downloadUrl: interpreted.downloadUrl || "",
        pageUrl: interpreted.pageUrl || "",
        assetName: interpreted.assetName || "",
        status: interpreted.available ? "available" : "idle",
        message: interpreted.message,
      });
      const updater = loadAutoUpdater();
      if (updater && interpreted.available) {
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
    if (!state.available) return snapshot();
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
      setState({ status: "downloading", message: "Downloading the portable update…" });
      try {
        await downloadFile(state.downloadUrl, dest);
        setState({ status: "downloaded", localFile: dest, message: "Download finished. Open the new portable file to switch over." });
        return switchPortable(dest);
      } catch (error) {
        if (state.pageUrl) await shell.openExternal(state.pageUrl);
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
