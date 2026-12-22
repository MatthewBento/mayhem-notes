"use strict";

const fs = require("fs");
const path = require("path");
const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  ipcMain,
  globalShortcut,
  shell,
  screen,
  nativeImage,
} = require("electron");
const { loadStats } = require("./dataSync");
const { loadChampionPage } = require("./championPage");
const { fetchLiveClientData } = require("./liveClient");
const { createLiveMatch } = require("./liveMatch");
const { readOfferFromScreen, readOfferFromPng } = require("./ocr");
const { matchAugmentName } = require("../shared/matchName");
const { buildOfferNotes, rarityLabel } = require("../shared/facts");
const { championNameOf, indexData } = require("../shared/catalog");
const { formatStatsDate } = require("../shared/patch");
const { interpretRoster } = require("../shared/roster");
const { allowedExternalUrl } = require("../shared/profiles");
const {
  readFunBuilds,
  indexFunBuilds,
  indexItems,
  championMeta,
} = require("../shared/funBuilds");
const { bootDesktopPayload, liveDesktopPayload } = require("../shared/desktopState");

const CREDIT_URL = "https://arammayhem.com/data/";
const POLL_MS = 1000;
const OCR_MS = 2500;

const simName = argValue("--sim");
const simDesktop = argValue("--sim-desktop");
const screenshotPath = argValue("--screenshot");
const ocrFile = argValue("--ocr-file");
const headless = Boolean((simName && !simDesktop) || ocrFile);

if (process.env.MAYHEM_USER_DATA) {
  app.setPath("userData", process.env.MAYHEM_USER_DATA);
}

let stats = null;
let championPage = null;
let pageChampion = "";
let tray = null;
let overlay = null;
let desktop = null;
let overlayReady = false;
let desktopReady = false;
let live = { inGame: false, isMayhem: false };
let roster = null;
let funIndex = null;
let liveMatch = null;
let desktopTab = "live";
let selectedChampion = "Singed";
let selectedAugment = "Mystic Punch";
let buildMode = "champion";
let ocrBusy = false;
let ocrNote = "Waiting to read the cards";
let lastOcrSlots = [];
let pollTimer = null;
let ocrTimer = null;

const session = {
  manual: false,
  offerIds: ["", "", ""],
  taken: [],
  championName: "",
  gameTime: 0,
};

const settings = {
  nudge: { x: 0, y: 0 },
};

function argValue(flag) {
  const index = process.argv.indexOf(flag);
  if (index === -1) return "";
  return process.argv[index + 1] || "";
}

function settingsFile() {
  return path.join(app.getPath("userData"), "settings.json");
}

function loadSettings() {
  try {
    const saved = JSON.parse(fs.readFileSync(settingsFile(), "utf8"));
    if (saved && saved.nudge) settings.nudge = saved.nudge;
  } catch (_error) {
    /* first launch */
  }
}

function saveSettings() {
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(settings));
}

function log(message) {
  const line = `${new Date().toISOString()} ${message}\n`;
  try {
    fs.mkdirSync(app.getPath("userData"), { recursive: true });
    fs.appendFileSync(path.join(app.getPath("userData"), "mayhem-notes.log"), line);
  } catch (_error) {
    /* ignore */
  }
  console.log(message);
}

function resetOffer() {
  session.manual = false;
  session.offerIds = ["", "", ""];
  lastOcrSlots = [];
}

function resetGame(championName) {
  session.taken = [];
  session.championName = championName || "";
  resetOffer();
}

function statusBlock() {
  const date = formatStatsDate(stats.statsDate);
  let dot = "ok";
  let line2 = `Patch ${stats.statsPatch} · daily check`;
  if (stats.stale) {
    dot = "stale";
    line2 = `A newer patch is out. These numbers are still from ${stats.statsPatch}.`;
  } else if (stats.offline) {
    dot = "offline";
    line2 = `Patch ${stats.statsPatch}, from the last download`;
  }
  return {
    dot,
    line1: `Stats updated ${date}`,
    line2,
    credit: "Data: arammayhem.com",
  };
}

function takenCards() {
  return session.taken.map((augmentId, index) => {
    const augment = stats.catalog.byId[augmentId];
    const rarity = rarityLabel(augment && augment.rarity);
    const order = ["First pick", "Second pick", "Third pick", "Fourth pick"];
    return {
      augmentId,
      name: (augment && augment.name) || augmentId,
      rarity,
      icon: (augment && augment.icon) || "",
      detail: rarity ? `${order[index] || "Taken"} · ${rarity}` : order[index] || "Taken",
    };
  });
}

function currentChampionId() {
  if (simName) return session.championName;
  return live.championName || "";
}

function notesForOffer() {
  const championId = currentChampionId();
  const championName = championNameOf({ rows: stats.champions }, championId) || championId;
  const page = championPage && championPage.championId === championId ? championPage : null;
  const names = session.offerIds.map((augmentId, index) => ({
    augmentId,
    query: (lastOcrSlots[index] && lastOcrSlots[index].text) || "",
  }));
  return buildOfferNotes({
    names,
    catalogById: stats.catalog.byId,
    championName,
    page,
    comparedPatch: stats.comparedPatch,
  }).map((note, index) => {
    if (note.found || session.offerIds[index]) return note;
    return {
      ...note,
      name: "",
      label: "",
      labelKind: "none",
      badge: "",
      lines: ["Type this card's name."],
    };
  });
}

function offerVisible() {
  if (!session.offerIds.some(Boolean)) return false;
  if (simName) return true;
  return Boolean(live.isMayhem);
}

function banner() {
  if (simName) return "";
  if (!live.inGame) return "Waiting for a game. You can still type the three card names.";
  if (!live.isMayhem) return "Notes stay hidden until this is an ARAM Mayhem game.";
  const who = live.championName ? `${live.championName}, level ${live.level}` : "champion not read yet";
  return `ARAM Mayhem · ${who}. ${ocrNote}.`;
}

function guideBlock() {
  const championId = currentChampionId();
  if (!championPage || championPage.championId !== championId) return null;
  const build = championPage.build;
  const skills = championPage.skills;
  if (!build && !skills) return null;
  return {
    items: (build && build.items) || [],
    pickRate: (build && build.pickRate) || "",
    winRate: (build && build.winRate) || "",
    skills: (skills && skills.order) || "",
    skillPickRate: (skills && skills.pickRate) || "",
  };
}

function sceneBlock(notes) {
  if (!simName) return null;
  const level = live.level || 7;
  const pick = level >= 15 ? "Fourth pick" : level >= 11 ? "Third pick" : level >= 7 ? "Second pick" : "First pick";
  const rarities = notes.map((note) => note.rarity).filter(Boolean);
  const same = rarities.length === 3 && rarities.every((rarity) => rarity === rarities[0]);
  return {
    title: "Select an augment",
    subtitle: same ? `${pick} · ${rarities[0]}` : pick,
    cards: notes.map((note) => ({
      name: note.name,
      rarity: note.rarity,
      icon: note.icon,
      effect: note.effect || "",
    })),
  };
}

function viewState() {
  const championId = currentChampionId();
  const notes = notesForOffer();
  return {
    sim: Boolean(simName),
    visible: offerVisible(),
    championName: championNameOf({ rows: stats.champions }, championId) || championId,
    level: simName ? live.level || 7 : live.level || 0,
    notes,
    scene: sceneBlock(notes),
    guide: guideBlock(),
    taken: takenCards(),
    status: statusBlock(),
    names: stats.catalog.list.map((entry) => entry.name),
    holding: live.items || [],
    abilities: live.abilities || {},
    nudge: settings.nudge,
    banner: banner(),
    screenReading: ocrNote,
    statsPatch: stats.statsPatch,
    descriptionsNote: stats.descriptionsNote,
  };
}

function desktopPatch() {
  return (funIndex && funIndex.patch) || (stats && stats.statsPatch) || "26.24";
}

function desktopPayload(kind) {
  const patch = desktopPatch();
  if (kind === "boot" || kind === "force") {
    return bootDesktopPayload({
      tab: desktopTab,
      patch,
      roster,
      funIndex,
      selectedChampion,
      selectedAugment,
      buildMode,
      forceTab: kind === "force",
    });
  }
  return liveDesktopPayload({ patch, roster });
}

function sendState(options) {
  const state = viewState();
  if (overlay && !overlay.isDestroyed()) overlay.webContents.send("state", state);
  if (desktop && !desktop.isDestroyed()) {
    desktop.webContents.send("state", state);
    const desktopKind = (options && options.desktop) || (desktopReady ? "live" : "boot");
    desktop.webContents.send("desktop-state", desktopPayload(desktopKind));
  }
}

function createOverlay() {
  const display = screen.getPrimaryDisplay();
  const width = simName ? 1920 : display.bounds.width;
  const height = simName ? 1080 : display.bounds.height;
  overlay = new BrowserWindow({
    x: display.bounds.x,
    y: display.bounds.y,
    width,
    height,
    frame: false,
    transparent: !simName,
    backgroundColor: simName ? "#0b1218" : "#00000000",
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    resizable: false,
    movable: false,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  overlay.setAlwaysOnTop(true, "screen-saver");
  overlay.setIgnoreMouseEvents(true, { forward: true });
  overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlay.loadFile(path.join(__dirname, "..", "renderer", "overlay.html"));
  overlay.webContents.on("did-finish-load", () => sendState());
  overlay.once("ready-to-show", () => overlay.show());
  overlay.on("closed", () => {
    overlay = null;
  });
}

function createDesktop(show, tab) {
  const forceTab = Boolean(tab);
  if (tab) desktopTab = tab;
  if (desktop && !desktop.isDestroyed()) {
    if (show) {
      desktop.show();
      desktop.focus();
    }
    sendState({ desktop: forceTab ? "force" : "live" });
    return;
  }
  desktop = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1040,
    minHeight: 680,
    title: "Mayhem Notes",
    show: false,
    autoHideMenuBar: true,
    backgroundColor: "#0b1014",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  desktop.loadFile(path.join(__dirname, "..", "renderer", "desktop.html"));
  desktop.once("ready-to-show", () => {
    if (show) desktop.show();
  });
  desktop.on("closed", () => {
    desktop = null;
    desktopReady = false;
  });
}

function createTray() {
  const iconPath = path.join(__dirname, "..", "..", "build", "tray.png");
  const image = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
  tray = new Tray(image.isEmpty() ? nativeImage.createFromDataURL(FALLBACK_ICON) : image);
  tray.setToolTip("Mayhem Notes");
  const menu = Menu.buildFromTemplate([
    { label: "Open Mayhem Notes", click: () => createDesktop(true) },
    { label: "Hide notes", click: () => { resetOffer(); sendState(); } },
    { type: "separator" },
    { label: "Quit", click: () => app.quit() },
  ]);
  tray.setContextMenu(menu);
  tray.on("click", () => createDesktop(true));
}

async function ensureChampionPage(championId) {
  if (!championId || championId === pageChampion) return;
  pageChampion = championId;
  const row = (stats.champions || []).find((item) => item.championId === championId);
  const slug = (row && row.slug) || String(championId).toLowerCase();
  championPage = await loadChampionPage(app.getPath("userData"), {
    championId,
    slug,
  });
  sendState();
}

async function refreshLive() {
  if (simName && !simDesktop) return;
  if (simDesktop) return;
  try {
    if (liveMatch) {
      const next = await liveMatch.poll();
      const liveNext = next.live;
      const newGame = live.inGame && liveNext.gameTime + 8 < (live.gameTime || 0);
      const newChampion = live.championName && liveNext.championName && live.championName !== liveNext.championName;
      live = liveNext;
      roster = next.roster;
      if (newGame || newChampion) resetGame(liveNext.championName);
      if (!liveNext.isMayhem) resetOffer();
      if (liveNext.isMayhem && liveNext.championName) ensureChampionPage(liveNext.championName);
    } else {
      const next = await fetchLiveClientData();
      live = next;
    }
  } catch (_error) {
    if (live.inGame) resetGame("");
    live = { inGame: false, isMayhem: false, items: [], abilities: {} };
    roster = {
      waiting: true,
      inGame: false,
      message: "Waiting for a League game — start a match or custom game and players will appear here",
    };
  }
  sendState();
}

async function refreshOcr() {
  if (simName || !stats) return;
  if (!live.isMayhem || live.level < 3 || session.manual || ocrBusy) return;
  ocrBusy = true;
  try {
    const result = await readOfferFromScreen(stats.catalog.list, settings.nudge);
    lastOcrSlots = result.slots;
    const found = result.slots.map((slot) => slot.augmentId).filter(Boolean);
    if (result.confident) {
      session.offerIds = result.slots.map((slot) => slot.augmentId || "");
      ocrNote = `Read ${found.length} of 3 card titles`;
    } else if (found.length === 0) {
      ocrNote = "No card titles on screen";
      if (!session.manual) {
        session.offerIds = ["", "", ""];
      }
    } else {
      ocrNote = `Read ${found.length} of 3 card titles`;
    }
  } catch (error) {
    ocrNote = "Card reading isn't available";
    log(`OCR failed: ${error.message}`);
  } finally {
    ocrBusy = false;
    sendState();
  }
}

function resolveTyped(name) {
  return matchAugmentName(name, stats.catalog.list);
}

function loadFunIndex() {
  const data = readFunBuilds();
  const itemsFile = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "bundled", "arammayhem", "items.json"), "utf8"));
  const championsFile = { rows: stats.champions || [] };
  const descriptions = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "bundled", "descriptions.json"), "utf8"));
  const catalog = stats.catalog || indexData({ rows: [] }, descriptions);
  funIndex = indexFunBuilds(data, {
    catalogById: catalog.byId,
    catalogList: catalog.list,
    itemsByName: indexItems(itemsFile),
    champions: championMeta(championsFile),
  });
}

function loadDesktopLiveFixture() {
  const file = path.join(__dirname, "..", "..", "fixtures", "desktop-live.json");
  const fixture = JSON.parse(fs.readFileSync(file, "utf8"));
  roster = interpretRoster(fixture, {
    region: fixture.region,
    patch: fixture.patch || "26.24",
    ranksByPuuid: fixture.ranks || {},
    catalog: { champions: stats.champions || [] },
    lcuReady: true,
  });
  live = {
    inGame: true,
    isMayhem: true,
    championName: "Jinx",
    level: 7,
    gameTime: fixture.gameData.gameTime,
    items: [],
    abilities: {},
  };
}

function applySimDesktop() {
  const mode = String(simDesktop || "").toLowerCase();
  if (mode === "champ" || mode === "champion") {
    desktopTab = "builds";
    buildMode = "champion";
    selectedChampion = "Singed";
  } else if (mode === "augment") {
    desktopTab = "builds";
    buildMode = "augment";
    selectedAugment = "Mystic Punch";
  } else if (mode === "overlay") {
    desktopTab = "overlay";
    loadFixture("jinx");
  } else {
    desktopTab = "live";
    loadDesktopLiveFixture();
  }
}

function loadFixture(name) {
  const file = path.join(__dirname, "..", "..", "fixtures", `${name}.json`);
  const fixture = JSON.parse(fs.readFileSync(file, "utf8"));
  session.championName = fixture.championId;
  session.manual = true;
  session.taken = (fixture.taken || [])
    .map((entry) => resolveTyped(entry))
    .filter(Boolean)
    .map((entry) => entry.augmentId);
  const offer = (fixture.offer || []).slice(0, 3);
  while (offer.length < 3) offer.push("");
  session.offerIds = offer.map((entry) => {
    const match = resolveTyped(entry);
    return match ? match.augmentId : "";
  });
  live = {
    inGame: true,
    isMayhem: true,
    championName: fixture.championId,
    level: fixture.level || 7,
    items: [],
    abilities: { Q: 3, W: 1, E: 2, R: 1 },
    sim: true,
  };
}

function registerIpc() {
  ipcMain.on("overlay-ready", () => {
    overlayReady = true;
    sendState();
    if (screenshotPath && !simDesktop) {
      setTimeout(captureAndQuit, 600);
    }
  });
  ipcMain.on("desktop-boot", () => {
    sendState({ desktop: "boot" });
  });
  ipcMain.on("desktop-ready", () => {
    desktopReady = true;
    sendState({ desktop: "boot" });
    if (screenshotPath && simDesktop) {
      setTimeout(captureAndQuit, 800);
    }
  });
  ipcMain.on("desktop-tab", (_event, tab) => {
    if (tab === "live" || tab === "builds" || tab === "overlay") desktopTab = tab;
  });
  ipcMain.handle("open-external", async (_event, url) => {
    if (!allowedExternalUrl(url)) return false;
    await shell.openExternal(url);
    return true;
  });
  ipcMain.handle("set-offer", (_event, names) => {
    const list = Array.isArray(names) ? names.slice(0, 3) : [];
    while (list.length < 3) list.push("");
    session.offerIds = list.map((name) => {
      const match = resolveTyped(name);
      return match ? match.augmentId : "";
    });
    session.manual = session.offerIds.some(Boolean);
    lastOcrSlots = list.map((name) => ({ text: String(name || "") }));
    sendState();
    return viewState();
  });
  ipcMain.handle("mark-taken", (_event, name) => {
    const match = resolveTyped(name);
    if (match && !session.taken.includes(match.augmentId)) {
      session.taken.push(match.augmentId);
    }
    sendState();
    return viewState();
  });
  ipcMain.handle("remove-taken", (_event, augmentId) => {
    session.taken = session.taken.filter((id) => id !== augmentId);
    sendState();
    return viewState();
  });
  ipcMain.handle("clear-offer", () => {
    resetOffer();
    sendState();
    return viewState();
  });
  ipcMain.handle("nudge", (_event, dx, dy) => {
    settings.nudge.x = Math.round((settings.nudge.x || 0) + Number(dx || 0));
    settings.nudge.y = Math.round((settings.nudge.y || 0) + Number(dy || 0));
    saveSettings();
    sendState();
    return settings.nudge;
  });
  ipcMain.handle("open-credit", async () => {
    await shell.openExternal(CREDIT_URL);
  });
}

async function captureAndQuit() {
  const target = simDesktop ? desktop : overlay;
  if (!target || target.isDestroyed()) {
    app.quit();
    return;
  }
  const image = await target.capturePage();
  fs.mkdirSync(path.dirname(screenshotPath), { recursive: true });
  fs.writeFileSync(screenshotPath, image.toPNG());
  log(`Wrote ${screenshotPath}`);
  app.quit();
}

async function boot() {
  Menu.setApplicationMenu(null);
  loadSettings();
  stats = await loadStats(app.getPath("userData"));
  log(`Stats ${stats.statsPatch} from ${stats.source} release ${stats.releaseId} stale=${stats.stale} offline=${stats.offline}`);
  if (ocrFile) {
    const result = await readOfferFromPng(ocrFile, stats.catalog.list, { x: 0, y: 0 });
    process.stdout.write(`${JSON.stringify(result)}\n`);
    app.quit();
    return;
  }
  if (simName) loadFixture(simName);
  loadFunIndex();
  liveMatch = createLiveMatch({
    patch: (stats && stats.statsPatch) || "26.24",
    catalog: { champions: stats.champions || [] },
  });
  if (simDesktop) applySimDesktop();
  await ensureChampionPage(currentChampionId());
  registerIpc();
  createOverlay();
  if (!headless) {
    createTray();
    createDesktop(true, desktopTab);
    globalShortcut.register("CommandOrControl+Shift+M", () => createDesktop(true, "overlay"));
    await refreshLive();
    pollTimer = setInterval(refreshLive, POLL_MS);
    ocrTimer = setInterval(refreshOcr, OCR_MS);
    setInterval(() => {
      loadStats(app.getPath("userData"))
        .then((next) => {
          stats = next;
          sendState();
        })
        .catch((error) => log(`Refresh failed: ${error.message}`));
    }, 24 * 60 * 60 * 1000);
  } else {
    sendState();
  }
}

const FALLBACK_ICON =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAFUlEQVR42mP8z8BQz0BFwDhqgGE0DAwMAA0PAQEsC0lRAAAAAElFTkSuQmCC";

if (!headless && !simDesktop && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.whenReady().then(boot).catch((error) => {
    log(`Startup failed: ${error.stack || error.message}`);
    app.quit();
  });
}

app.on("second-instance", () => createDesktop(true));
app.on("window-all-closed", () => {
  if (headless) app.quit();
});
app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  if (pollTimer) clearInterval(pollTimer);
  if (ocrTimer) clearInterval(ocrTimer);
});
