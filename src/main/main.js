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
const { createFriends, createPresence, sessionStore } = require("./friends");
const friendPresence = createPresence();
const { withTimeout } = require("./lobbyHistory");
const {
  watchCards,
  gameWindow,
  gameFocusSample,
  startFocusWatch,
  stopFocusWatch,
  applyClickThrough,
} = require("./gameWindow");
const { createGameFocusLoop, FOCUS_MS } = require("./gameFocus");
const { findSkillAnchor } = require("../shared/skillAnchor");
const { measureHud } = require("../shared/hudMeasure");
const { captureGame, readOfferFromScreen, readOfferFromPng, warmWorker, resetOfferCache, resetTitleHashCache } = require("./ocr");
const {
  overlayWindowOptions,
  overlayIgnoreMouseEvents,
  shouldApplyBounds,
  overlayAlwaysOnTopLevel,
} = require("../shared/overlayWindow");
const { ocrDelayMs, shouldPrefetchChampion, shouldScanOffer } = require("../shared/offerDetect");
const { matchAugmentName } = require("../shared/matchName");
const { buildOfferNotes, rarityLabel } = require("../shared/facts");
const { championNameOf, indexData } = require("../shared/catalog");
const { formatStatsDate } = require("../shared/patch");
const { interpretRoster, interpretChampSelectRoster } = require("../shared/roster");
const { attachLobbyScout } = require("../shared/lobbyScout");
const { parseNormalizedHistory } = require("../shared/matchHistory");
const { allowedExternalUrl } = require("../shared/profiles");
const {
  readFunBuilds,
  indexFunBuilds,
  indexItems,
  championMeta,
  buildsForLiveChampion,
  funBuildCallout,
} = require("../shared/funBuilds");
const { bootDesktopPayload, liveDesktopPayload } = require("../shared/desktopState");
const { DEFAULT_SETTINGS, normalizeSettings, publicSettings } = require("../shared/settings");
const {
  emptyChampOfferForegroundState,
  resetChampOfferForegroundState,
  shouldForegroundChampOffer,
  markChampOfferForegrounded,
} = require("../shared/champSelectOfferForeground");
const { splitRiotId } = require("../shared/profiles");
const { importPlan, combineImportResults, importFailureMessage } = require("../shared/runeImport");
const { synergyCallouts, readLiveAugments } = require("../shared/augmentSynergy");
const { updateActivity, detectInstallKind } = require("../shared/updates");
const { nextPollDelayMs } = require("../shared/pollSchedule");
const {
  shouldHideToTrayOnClose,
  resolveStartWithWindows,
  shouldStartHidden,
  loginItemOptions,
} = require("../shared/trayBehavior");
const { createUpdater } = require("./updater");
const codeChannel = require("./codeChannel");
const { createMatchRecorder, readEndOfGameWin } = require("./matchRecorder");
const { loadPersonalNote, savePersonalNote } = require("./personalNotesStore");
const { loadLeaderboards, startLeaderboardsRefreshLoop, stopLeaderboardsRefreshLoop } = require("./leaderboardsService");
const { readAvoidList, writeAvoidList } = require("./avoidListStore");
const {
  addAvoided,
  removeAvoided,
  setAvoidNote,
  findAvoided,
  createAvoidAlertState,
  updateAvoidAlert,
  dismissAvoidAlert,
} = require("../shared/avoidList");
const { enemyCounterTips } = require("../shared/enemyCounters");
const { buildShopAdvisor } = require("../shared/shopAdvisor");
const { needsDetailBackfill } = require("../shared/localHistory");
const { findClientAuth, lcuRequest, readMatchHistoryGame, readRankedStats, summonerPuuid, watchLockfile } = require("./lcu");
const { createLcuWsClient } = require("./lcuWs");
const { readOwnedSkins } = require("./ownedSkins");
const { createHistoryGameService } = require("./historyGameService");
const { applyRunes, applySpells, addItemSet, removeBlitzSets, removeMayhemItemSets } = require("./lcuWriter");
const { championFromId, cachedChampionLookup, loadLookups } = require("./externalBuilds");
const { attachPlans } = require("./funPlan");
const { allowsMayhemLiveData } = require("../shared/liveGuide");
const { skillHighlightState } = require("../shared/skillLevel");
const { overlayShouldShow, visibleTeamSpells } = require("../shared/overlayView");
const { createPhaseNavigation } = require("../shared/phaseNavigation");
const phaseNavigation = createPhaseNavigation();

const CREDIT_URL = "https://arammayhem.com/data/";
const { itemSetFromChoice } = require("./shopSync");
const { markSelectedBuild } = require("../shared/matchAdvice");
const startHidden = shouldStartHidden(process.argv);
let focusRegainedAt = 0;
let isQuitting = false;
let lcuWs = null;
let stopLockfileWatch = null;
let lastPhase = "";
let lastGameWindowPollAt = 0;
let wsWakeTimer = null;
let pendingPollOptions = null;
const prefetchedOffers = new Set();

function timingLog(label, ms) {
  if (!Number.isFinite(ms)) return;
  log(`timing ${label}=${Math.round(ms)}ms`);
}

const simName = argValue("--sim");
const simDesktop = argValue("--sim-desktop");
const simLiveView = argValue("--live-view");
const simLevelup = process.argv.includes("--sim-levelup");
const screenshotPath = argValue("--screenshot");
const screenshotWidth = Number(argValue("--screenshot-width")) || 0;
const screenshotHeight = Number(argValue("--screenshot-height")) || 0;
const screenshotOpenLinks = process.argv.includes("--screenshot-open-links");
const ocrFile = argValue("--ocr-file");
const headless = Boolean(((simName || simLevelup) && !simDesktop) || ocrFile);

if (process.env.MAYHEM_USER_DATA) {
  app.setPath("userData", process.env.MAYHEM_USER_DATA);
}

let stats = null;
let championPage = null;
const { gradeOffer } = require("../shared/augmentGrades");
const { loadGrades } = require("./grades");
const { normalizeName: nameKey } = require("../shared/matchName");
let gradePage = null;
let pageRequest = 0;
let pageRefresh = 0;
let pageChampion = "";

function extendCatalog(catalog, entries) {
  const known = new Set(catalog.list.map(row => row.nameKey));
  for (const { name } of entries) {
    const key = nameKey(name);
    if (!key || known.has(key)) continue;
    const entry = { name, nameKey: key, augmentId: "extra_" + key };
    catalog.byId[entry.augmentId] = entry;
    catalog.list.push(entry);
    known.add(key);
  }
}
let tray = null;
let overlay = null;
let desktop = null;
let overlayReady = false;
let desktopReady = false;
let live = { inGame: false, isMayhem: false };
let roster = null;
let avoidAlertState = createAvoidAlertState();
let avoidForegroundSession = 0;
let avoidPreviewList = null;

function avoidListNow() {
  if (avoidPreviewList) return avoidPreviewList;
  try {
    return readAvoidList(app.getPath("userData"));
  } catch (_error) {
    return [];
  }
}

function currentAvoidPhase() {
  try {
    return (liveMatch && typeof liveMatch.currentSnapshot === "function" && liveMatch.currentSnapshot().phase) || "";
  } catch (_error) {
    return "";
  }
}

function refreshAvoidAlert() {
  avoidAlertState = updateAvoidAlert(avoidAlertState, {
    roster,
    list: avoidListNow(),
    phase: currentAvoidPhase(),
  });
  maybeForegroundForAvoid();
  return avoidAlertState;
}

function avoidPayload() {
  const state = refreshAvoidAlert();
  return {
    avoidList: avoidListNow(),
    avoidAlert: (state.visible || []).map((hit) => ({
      key: hit.key,
      name: hit.name,
      champion: hit.champion,
      relation: hit.relation,
      label: hit.label,
      note: hit.note,
      addedAt: hit.addedAt,
    })),
  };
}

// Bring the window forward for an avoid alert only under the same conditions that
// bring it forward for Mayhem champion choices, and only while it sits in the tray.
function maybeForegroundForAvoid() {
  try {
    if (simDesktop || headless || screenshotPath) return;
    if (!avoidAlertState.visible || !avoidAlertState.visible.length) return;
    if (avoidForegroundSession === avoidAlertState.session) return;
    if (!desktop || desktop.isDestroyed() || desktop.isVisible()) return;
    const phase = currentAvoidPhase();
    const offer = champSelect && champSelect.offer;
    const mode = desktopMode();
    if (phase !== "ChampSelect" || !offer || !Array.isArray(offer.champions) || offer.champions.length < 2) return;
    if (!(mode && mode.isMayhem)) return;
    if (settings.foregroundChampSelectOffer === false) return;
    avoidForegroundSession = avoidAlertState.session;
    focusDesktopForChampOffer();
  } catch (error) {
    log("Avoid alert foreground: " + error.message);
  }
}

function avoidGameId() {
  try {
    const snap = liveMatch && liveMatch.currentSnapshot && liveMatch.currentSnapshot();
    return (snap && snap.gameId && snap.gameId !== "pending" ? String(snap.gameId) : "") || (lastGameId || "");
  } catch (_error) {
    return "";
  }
}
let championBuild = null;
let clientConnected = false;
let champSelect = null;
let benchOptions = [];
let champOfferForeground = emptyChampOfferForegroundState();
let funIndex = null;
let itemsByName = {};
let liveView = "guide";

function applyPhaseNavigation(target) {
  if (!target) return;
  desktopTab = target.tab;
  liveView = target.liveView;
  // Update a hidden window's content without bringing it out of the tray.
  if (desktop && !desktop.isDestroyed()) {
    desktop.webContents.send("desktop-state", desktopPayload("force"));
  }
}
let liveMatch = null;
let desktopTab = "live";
let selectedChampion = "Singed";
let selectedAugment = "Mystic Punch";
let buildMode = "champion";
let ocrBusy = false;
let ocrNote = "Waiting to read the cards";
const { WOD, createDestinyGuide } = require("../shared/weaponOfDestiny");
let destinyGuide;
let cardFrame = null;
let lastOcrSlots = [];
let pollTimer = null;
let ocrTimer = null;
let overlayShown = false;
let lastOverlayStateKey = "";

const session = {
  manual: false,
  offerIds: ["", "", ""],
  taken: [],
  championName: "",
  gameTime: 0,
};

let settings = normalizeSettings(DEFAULT_SETTINGS);
let updater = null;
let matchRecorder = null;
let historyGameService = null;
let historyBackfillRunning = false;
const historyBackfillAttempted = new Set();

async function backfillHistoryMatches(force = false) {
  if (historyBackfillRunning || !matchRecorder || !historyGameService) return;
  const candidates = matchRecorder
    .list()
    .filter((match) => needsDetailBackfill(match))
    .filter((match) => force || !historyBackfillAttempted.has(String(match.gameId)))
    .slice(0, 10);
  if (!candidates.length) return;
  historyBackfillRunning = true;
  let anyChanged = false;
  try {
    for (const match of candidates) {
      const gid = String(match.gameId);
      historyBackfillAttempted.add(gid);
      try {
        const result = await historyGameService.fetchGameDetail({ gameId: gid, match });
        if (result && result.ok && result.source !== "fallback" && result.detail && !result.detail.partial) {
          const updated = matchRecorder.updateFromDetail(gid, result.detail, itemNames);
          if (updated.changed) anyChanged = true;
        }
      } catch (_error) {}
    }
  } finally {
    historyBackfillRunning = false;
  }
  if (anyChanged) sendState();
}
let updateState = null;
let missingLive=0;
let wasInGame = false;
let lastGameId = "";
const companion = require("./companion");
const choices = new Map();
let itemNames={}, metrics={scans:0,partial:0,errors:0}, lastMetrics=0;
function diagnostics(){
  if(Date.now()-lastMetrics>2000){
    lastMetrics=Date.now();
    const processes=app.getAppMetrics();
    metrics.cpu=processes.reduce((v,p)=>v+p.cpu.percentCPUUsage,0).toFixed(1);
    metrics.memory=Math.round(processes.reduce((v,p)=>v+p.memory.workingSetSize,0)/1024);
  }
  return {...metrics,patch:stats.statsPatch,offline:stats.offline,stale:stats.stale,source:stats.source};
}
function localReport(){
  const dest=path.join(app.getPath("userData"),"overlay-report.json");
  const report={time:new Date(),version:app.getVersion(),metrics:diagnostics(),hud:hudState(),
    nudge:settings.nudge,frame:cardFrame,reading:ocrNote,events:scanLog};
  fs.writeFileSync(dest,JSON.stringify(report,null,2));
  shell.showItemInFolder(dest);
  return dest;
}
const scanLog=[];
function advice(notes){
  const build=visibleChampionBuild(),history=matchRecorder?.list()||[];
  const shop=companion.shopping(build,live,itemNames);
  const quests=companion.questProgress(takenCards(),live,stats.catalog.byId,()=>destinyGuide?.(live,currentChampionId()));
  return {shop,quests,team:companion.team(roster,benchOptions||[],history),
    counters:live.inGame?companion.counters(roster,live,build):[],
    metrics:diagnostics(),
    reroll:notes.some(n=>n.reroll), gold:live.gold};
}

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
    settings = normalizeSettings(saved);
  } catch (_error) {
    settings = normalizeSettings(DEFAULT_SETTINGS);
  }
}

function currentInstallKind() {
  return detectInstallKind(process.env, app.isPackaged);
}

function applyLoginItemSettings() {
  if (process.platform !== "win32" || !app.isPackaged || headless || simDesktop || screenshotPath) return;
  try {
    const enabled = resolveStartWithWindows(settings.startWithWindows, currentInstallKind());
    app.setLoginItemSettings(loginItemOptions(enabled));
  } catch (error) {
    log("Login item settings: " + error.message);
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

let rimWatch = null;
let pendingTitles = 0;
let retryRead = false;
let offerRevision = 0;
function resetOffer() {
  offerRevision++;
  pendingTitles = 0;
  retryRead = false;
  rimWatch?.kill();
  rimWatch = null;
  session.manual = false;
  session.offerIds = ["", "", ""];
  cardFrame = null;
  lastOcrSlots = [];
  resetOfferCache();
}

function resetGame(championName) {
  choices.clear();
  session.taken = [];
  if (matchRecorder && typeof matchRecorder.reset === "function") matchRecorder.reset();
  session.championName = championName || "";
  resetTitleHashCache();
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

function champKey(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function currentChampionId() {
  if (simName) return session.championName;
  if (champSelect && champSelect.championNumericId) {
    const mapped = championFromNumericSafe(champSelect.championNumericId);
    if (mapped) return mapped;
  }
  const fromLive = stats.champions.find(row => row.name?.en === live.championName)?.championId || live.championName || "";
  if (fromLive) return fromLive;
  return championBuild?.championId || "";
}

function championFromNumericSafe(numericId) {
  const { championIds } = require("../../bundled/shop.json");
  return Object.keys(championIds).find((key) => Number(championIds[key]) === Number(numericId)) || "";
}

function buildMatchesLiveChampion(build) {
  if (!build) return false;
  const liveKey = champKey(live.championName);
  if (!liveKey) return true;
  return champKey(build.championId) === liveKey || champKey(build.championName) === liveKey;
}

function notesForOffer() {
  const championId = currentChampionId();
  const championName = championNameOf({ rows: stats.champions }, championId) || championId;
  const page = championPage && championPage.championId === championId ? championPage : null;
  const names = session.offerIds.map((augmentId, index) => ({
    augmentId,
    query: (lastOcrSlots[index] && lastOcrSlots[index].text) || "",
  }));
  const notes = buildOfferNotes({
    names,
    catalogById: stats.catalog.byId,
    championName,
    page,
    comparedPatch: stats.comparedPatch,
  }).map((note, index) => {
    const slot = lastOcrSlots[index];
    if (slot?.ability && slot.augmentId === session.offerIds[index]) {
      const context = "Empower " + (live.abilityNames?.[slot.ability] || slot.ability);
      return { ...note, name: slot.name, ability: slot.ability, context, lines: [context] };
    }
    const next = note.found || session.offerIds[index]
      ? note
      : {
          ...note,
          name: "",
          label: "",
          labelKind: "none",
          badge: "",
          lines: ["Type this card's name."],
        };
    if (next.augmentId === WOD) {
      const destiny = destinyGuide?.(live, championId);
      if (destiny) return { ...next, destiny, lines: [destiny.detail] };
    }
    const callout = next.name ? funBuildCallout(funIndex, championName, championId, next.name) : null;
    return callout ? { ...next, funBuild: markSelectedBuild(callout, championBuild) } : next;
  });
  const grades = gradePage?.championId === championId ? gradePage.grades : null;
  const current = !stats.stale && page?.patch === stats.statsPatch;
  const graded = gradeOffer(current ? notes : notes.map(n => ({ ...n, tier: "" })), championName, stats.stale ? null : grades);
  if(!graded.some(n=>n.grade))return graded;
  const result=companion.adjust(graded,{build:visibleChampionBuild(),live,pairs:synergyPayload()?.callouts,history:matchRecorder?.list()});
  if(live.inGame&&!session.manual&&result.length>=3&&result.every(n=>n.augmentId&&n.grade)){
    const best=result.find(n=>n.best);
    for(const n of result)if(!session.taken.includes(n.augmentId))choices.set(n.augmentId,
      {name:n.name,grade:n.grade,alternative:best&&best!==n?best.name:"",reason:n.context||""});
  }
  return result;
}

function offerVisible() {
  if (!session.offerIds.some(Boolean)) return false;
  if (simName) return true;
  return Boolean(live.isMayhem);
}

function currentSkillHighlight() {
  if (!settings.showSkillLevelUp) return { visible: false, ability: null };
  if (simLevelup) {
    return skillHighlightState({
      level: live.level || 4,
      abilities: live.abilities || { Q: 1, W: 1, E: 1, R: 0 },
      skillPath: (championBuild && championBuild.skillPath) || ["E", "Q", "W", "E", "E", "R", "E", "Q", "E", "Q", "R", "Q", "Q", "W", "W", "R", "W", "W"],
      skills: (championBuild && championBuild.skills) || ["E", "Q", "W"],
      skillOrder: (championBuild && championBuild.skillOrder) || "E > Q > W",
    });
  }
  if (!live.inGame || offerVisible()) return { visible: false, ability: null };
  if (!buildMatchesLiveChampion(championBuild)) return { visible: false, ability: null };
  return skillHighlightState({
    championId: championBuild?.championId || live.championName,
    level: live.level,
    abilities: live.abilities || {},
    skillPath: championBuild && championBuild.skillPath,
    skills: championBuild && championBuild.skills,
    skillOrder: championBuild && championBuild.skillOrder,
  });
}

function banner() {
  if (simName || simDesktop) return "";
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
  if (!simName && !simLevelup) return null;
  if (simLevelup) {
    return {
      title: "",
      subtitle: "",
      cards: [],
    };
  }
  const level = live.level || 7;
  const pick = level >= 15 ? "Fourth pick" : level >= 11 ? "Third pick" : level >= 7 ? "Second pick" : "First pick";
  const rarities = notes.map((note) => note.rarity).filter(Boolean);
  const same = rarities.length === notes.length && rarities.every((rarity) => rarity === rarities[0]);
  return {
    title: "Select an augment",
    subtitle: same ? `${pick} · ${rarities[0]}` : pick,
    cards: notes.map((note) => ({
      name: note.name,
      rarity: note.rarity,
      icon: note.icon,
      effect: note.effect || "",
      funBuild: note.funBuild || null,
    })),
  };
}

function viewState() {
  const championId = currentChampionId();
  const notes = notesForOffer();
  const skillHighlight = currentSkillHighlight();
  const visible = offerVisible();
  const coach=advice(notes);
  const teamSpells = visibleTeamSpells({
    live, enabled: settings.showTeamSpells, focused: gameView?.active,
    missingLive, visible, sim: Boolean(simName || simLevelup || simDesktop),
  });
  const shopping=live.isMayhem&&!visible&&gameView?.active?coach.shop:[];
  return {
    sim: Boolean(simName || simLevelup),
    visible,
    coach, shopping, appearance:settings.appearance,
    teamSpells,
    overlayActive: shopping.length > 0 || overlayShouldShow({
      sim: Boolean(simName || simLevelup), visible, skillHighlight, teamSpells,
    }),
    championName: championNameOf({ rows: stats.champions }, championId) || championId,
    level: simName || simLevelup ? live.level || 7 : live.level || 0,
    notes,
    scene: sceneBlock(notes),
    guide: guideBlock(),
    taken: takenCards(),
    status: statusBlock(),
    names: stats.catalog.list.map((entry) => entry.name),
    holding: live.items || [],
    abilities: live.abilities || {},
    skillHighlight,
    cardFrame: session.manual ? null : cardFrame,
    hud: hudState(),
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

function liveChampionIdentity() {
  if (live.championName) {
    const championId =
      stats.champions.find((row) => row.name?.en === live.championName)?.championId || live.championName;
    return { championName: live.championName, championId };
  }
  if (championBuild && buildMatchesLiveChampion(championBuild) && (championBuild.championName || championBuild.championId)) {
    return {
      championName: championBuild.championName || "",
      championId: championBuild.championId || "",
    };
  }
  const players = [...((roster && roster.blue) || []), ...((roster && roster.red) || [])];
  const you = players.find((player) => player.you);
  if (you) return { championName: you.championName || "", championId: you.championId || "" };
  if (live.championName) return { championName: live.championName, championId: live.championName };
  return { championName: "", championId: "" };
}

function liveGuidePayload() {
  return {
    items: live?.items || [],
    inGame: Boolean(live && live.inGame),
    level: Number(live && live.level) || 0,
    abilities: (live && live.abilities) || {},
  };
}

function liveFunBuildsPayload() {
  const mode = (championBuild && championBuild.mode) || "";
  if (!allowsMayhemLiveData(mode)) return null;
  const who = liveChampionIdentity();
  const builds = buildsForLiveChampion(funIndex, who.championName, who.championId);
  if (!builds.length) return null;
  return {
    championName: who.championName || builds[0].champion,
    championId: who.championId || builds[0].championId,
    builds: builds.map((build) => ({
      id: build.id,
      title: build.title,
      whyItWorks: build.whyItWorks || "",
      playstyleTag: build.playstyleTag || "",
      augments: build.augments || [],
      items: build.items || [],
      sourceLabel: build.sourceLabel || "",
      sourceUrl: build.sourceUrl || "",
    })),
  };
}

function visibleChampionBuild() {
  if (!championBuild) return null;
  if (live.championName && !buildMatchesLiveChampion(championBuild)) return null;
  return championBuild;
}

function desktopMode() {
  const snapshotMode = liveMatch && liveMatch.currentSnapshot ? liveMatch.currentSnapshot().mode : null;
  const key = String((snapshotMode && (snapshotMode.buildMode || snapshotMode.modeKey)) || "").toLowerCase();
  if (key && key !== "unknown") return snapshotMode;
  if (simDesktop === "mayhem-select" || simDesktop === "aram-select") {
    return {
      buildMode: simDesktop === "aram-select" ? "aram" : "mayhem",
      modeKey: simDesktop === "aram-select" ? "aram" : "mayhem",
      label: simDesktop === "aram-select" ? "ARAM" : "ARAM Mayhem",
      isMayhem: simDesktop !== "aram-select",
    };
  }
  if (roster && roster.gameMode && String(roster.gameMode).toLowerCase() !== "league") {
    const label = String(roster.gameMode);
    const lower = label.toLowerCase();
    return {
      buildMode: lower.includes("mayhem") ? "mayhem" : lower.includes("aram") ? "aram" : "",
      modeKey: lower.includes("mayhem") ? "mayhem" : lower.includes("aram") ? "aram" : "",
      label,
      isMayhem: lower.includes("mayhem"),
    };
  }
  return snapshotMode;
}

function currentUpdateActivity() {
  return updateActivity(live.inGame, liveMatch?.currentSnapshot().phase);
}

function desktopPayload(kind) {
  const update = updateState && { ...updateState, activity: currentUpdateActivity() };
  const patch = desktopPatch();
  const build = visibleChampionBuild();
  const mode = desktopMode();
  const counterTips = enemyCounterTips(roster, { items: live?.items });
  const shopAdvisor = buildShopAdvisor({ build, live, roster, counterTips, itemNames });
  if (kind === "boot" || kind === "force" || kind === "catalog") {
    return bootDesktopPayload({
      tab: desktopTab,
      patch,
      roster,
      funIndex,
      selectedChampion,
      selectedAugment,
      buildMode,
      forceTab: kind === "force",
      refreshCatalog: kind === "catalog",
      championBuild: build,
      liveFunBuilds: liveFunBuildsPayload(),
      liveGuide: liveGuidePayload(),
      liveView,
      settings: publicSettings(settings, currentInstallKind()),
      clientConnected,
      champSelect,
      benchOptions,
      mode,
      update,
      matchHistory: matchRecorder ? matchRecorder.list() : [],
      synergy: synergyPayload(),
      takenAugments: takenCards(),
      appVersion: app.getVersion(),
      importPlan: currentImportPlan(),
      counterTips,
      shopAdvisor,
      ...avoidPayload(),
    });
  }
  return liveDesktopPayload({
    patch,
    roster,
    championBuild: build,
    liveFunBuilds: liveFunBuildsPayload(),
    liveGuide: liveGuidePayload(),
    settings: publicSettings(settings, currentInstallKind()),
    clientConnected,
    champSelect,
    benchOptions,
    mode,
    update,
    matchHistory: matchRecorder ? matchRecorder.list() : [],
    synergy: synergyPayload(),
    takenAugments: takenCards(),
    appVersion: app.getVersion(),
    importPlan: currentImportPlan(),
    counterTips,
    shopAdvisor,
    ...avoidPayload(),
  });
}

function currentImportPlan() {
  return importPlan(visibleChampionBuild(), desktopMode(), champSelect || (roster && roster.champSelect ? { locked: false } : null));
}

function synergyPayload() {
  const mode = desktopMode();
  const mayhem = Boolean((mode && mode.isMayhem) || live.isMayhem);
  if (!mayhem) return null;
  const who = liveChampionIdentity();
  return synergyCallouts({
    taken: takenCards(),
    combos: (stats && stats.combos) || [],
    funIndex,
    catalogById: (stats && stats.catalog && stats.catalog.byId) || {},
    championId: who.championId,
    championName: who.championName,
    offer: (session.offerIds || []).filter(Boolean).map((augmentId) => ({
      augmentId,
      name: (stats.catalog.byId[augmentId] && stats.catalog.byId[augmentId].name) || augmentId,
    })),
  });
}

function overlayStateKey(state) {
  return JSON.stringify({
    visible: state.visible,
    teamSpells: state.teamSpells,
    notes: state.notes, shopping:state.shopping,appearance:state.appearance,
    cardFrame: state.cardFrame,
    nudge: state.nudge,
    skillHighlight: state.skillHighlight,
    hud: state.hud,
    scene: state.scene,
  });
}

function syncOverlayVisibility(state) {
  if (simName || simLevelup) return;
  const shouldShow = Boolean(state.overlayActive && gameView?.active !== false);
  if (shouldShow && (!overlay || overlay.isDestroyed())) {
    createOverlay();
  }
  if (!overlay || overlay.isDestroyed()) return;
  if (shouldShow && !overlayShown) {
    if (gameView?.bounds && shouldApplyBounds(overlay.getBounds(), gameView.bounds)) {
      overlay.setBounds(gameView.bounds);
    }
    overlay.showInactive();
    overlayShown = true;
    if (focusRegainedAt) {
      timingLog("focusRegainedToOverlayShownMs", Date.now() - focusRegainedAt);
      focusRegainedAt = 0;
    }
  } else if (!shouldShow && overlayShown) {
    overlay.hide();
    overlayShown = false;
  }
}

function sendState(options) {
  const state = viewState();
  if (overlay && !overlay.isDestroyed()) {
    const key = overlayStateKey(state);
    if (!overlayReady || key !== lastOverlayStateKey) {
      overlay.webContents.send("state", state);
      lastOverlayStateKey = key;
    }
    syncOverlayVisibility(state);
  }
  if (desktop && !desktop.isDestroyed()) {
    const forceDesktop = Boolean(options && (options.forceDesktop || options.desktop === "force" || options.desktop === "boot"));
    if (desktop.isVisible() || forceDesktop || !desktopReady) {
      desktop.webContents.send("state", state);
      const desktopKind = (options && options.desktop) || (desktopReady ? "live" : "boot");
      desktop.webContents.send("desktop-state", desktopPayload(desktopKind));
    }
  }
}

function createOverlay() {
  const display = screen.getPrimaryDisplay();
  const simOverlay = Boolean(simName || simLevelup);
  const width = simOverlay ? 1920 : display.bounds.width;
  const height = simOverlay ? 1080 : display.bounds.height;
  const options = overlayWindowOptions({
    sim: simOverlay,
    x: display.bounds.x,
    y: display.bounds.y,
    width,
    height,
  });
  overlay = new BrowserWindow({
    ...options,
    webPreferences: {
      ...options.webPreferences,
      preload: path.join(__dirname, "preload.js"),
    },
  });
  overlay.setAlwaysOnTop(true, overlayAlwaysOnTopLevel());
  const mouse = overlayIgnoreMouseEvents();
  overlay.setIgnoreMouseEvents(mouse.ignore);
  overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlay.setFocusable(false);
  overlay.loadFile(path.join(__dirname, "..", "renderer", "overlay.html"));
  overlay.webContents.on("did-finish-load", () => sendState());
  overlay.once("ready-to-show", () => {
    applyClickThrough(overlay.getNativeWindowHandle()).catch(() => {});
    if (simOverlay) {
      overlay.showInactive();
      overlayShown = true;
    }
  });
  overlay.on("closed", () => {
    overlay = null;
    overlayShown = false;
  });
}

function createDesktop(show, tab) {
  const forceTab = Boolean(tab);
  if (tab) desktopTab = tab;
  if (desktop && !desktop.isDestroyed()) {
    if (show) {
      if (desktop.isMinimized()) desktop.restore();
      desktop.show();
      desktop.focus();
    }
    sendState({ desktop: forceTab ? "force" : "live", forceDesktop: Boolean(show) });
    return;
  }
  desktop = new BrowserWindow({
    icon: path.join(__dirname, "..", "renderer", "mayhem.ico"),
    width: screenshotWidth >= 1040 ? screenshotWidth : 1360,
    height: screenshotHeight >= 600 ? screenshotHeight : 880,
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
  const builtDesktop = path.join(__dirname, "..", "renderer", "dist", "index.html");
  desktop.loadFile(fs.existsSync(builtDesktop) ? builtDesktop : path.join(__dirname, "..", "renderer", "desktop.html"));
  desktop.once("ready-to-show", () => {
    if (show) desktop.show();
  });
  desktop.on("close", (event) => {
    if (shouldHideToTrayOnClose({ isQuitting, headless, simDesktop, screenshotPath })) {
      event.preventDefault();
          desktop.hide();
    }
  });
  desktop.on("closed", () => {
    desktop = null;
    desktopReady = false;
  });
}

function focusDesktopForChampOffer() {
  try {
    createDesktop(true, "live");
      if (!desktop || desktop.isDestroyed()) return;
    if (desktop.isMinimized()) desktop.restore();
    desktop.show();
    if (process.platform === "win32") {
      try {
        desktop.setAlwaysOnTop(true, "screen-saver");
        desktop.focus();
      } finally {
        desktop.setAlwaysOnTop(false);
      }
    } else {
      desktop.focus();
    }
  } catch (error) {
    log("Champ select foreground: " + error.message);
  }
}

function createTray() {
  const iconPath = path.join(__dirname, "..", "renderer", "mayhem-tray.png");
  const image = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
  tray = new Tray(image.isEmpty() ? nativeImage.createFromPath(path.join(__dirname, "..", "renderer", "mayhem.png")).resize({width: 32}) : image);
  tray.setToolTip("Mayhem Notes");
  const menu = Menu.buildFromTemplate([
    { label: "Open Mayhem Notes", click: () => createDesktop(true) },
    { label: "Hide notes", click: () => { resetOffer(); sendState(); } },
    { type: "separator" },
    { label: "Quit", click: () => { isQuitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu);
  tray.on("click", () => createDesktop(true));
  tray.on("double-click", () => createDesktop(true));
}

async function ensureChampionPage(championId) {
  if (!championId || (championId === pageChampion && Date.now() < pageRefresh)) return;
  const gradesStarted = Date.now();
  const request = ++pageRequest;
  if (championId !== pageChampion) {
    gradePage = null;
    championPage = null;
  }
  pageChampion = championId;
  pageRefresh = Date.now() + 60000;
  const row = stats.champions.find(item => item.championId === championId || item.name?.en === championId);
  const resolvedId = row?.championId || championId;
  const slug = row?.slug || String(championId).toLowerCase();
  const dir = app.getPath("userData");
  const applyChampionPage = (page) => {
    if (request !== pageRequest || !page) return;
    championPage = page;
    if (liveMatch && typeof liveMatch.rebuildChampionBuild === "function") {
      Promise.resolve()
        .then(() => liveMatch.rebuildChampionBuild())
        .then((next) => {
          const currentId = currentChampionId();
          if (next && (!currentId || !next.championId || String(next.championId).toLowerCase() === String(currentId).toLowerCase() || String(next.championName || "").toLowerCase() === String(live.championName || "").toLowerCase())) {
            championBuild = next;
          }
          sendState();
        })
        .catch(() => sendState());
      return;
    }
    sendState();
  };
  const applyGrades = (grades) => {
    if (request !== pageRequest) return;
    gradePage = { championId: resolvedId, grades };
    if (grades) extendCatalog(stats.catalog, Object.values(grades));
    timingLog("gradesArrivedMs", Date.now() - gradesStarted);
    sendState();
  };
  await Promise.all([
    loadChampionPage(dir, { championId: resolvedId, slug }, { onRefresh: applyChampionPage }).then(applyChampionPage),
    loadGrades(dir, row?.name?.en || championId, stats.statsPatch, { onRefresh: applyGrades }).then(applyGrades),
  ]);
  if (request === pageRequest) pageRefresh = Date.now() + (gradePage?.grades && championPage ? 86400000 : 900000);
}

function prefetchChampionOffers(champions) {
  if (!Array.isArray(champions) || !champions.length || !stats) return;
  const dir = app.getPath("userData");
  for (const champ of champions) {
    const id = champ && (champ.championId || champ.name);
    if (!id) continue;
    const row = stats.champions.find((item) => item.championId === id || item.name?.en === id);
    const resolvedId = row?.championId || id;
    const slug = row?.slug || String(id).toLowerCase();
    const key = `${resolvedId}:${stats.statsPatch}`;
    if (prefetchedOffers.has(key)) continue;
    prefetchedOffers.add(key);
    if (prefetchedOffers.size > 32) prefetchedOffers.clear();
    loadChampionPage(dir, { championId: resolvedId, slug }).catch(() => {});
    loadGrades(dir, row?.name?.en || id, stats.statsPatch).catch(() => {});
  }
}

let gameView = null;
let skillAnchor = null;
let measuredScale = null;
let lastSample = 0;
let sampledPoint = "";
let retryAnchor = false;

function focusLoopEnabled() {
  return Boolean(live.inGame && !headless && !simName && !simLevelup && !screenshotPath);
}

const gameFocusLoop = createGameFocusLoop({
  tickMs: FOCUS_MS,
  isEnabled: focusLoopEnabled,
  readSample: () => gameFocusSample(),
  startWatch: (onLine, onExit) =>
    startFocusWatch(
      (sample) => onLine(sample),
      () => onExit(),
    ),
  stopWatch: () => stopFocusWatch(),
  logTiming: (label, ms) => timingLog(label, ms),
  onActiveChange: (active, prev) => {
    if (!gameView) {
      gameView = {
        active,
        detected: false,
        bounds: screen.getPrimaryDisplay().bounds,
        scale: null,
      };
    } else {
      gameView.active = active;
    }
    if (active && prev === false) {
      focusRegainedAt = Date.now();
      if (live.inGame && live.isMayhem && (Number(live.level) || 0) >= 3 && !ocrBusy) {
        scheduleOcr(true);
      }
    }
    syncOverlayVisibility(viewState());
  },
});

gameFocusLoop.emitter.on("bounds", (bounds) => {
  if (!gameView || !bounds) return;
  gameView.bounds = bounds;
  if (overlay && !overlay.isDestroyed() && shouldApplyBounds(overlay.getBounds(), bounds)) {
    overlay.setBounds(bounds);
  }
});

function syncFocusLoop() {
  if (focusLoopEnabled()) gameFocusLoop.start();
  else {
    gameFocusLoop.stop();
    stopFocusWatch();
  }
}

function hudState() {
  const configured = gameView?.scale;
  const automatic = settings.autoHud && gameView?.detected;
  const measured = automatic && measuredScale != null;
  // Estimate from the slider only when a visual measurement isn't available.
  const scale = measured ? measuredScale : automatic && configured != null
    ? 75 + configured * 50 : settings.hudScale;
  const label = measured ? "Measured in game" : automatic && configured != null
    ? "Estimated from League settings" : settings.autoHud ? "Manual fallback" : "Manual";
  return { scale, anchor: automatic ? skillAnchor : null, nudge: settings.hudNudge, source: label + " · " + Math.round(scale) + "%" };
}

async function updateWindow() {
  if (!live.inGame) {
    gameFocusLoop.stop();
    stopFocusWatch();
    gameView = null;
    sampledPoint = "";
    measuredScale = null;
    skillAnchor = null;
    return;
  }
  syncFocusLoop();
  const previous = gameView;
  const now = Date.now();
  const skipSpawn = Boolean(gameFocusLoop.focusApplied() && gameView?.detected && now - lastGameWindowPollAt < 3000);
  const pollStarted = now;
  try {
    if (!skipSpawn) {
      const polled = await gameWindow();
      lastGameWindowPollAt = Date.now();
      timingLog("focusPollWindowMs", lastGameWindowPollAt - pollStarted);
      if (!gameView) gameView = polled;
      else {
        gameView.bounds = polled.bounds;
        gameView.detected = polled.detected;
        gameView.scale = polled.scale;
        if (!gameFocusLoop.focusApplied() || gameFocusLoop.pollMayApplyActive(polled.active)) {
          gameView.active = polled.active;
        }
      }
    }

    if (!gameView.active) return;
    const bounds = gameView.bounds;
    if (previous?.scale !== gameView.scale || JSON.stringify(previous?.bounds) !== JSON.stringify(bounds)) {
      measuredScale = null;
      skillAnchor = null;
      lastSample = 0;
      sampledPoint = "";
    }
    if (overlay && !overlay.isDestroyed() && shouldApplyBounds(overlay.getBounds(), bounds)) {
      overlay.setBounds(bounds);
    }
    const highlight = currentSkillHighlight();
    const point = highlight.visible ? [live.championName, live.level, highlight.nextLevel, highlight.ability].join("/") : "";
    if (!point) sampledPoint = "";
    if (settings.autoHud && gameView.detected && point &&
        (sampledPoint !== point || (retryAnchor && Date.now() - lastSample > 1500))) {
      sampledPoint = point;
      retryAnchor = true;
      lastSample = Date.now();
      const image = await captureGame(bounds);
      const { width, height } = image.getSize();
      const pixels = image.toBitmap();
      const anchor = findSkillAnchor(pixels, width, height);
      retryAnchor = !anchor;
      skillAnchor = anchor || skillAnchor;
      measuredScale = skillAnchor ? skillAnchor.stride / 49 * 100 : measureHud(pixels, width, height);
    }
  } catch (error) {
    if (gameView === previous) gameView = { active: false };
    log("HUD detection: " + error.message);
  }
}

let refreshing = false;
function scheduleLivePoll(immediate = false) {
  if (headless || simDesktop || (simName && !simDesktop)) return;
  if (pollTimer) clearTimeout(pollTimer);
  const delay = immediate
    ? 0
    : nextPollDelayMs({
        clientConnected,
        wsConnected: Boolean(lcuWs && lcuWs.isConnected()),
        phase: lastPhase,
        inGame: Boolean(live.inGame),
      });
  pollTimer = setTimeout(async () => {
    pollTimer = null;
    await refreshLive();
    scheduleLivePoll();
  }, delay);
}

function triggerLiveRefresh(options = {}) {
  pendingPollOptions = { ...(pendingPollOptions || {}), ...options };
  if (wsWakeTimer) return;
  wsWakeTimer = setTimeout(async () => {
    wsWakeTimer = null;
    const nextOptions = pendingPollOptions;
    pendingPollOptions = null;
    await refreshLive(nextOptions);
    scheduleLivePoll();
  }, 20);
}

async function refreshLive(pollOptions) {
  if (refreshing) {
    if (pollOptions) pendingPollOptions = { ...(pendingPollOptions || {}), ...pollOptions };
    return;
  }
  refreshing = true;
  try {
    await pollLive(pollOptions);
  } finally {
    refreshing = false;
    if (pendingPollOptions) {
      const queued = pendingPollOptions;
      pendingPollOptions = null;
      triggerLiveRefresh(queued);
    }
  }
}

const scoutWindow = require("./scoutWindow");
let scoutMuted = false, scoutStarted = false;
function updateScout(next) {
  if (simDesktop || headless) return;
  if (!next.phase || !["ChampSelect","GameStart","InProgress","Reconnect"].includes(next.phase)) scoutMuted=false;
  if (next.phase === "ChampSelect" || ["Lobby","EndOfGame","GameStart"].includes(next.phase)) scoutStarted = false;
  if (next.live?.inGame && next.live.gameTime > 0) scoutStarted = true;
  const avoidHits = refreshAvoidAlert().visible || [];
  scoutWindow.update({ ...next, avoidAlert: avoidHits },settings.showScoutPanel && !scoutMuted && !scoutStarted).catch(error=>{
    scoutWindow.close();
    log("Scouting panel: "+error.message);
  });
}

async function pollLive(pollOptions) {
  if (simName && !simDesktop) return;
  if (simDesktop) return;
  const prevInGame = Boolean(live.inGame);
  const prevLevel = Number(live.level) || 0;
  try {
    if (liveMatch) {
      const navigationToken = phaseNavigation.beginPoll();
      const next = await withTimeout(
        Promise.resolve().then(() =>
          liveMatch.poll({
            wsConnected: Boolean(lcuWs && lcuWs.isConnected()),
            ...(pollOptions || {}),
          }),
        ),
        7000,
        "Live poll timed out",
      );
      lastPhase = next.phase || "";
      applyPhaseNavigation(phaseNavigation.onPoll(next.phase, navigationToken));
      if (lcuWs && typeof liveMatch.currentAuth === "function") {
        lcuWs.syncAuth(liveMatch.currentAuth());
      }
      updateScout(next);
      const liveNext = next.live;
      if(wasInGame&&!liveNext.inGame&&["InProgress","Reconnect","GameStart"].includes(next.phase)&&++missingLive<5){
        resetOffer();sendState();return;
      }
      missingLive=0;
      const newGame = live.inGame && liveNext.gameTime + 8 < (live.gameTime || 0);
      const newChampion = live.championName && liveNext.championName && live.championName !== liveNext.championName;
      live = liveNext;
      friendPresence.observe(next);
      roster = next.roster;
      const nextChampSelectId = Number(next.champSelect && next.champSelect.championNumericId) || 0;
      const previousChampSelectId = Number(champSelect && champSelect.championNumericId) || 0;
      const champSelectSwap = Boolean(previousChampSelectId && nextChampSelectId && previousChampSelectId !== nextChampSelectId);
      championBuild = next.championBuild || null;
      const wasConnected = clientConnected;
      clientConnected = Boolean(next.clientConnected);
      if (!wasConnected && clientConnected) {
        void backfillHistoryMatches(true);
      }
      champSelect = next.champSelect || null;
      benchOptions = next.benchOptions || [];
      if (!next.phase) {
        // A transient failed poll must not bring the same lobby forward again.
      } else if (next.phase !== "ChampSelect") {
        resetChampOfferForegroundState(champOfferForeground, "");
      } else if (
        champSelect &&
        champSelect.offer &&
        champSelect.offer.champions &&
        champSelect.offer.champions.length >= 2 &&
        next.mode &&
        next.mode.isMayhem
      ) {
        const lobbyKey = champSelect.offer.actionKey || champSelect.offer.key;
        if (
          shouldForegroundChampOffer(champOfferForeground, {
            lobbyKey,
            hasOffer: true,
            enabled: settings.foregroundChampSelectOffer !== false,
          })
        ) {
          markChampOfferForegrounded(champOfferForeground);
          focusDesktopForChampOffer();
        }
      }
      if (liveMatch.currentRoster) roster = liveMatch.currentRoster() || roster;
      if (newGame || newChampion || champSelectSwap || (liveNext.inGame && !wasInGame && next.gameId && lastGameId && next.gameId!==lastGameId)) resetGame(liveNext.championName);
      lastGameId = next.gameId || lastGameId;
      if (matchRecorder && liveNext.inGame) {
        const fromLive = readLiveAugments(liveNext, stats.catalog.list);
        for (const augmentId of fromLive) {
          if (!session.taken.includes(augmentId)) session.taken.push(augmentId);
        }
        matchRecorder.remember({
          live: {...liveNext,review:session.taken.map(id=>choices.get(id)).filter(Boolean)},
          build: championBuild,
          taken: takenCards(),
          gameMode: (next.mode && next.mode.label) || liveNext.gameMode,
          gameId: next.gameId,
        });
      }
      if (wasInGame && !liveNext.inGame && matchRecorder) {
        const auth = clientConnected ? await findClientAuth() : null;
        await matchRecorder.finish({
          gameId: lastGameId,
          readEndOfGame: auth ? () => readEndOfGameWin((method, apiPath) => lcuRequest(auth, method, apiPath),true) : null,
        });
      }
      wasInGame = Boolean(liveNext.inGame);
      syncFocusLoop();
      if (next.phase==="EndOfGame") choices.clear();
      if (!liveNext.isMayhem) resetOffer();
      const mayhemChamp = currentChampionId();
      if (champSelectSwap) {
        championPage = null;
        pageChampion = "";
      }
      if (champSelect?.offer?.champions?.length) {
        prefetchChampionOffers(champSelect.offer.champions);
      }
      if (shouldPrefetchChampion({
        isMayhem: Boolean(liveNext.isMayhem || (next.mode && next.mode.isMayhem)),
        championId: mayhemChamp,
        champSelect: Boolean(next.champSelect),
        inGame: Boolean(liveNext.inGame),
      })) ensureChampionPage(mayhemChamp);
      const nextLevel = Number(liveNext.level) || 0;
      const crossedAugmentLevel =
        liveNext.inGame &&
        liveNext.isMayhem &&
        ((prevLevel < 3 && nextLevel >= 3) ||
          (nextLevel !== prevLevel && (nextLevel === 7 || nextLevel === 11 || nextLevel === 15)));
      if ((!prevInGame && liveNext.inGame) || crossedAugmentLevel) {
        scheduleOcr(true);
      }
    } else {
      const next = await fetchLiveClientData();
      live = next;
    }
  } catch (error) {
    if(wasInGame&&++missingLive<5){resetOffer();sendState();return;}
    if (error && error.timedOut && roster && !roster.waiting) {
      if (liveMatch && typeof liveMatch.currentRoster === "function") {
        roster = liveMatch.currentRoster() || roster;
      }
    } else {
      if (wasInGame && matchRecorder) {
        await matchRecorder.finish({ gameId: lastGameId });
        wasInGame = false;
      }
      if (live.inGame) resetGame("");
      live = { inGame: false, isMayhem: false, items: [], abilities: {} };
      roster = {
        waiting: true,
        inGame: false,
        message: "Start a match or custom game to see the players here.",
      };
      championBuild = null;
      champSelect = null;
      benchOptions = [];
    }
  }
  await updateWindow();
  sendState();
}

async function refreshOcr() {
  if (simName || !stats || !gameView?.active) return;
  if (!shouldScanOffer({
    sim: Boolean(simName),
    isMayhem: live.isMayhem,
    level: live.level,
    manual: session.manual,
    gameActive: Boolean(gameView?.active),
  }) || ocrBusy) return;
  ocrBusy = true;
  const started=Date.now();metrics.scans++;
  try {
    const revision = offerRevision;
    const mask = pendingTitles;
    pendingTitles = 0;
    retryRead = false;
    const result = await readOfferFromScreen(stats.catalog.list, settings.nudge, gameView.bounds, mask, Boolean(rimWatch));
    if (revision !== offerRevision) { resetOfferCache(); return; }
    if (!gameView?.active || !live.isMayhem || session.manual) return;
    if (result.retryFrame) { retryRead = true; return; }
    if (pendingTitles && !result.confident) return;
    if (result.unchanged && cardFrame === result.frame && rimWatch) return;
    if (cardFrame !== result.frame || !result.confident) {
      rimWatch?.kill();
      rimWatch = null;
    }
    cardFrame = result.frame || null;
    lastOcrSlots = result.slots;
    const found = result.slots.map((slot) => slot.augmentId).filter(Boolean);
    retryRead = result.present && found.length < result.slots.length;
    if(retryRead)metrics.partial++;
    if (!result.present || found.length === 0) {
      session.offerIds = ["", "", ""];
      cardFrame = result.present ? cardFrame : null;
      ocrNote = "No card titles on screen";
    } else if (result.confident) {
      session.offerIds = result.slots.map((slot) => slot.augmentId || "");
      ocrNote = `Read ${found.length} of ${result.slots.length} card titles`;
      if (cardFrame && !rimWatch) {
        const watcher = watchCards(cardFrame, () => {
          if (rimWatch !== watcher || session.manual) return;
          resetOffer();
          sendState();
        }, changed => {
          if (rimWatch !== watcher || session.manual || !gameView?.active) return;
          const queued = pendingTitles;
          pendingTitles |= changed;
          if (!queued && !ocrBusy) scheduleOcr();
        }, result.watchRegions);
        rimWatch = watcher;
        // The watcher takes its initial sample after OCR finishes.
        if (watcher && !result.unchanged) retryRead = true;
        watcher?.once("close", () => {
          if (rimWatch === watcher) rimWatch = null;
        });
      }
    } else {
      session.offerIds = ["", "", ""];
      ocrNote = `Read ${found.length} of ${result.slots.length} card titles`;
    }
    if (result.retryTitles) retryRead = true;
  } catch (error) {
    ocrNote = "Card reading isn't available";
    metrics.errors++;
    log(`OCR failed: ${error.message}`);
  } finally {
    metrics.latency=Date.now()-started;
    scanLog.push([Date.now(),metrics.latency,ocrNote]);if(scanLog.length>30)scanLog.shift();
    ocrBusy = false;
    sendState();
  }
}

function scheduleOcr(immediate = false) {
  if (ocrTimer) clearTimeout(ocrTimer);
  const watching = gameView?.active && live.isMayhem && !session.manual;
  let delay = ocrDelayMs({
    inGame: Boolean(live.inGame),
    isMayhem: Boolean(live.isMayhem),
    level: live.level,
    cardsVisible: session.offerIds.some(Boolean),
  });
  if (immediate && watching && (Number(live.level) || 0) >= 3) {
    delay = 0;
  } else if (watching) {
    if (pendingTitles) delay = 35;
    else if (retryRead) delay = 130;
    else if (rimWatch) delay = 750; // Safety check while native title events are active.
  }
  ocrTimer = setTimeout(async () => {
    await refreshOcr();
    scheduleOcr();
  }, delay);
}

function resolveTyped(name) {
  return matchAugmentName(name, stats.catalog.list);
}

async function withClientRequest() {
  const auth = await findClientAuth();
  if (!auth) return { ok: false, message: "League client is not running." };
  return {
    ok: true,
    request: (method, apiPath, body) => lcuRequest(auth, method, apiPath, body),
  };
}

async function applyCurrentRunes() {
  if (!championBuild || !championBuild.allowRunes || !championBuild.runes) {
    return { ok: false, message: "No published rune page for this game." };
  }
  const client = await withClientRequest();
  if (!client.ok) return client;
  try {
    return await applyRunes(client.request, championBuild.runes, { championName: championBuild.championName });
  } catch (error) {
    return { ok: false, message: error.message || "Couldn't apply runes." };
  }
}

async function applyCurrentSpells() {
  if (!championBuild || !championBuild.allowSpells || !(championBuild.spells || []).length) {
    return { ok: false, message: "No published summoner spells for this game." };
  }
  if (champSelect && champSelect.locked) {
    return { ok: false, message: "Spells can only change before lock-in." };
  }
  const client = await withClientRequest();
  if (!client.ok) return client;
  return applySpells(
    client.request,
    { spell1Id: championBuild.spells[0].id, spell2Id: championBuild.spells[1].id },
    { locked: Boolean(champSelect && champSelect.locked) },
  );
}

async function importCurrentLoadout() {
  const plan = importPlan(championBuild, desktopMode(), champSelect || (roster && roster.champSelect ? champSelect || { locked: false } : null));
  if (!plan.ok) return { ok: false, message: plan.message };
  if (simDesktop) {
    return {
      ok: true,
      message: plan.hasSpells
        ? "Runes are on your Mayhem Notes page. Summoner spells are set."
        : "Runes are on your Mayhem Notes page.",
    };
  }
  let runeResult = null;
  let spellResult = null;
  try {
    if (plan.hasRunes) runeResult = await applyCurrentRunes();
    if (plan.hasSpells) spellResult = await applyCurrentSpells();
  } catch (error) {
    return { ok: false, message: importFailureMessage(error) };
  }
  return combineImportResults(runeResult, spellResult, plan);
}

async function addCurrentItemSet(payload) {
  const client = await withClientRequest();
  if (!client.ok) return client;
  try {
    await loadLookups(app.getPath("userData"));
    if (payload.from === "fun") {
      const build = funIndex && funIndex.byId && funIndex.byId[payload.buildId];
      if (!build) return { ok: false, message: "That fun build isn't in the catalog." };
      const target = build.championId || championBuild?.championId;
      if (!target) return {ok:false, message:"Select a champion in League before adding this general build."};
      const champId = championFromId(target)?.numericId || require("../../bundled/shop.json").championIds[target];
      if (!build.plan) return {ok:false, message:"No complete item plan is available."};
      return await addItemSet(client.request, {
        userDataDir: app.getPath("userData"),
        itemSet: itemSetFromChoice(build.plan, champId, "HA", "mayhem"),
      });
    }
    if (!championBuild || !championBuild.ok) return { ok: false, message: "No item build to add." };
    if (payload.championId && payload.championId !== championBuild.championId) {
      return { ok: false, message: "Champion changed. Check the new build and try again." };
    }
    const mapped = championFromId(championBuild.championId);
    const champId = (mapped && mapped.numericId) || championBuild.numericId;
    const map = championBuild.mode === "sr" || championBuild.mode === "custom-sr" ? "SR" : "HA";
    const choices = championBuild.builds || [];
    if (payload.from === "all" || payload.all) {
      const itemSets = (choices.length ? choices : [{ slug: championBuild.selectedBuildSlug || "standard", name: championBuild.buildName || "Standard", items: championBuild.items }])
        .map((choice) => itemSetFromChoice(choice, champId, map, championBuild.mode))
        .filter((set) => set.blocks.length);
      return await addItemSet(client.request, { userDataDir: app.getPath("userData"), itemSets });
    }
    const selected =
      choices.find((choice) => choice.slug === (payload.buildSlug || championBuild.selectedBuildSlug)) ||
      { slug: championBuild.selectedBuildSlug || "standard", name: championBuild.buildName || "Standard", items: championBuild.items };
    return await addItemSet(client.request, {
      userDataDir: app.getPath("userData"),
      itemSet: itemSetFromChoice(selected, champId, map, championBuild.mode),
    });
  } catch (error) {
    return { ok: false, message: error.message || "Couldn't add the item set." };
  }
}

async function removeCurrentItemSets() {
  const client = await withClientRequest();
  if (!client.ok) return client;
  try {
    return await removeMayhemItemSets(client.request, { userDataDir: app.getPath("userData") });
  } catch (error) {
    return { ok: false, message: error.message || "Couldn't remove item sets." };
  }
}

function loadFunIndex() {
  const data = readFunBuilds();
  const itemsFile = stats.itemsFile;
  itemNames=Object.fromEntries(itemsFile.rows.filter(i=>i.gameItemId&&i.name?.en).map(i=>[i.gameItemId,i.name.en]));
  destinyGuide = createDestinyGuide(itemsFile.rows, stats.champions);
  const championsFile = { rows: stats.champions || [] };
  const descriptions = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "bundled", "descriptions.json"), "utf8"));
  const catalog = stats.catalog || indexData({ rows: [] }, descriptions);
  funIndex = indexFunBuilds(data, {
    catalogById: catalog.byId,
    catalogList: catalog.list,
    itemsByName: (itemsByName = indexItems(itemsFile)),
    champions: championMeta(championsFile),
  });
  attachPlans(funIndex);
  if (stats && stats.statsPatch) funIndex.patch = stats.statsPatch;
}

function loadScoutHistories(fileName) {
  const file = path.join(__dirname, "..", "..", "fixtures", fileName);
  if (!fs.existsSync(file)) return {};
  const payload = JSON.parse(fs.readFileSync(file, "utf8"));
  const source = payload.histories || payload;
  const histories = {};
  for (const [puuid, row] of Object.entries(source || {})) {
    histories[puuid] = {
      status: (row && row.status) || "ok",
      reason: (row && row.reason) || "",
      source: (row && row.source) || "sim",
      matches: parseNormalizedHistory(row),
    };
  }
  return histories;
}

function applyScout(nextRoster, histories) {
  return attachLobbyScout(nextRoster, histories || loadScoutHistories("desktop-scout.json"), {
    gameMode: (nextRoster && (nextRoster.gameModeRaw || nextRoster.gameMode)) || "",
  });
}

function seedPlayersDuoDemo() {
  const histories = loadScoutHistories("desktop-scout.json");
  const pair = ["sim-brand", "sim-jinx"];
  const sharedIds = [9101, 9102, 9103, 9104];
  for (const puuid of pair) {
    const source = histories[puuid];
    const matches = Array.isArray(source?.matches) ? source.matches.slice() : [];
    for (const gameId of sharedIds) {
      matches.unshift({
        gameId,
        teamId: 100,
        win: true,
        championName: puuid === "sim-brand" ? "Brand" : "Jinx",
        kills: 3,
        deaths: 2,
        assists: 5,
      });
    }
    histories[puuid] = { ...(source || { status: "ok" }), status: "ok", matches };
  }
  roster = applyScout(roster, histories);
}

function loadDesktopLiveFixture() {
  const file = path.join(__dirname, "..", "..", "fixtures", "desktop-live.json");
  const fixture = JSON.parse(fs.readFileSync(file, "utf8"));
  roster = applyScout(interpretRoster(fixture, {
    region: fixture.region,
    patch: fixture.patch || "26.24",
    ranksByPuuid: fixture.ranks || {},
    catalog: { champions: stats.champions || [] },
    lcuReady: true,
  }));
  live = {
    inGame: true,
    isMayhem: true,
    championName: "Singed",
    level: 4,
    gameTime: fixture.gameData.gameTime,
    items: [],
    abilities: { Q: 1, W: 1, E: 1, R: 0 },
  };
  championBuild = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "fixtures", "desktop-build.json"), "utf8"));
  clientConnected = true;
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
    desktopTab = "live";
    loadFixture("singed");
    loadDesktopLiveFixture();
  } else if (mode === "settings") {
    desktopTab = "settings";
    loadDesktopLiveFixture();
    clientConnected = true;
  } else if (mode === "update") {
    desktopTab = "settings";
    loadDesktopLiveFixture();
    clientConnected = true;
    updateState = {
      kind: "setup",
      currentVersion: app.getVersion(),
      available: true,
      checking: false,
      status: "available",
      latestVersion: "0.4.8",
      message: "Mayhem Notes 0.4.8 is out.",
      downloadUrl: "https://github.com/MatthewBento/mayhem-notes/releases",
      pageUrl: "https://github.com/MatthewBento/mayhem-notes/releases",
    };
  } else if (mode === "import" || mode === "champ-import") {
    desktopTab = "live";
    liveView = "guide";
    loadSrChampSelectFixture();
  } else if (mode === "synergy") {
    desktopTab = "live";
    liveView = "guide";
    loadDesktopLiveFixture();
    session.taken = ["ethereal_weapon"];
    session.offerIds = ["tap_dancer", "mystic_punch", "earthwake"];
    live.isMayhem = true;
    roster.gameMode = "ARAM Mayhem";
  } else if (mode === "counters") {
    desktopTab = "live";
    liveView = "guide";
    loadDesktopLiveFixture();
  } else if (mode === "history") {
    desktopTab = "history";
    loadDesktopLiveFixture();
    if (matchRecorder) {
      matchRecorder.seed([
        {
          id: "game-991001",
          gameId: "991001",
          endedAt: Date.now() - 3600000,
          duration: 1320,
          championId: "Singed",
          championName: "Singed",
          gameMode: "ARAM Mayhem",
          win: true,
          kills: 8,
          deaths: 3,
          assists: 14,
          damage: 42850,
          teamId: 100,
          items: [{ id: 3153, name: "Blade of The Ruined King" }, { id: 3071, name: "Black Cleaver" }],
          augments: [{ augmentId: "ethereal_weapon", name: "Ethereal Weapon" }, { augmentId: "tap_dancer", name: "Tap Dancer" }],
          funBuildName: "On-Hit Poison",
          scoreboard: [
            { championName: "Singed", side: "ally", you: true, kills: 8, deaths: 3, assists: 14 },
            { championName: "Alistar", side: "ally", kills: 1, deaths: 6, assists: 22 },
            { championName: "Jinx", side: "enemy", kills: 9, deaths: 7, assists: 3 },
          ],
        },
        {
          id: "game-991002",
          gameId: "991002",
          endedAt: Date.now() - 7200000,
          duration: 1740,
          championId: "Jinx",
          championName: "Jinx",
          gameMode: "ARAM",
          win: false,
          kills: 4,
          deaths: 9,
          assists: 11,
          items: [{ id: 3031, name: "Infinity Edge" }],
          augments: [],
          funBuildName: "",
        },
        {
          id: "sim-3",
          endedAt: Date.now() - 10800000,
          championId: "Ahri",
          championName: "Ahri",
          gameMode: "Summoner's Rift",
          win: true,
          kills: 11,
          deaths: 2,
          assists: 7,
          items: [{ id: 3089, name: "Rabadon's Deathcap" }],
          augments: [],
          funBuildName: "",
        },
      ]);
    }
  } else if (mode === "roster") {
    desktopTab = "live";
    liveView = "guide";
    loadTeemoLiveFixture();
    roster.gameMode = "ARAM Mayhem";
    roster.custom = false;
    live.isMayhem = true;
    const builds = require("./roster").rosterChoices("Teemo");
    championBuild = { ...builds[0], ok:true, mode:"mayhem", championId:"Teemo", championName:"Teemo",
      builds, selectedBuildSlug:builds[0].slug, buildName:builds[0].name };
  } else if (mode === "teemo" || mode === "live-teemo") {
    desktopTab = "live";
    loadTeemoLiveFixture();
  } else if (mode === "yi" || mode === "live-yi" || mode === "sr") {
    desktopTab = "live";
    loadYiLiveFixture();
  } else if (mode === "players") {
    desktopTab = "live";
    liveView = "players";
    loadDesktopLiveFixture();
    seedPlayersDuoDemo();
  } else if (mode === "avoid") {
    desktopTab = "live";
    liveView = "players";
    loadDesktopLiveFixture();
    seedPlayersDuoDemo();
    const everyone = [...(roster.blue || []), ...(roster.red || [])].filter((player) => !player.you && !player.hidden && !player.anonymous);
    const you = [...(roster.blue || []), ...(roster.red || [])].find((player) => player.you);
    const side = (you && you.team) || "blue";
    const ally = everyone.find((player) => player.team === side);
    const enemy = everyone.find((player) => player.team !== side);
    let preview = [];
    if (ally) preview = addAvoided(preview, ally, { note: "Left the game early", addedAt: "2026-12-28T20:00:00.000Z" }).list;
    if (enemy) preview = addAvoided(preview, enemy, { addedAt: "2026-12-30T20:00:00.000Z" }).list;
    const extra = everyone.find((player) => player !== ally && player !== enemy && player.team === side);
    if (extra) preview = addAvoided(preview, extra, { addedAt: "2026-12-20T20:00:00.000Z" }).list;
    avoidPreviewList = preview;
  } else if (mode === "velkoz" || mode === "live-velkoz") {
    desktopTab = "live";
    liveView = "guide";
    loadVelkozLiveFixture();
  } else if (mode === "champselect" || mode === "champ-select") {
    desktopTab = "live";
    liveView = "players";
    loadChampSelectFixture();
  } else if (mode === "mayhem-select" || mode === "aram-select") {
    desktopTab = "live";
    liveView = "guide";
    loadMayhemSelectFixture();
  } else {
    desktopTab = "live";
    loadDesktopLiveFixture();
  }
  if (simLiveView === "players" || simLiveView === "guide") liveView = simLiveView;
}

function loadYiLiveFixture() {
  const file = path.join(__dirname, "..", "..", "fixtures", "desktop-yi-live.json");
  const fixture = JSON.parse(fs.readFileSync(file, "utf8"));
  roster = applyScout(interpretRoster(fixture, {
    region: fixture.region,
    patch: fixture.patch || "26.24",
    ranksByPuuid: fixture.ranks || {},
    catalog: { champions: stats.champions || [] },
    lcuReady: true,
  }));
  roster.gameMode = "Custom Summoner's Rift";
  roster.custom = true;
  live = {
    inGame: true,
    isMayhem: false,
    championName: "Master Yi",
    level: 4,
    gameTime: fixture.gameData.gameTime,
    items: [],
    abilities: { Q: 1, W: 1, E: 1, R: 0 },
  };
  championBuild = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "fixtures", "desktop-yi-build.json"), "utf8"));
  clientConnected = true;
}

function loadTeemoLiveFixture() {
  const file = path.join(__dirname, "..", "..", "fixtures", "desktop-teemo-live.json");
  const fixture = JSON.parse(fs.readFileSync(file, "utf8"));
  roster = applyScout(interpretRoster(fixture, {
    region: fixture.region,
    patch: fixture.patch || "26.24",
    ranksByPuuid: fixture.ranks || {},
    catalog: { champions: stats.champions || [] },
    lcuReady: true,
  }));
  roster.gameMode = "Custom Summoner's Rift";
  roster.custom = true;
  live = {
    inGame: true,
    isMayhem: false,
    championName: "Teemo",
    level: 4,
    gameTime: fixture.gameData.gameTime,
    items: [],
    abilities: { Q: 1, W: 1, E: 1, R: 0 },
  };
  championBuild = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "fixtures", "desktop-teemo-build.json"), "utf8"));
  clientConnected = true;
}

function mayhemPageFromFixture() {
  const html = fs.readFileSync(path.join(__dirname, "..", "..", "fixtures", "arammayhem", "velkoz-page.html"), "utf8");
  const parsed = require("../shared/buildPage").parseBuildPage(html);
  return {
    championId: "Velkoz",
    patch: "26.24",
    slug: "velkoz",
    url: "https://arammayhem.com/build/velkoz/",
    ways: require("../shared/ways").parseWays(html),
    skills: parsed.skills,
    stats: parsed.stats,
    build: parsed.build,
  };
}

function loadVelkozLiveFixture() {
  const file = path.join(__dirname, "..", "..", "fixtures", "desktop-velkoz-live.json");
  const fixture = JSON.parse(fs.readFileSync(file, "utf8"));
  roster = applyScout(interpretRoster(fixture, {
    region: fixture.region,
    patch: fixture.patch || "26.24",
    ranksByPuuid: fixture.ranks || {},
    catalog: { champions: stats.champions || [] },
    lcuReady: true,
  }));
  roster.gameMode = "ARAM Mayhem";
  roster.custom = false;
  live = {
    inGame: true,
    isMayhem: true,
    championName: "Vel'Koz",
    level: 4,
    gameTime: fixture.gameData.gameTime,
    items: [],
    abilities: { Q: 1, W: 1, E: 1, R: 0 },
  };
  const page = mayhemPageFromFixture();
  championPage = page;
  const builds = require("./roster").rosterChoices("Velkoz", page);
  championBuild = {
    ...(builds[0] || {}),
    ok: true,
    mode: "mayhem",
    championId: "Velkoz",
    championName: "Vel'Koz",
    builds,
    selectedBuildSlug: builds[0] && builds[0].slug,
    buildName: builds[0] && builds[0].name,
    skillOrder: page.skills.order,
    skillPath: page.skills.path,
    skills: String(page.skills.order).split(/[^QWER]+/).filter(Boolean),
  };
  clientConnected = true;
}

async function fillMayhemBenchOptions(session, champByNumeric) {
  const { champSelectSnapshot } = require("../shared/gameMode");
  const { champSelectOptions, parseMayhemTierList, indexChampStats } = require("../shared/champSelectStats");
  const snapshot = champSelectSnapshot(session);
  champSelect = snapshot;
  let rows = [];
  try {
    const { loadModeStats } = require("./champSelectStats");
    const index = await loadModeStats(app.getPath("userData"), "mayhem");
    rows = (index && index.rows) || [];
  } catch (_error) {
    rows = [];
  }
  if (!rows.length) {
    rows = parseMayhemTierList(
      fs.readFileSync(path.join(__dirname, "..", "..", "fixtures", "arammayhem", "tier-list.html"), "utf8"),
    );
  }
  benchOptions = champSelectOptions({
    championNumericId: snapshot.championNumericId,
    benchChampionIds: snapshot.benchChampionIds,
    statsIndex: indexChampStats(rows),
    resolveChampion: (id) => {
      const mapped = champByNumeric[id] || champByNumeric[String(id)] || {};
      return {
        numericId: id,
        championId: mapped.championId || "",
        name: mapped.name || "",
        slug: mapped.slug || String(mapped.championId || "").toLowerCase(),
      };
    },
  });
}

function loadMayhemSelectFixture() {
  const file = path.join(__dirname, "..", "..", "fixtures", "desktop-mayhem-select.json");
  const fixture = JSON.parse(fs.readFileSync(file, "utf8"));
  roster = applyScout(
    interpretChampSelectRoster(fixture.session, {
      region: fixture.region,
      patch: fixture.patch || "26.24",
      ranksByPuuid: fixture.ranks || {},
      champByNumeric: fixture.champByNumeric || {},
      gameModeLabel: fixture.gameModeLabel || "ARAM Mayhem",
      gameModeRaw: fixture.gameModeRaw || "KIWI",
    }),
    loadScoutHistories("desktop-mayhem-select.json"),
  );
  live = {
    inGame: false,
    isMayhem: true,
    championName: "Vel'Koz",
    level: 1,
    gameTime: 0,
    items: [],
    abilities: { Q: 0, W: 0, E: 0, R: 0 },
  };
  const page = mayhemPageFromFixture();
  championPage = page;
  const builds = require("./roster").rosterChoices("Velkoz", page);
  championBuild = {
    ...(builds[0] || {}),
    ok: Boolean(builds[0]),
    mode: "mayhem",
    championId: "Velkoz",
    championName: "Vel'Koz",
    builds,
    selectedBuildSlug: builds[0] && builds[0].slug,
    buildName: builds[0] && builds[0].name,
    skillOrder: page.skills.order,
    skillPath: page.skills.path,
    skills: String(page.skills.order).split(/[^QWER]+/).filter(Boolean),
  };
  clientConnected = true;
  fillMayhemBenchOptions(fixture.session, fixture.champByNumeric || {}).then(() => sendState({ desktop: "live" }));
}

function loadChampSelectFixture() {
  const file = path.join(__dirname, "..", "..", "fixtures", "desktop-champ-select.json");
  const fixture = JSON.parse(fs.readFileSync(file, "utf8"));
  roster = applyScout(
    interpretChampSelectRoster(fixture.session, {
      region: fixture.region,
      patch: fixture.patch || "26.24",
      ranksByPuuid: fixture.ranks || {},
      champByNumeric: fixture.champByNumeric || {},
      gameModeLabel: fixture.gameModeLabel || "Summoner's Rift",
      gameModeRaw: fixture.gameModeRaw || "CLASSIC",
    }),
    loadScoutHistories("desktop-champ-select.json"),
  );
  live = {
    inGame: false,
    isMayhem: false,
    championName: "Ahri",
    level: 1,
    gameTime: 0,
    items: [],
    abilities: { Q: 0, W: 0, E: 0, R: 0 },
  };
  championBuild = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "fixtures", "desktop-build.json"), "utf8"));
  championBuild.championName = "Ahri";
  championBuild.championId = "Ahri";
  champSelect = { championNumericId: 103, locked: false };
  clientConnected = true;
}

function loadSrChampSelectFixture() {
  loadChampSelectFixture();
  const build = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "fixtures", "desktop-yi-build.json"), "utf8"));
  championBuild = {
    ...build,
    ok: true,
    mode: "sr",
    championId: "MasterYi",
    championName: "Master Yi",
    allowRunes: Boolean(build.runes),
    allowSpells: Boolean(build.spells && build.spells.length === 2),
  };
  live.championName = "Master Yi";
  roster.champSelect = true;
  roster.gameMode = "Summoner's Rift";
  champSelect = { championNumericId: 11, locked: false };
  clientConnected = true;
}

function offerEntries(names) {
  const entries = Array.isArray(names) ? names.slice(0, 4) : [];
  if (entries.length < 2) {
    while (entries.length < 3) entries.push("");
  }
  return entries;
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
  const offer = offerEntries(fixture.offer);
  session.offerIds = offer.map((entry) => {
    const match = resolveTyped(entry);
    return match ? match.augmentId : "";
  });
  live = {
    inGame: true,
    isMayhem: true,
    championName: fixture.championId,
    level: fixture.level || 7,
    items: fixture.items || [],
    abilities: { Q: 3, W: 1, E: 2, R: 1 },
    sim: true,
  };
  if (fixture.page) {
    championPage = {
      championId: fixture.championId,
      patch: stats.statsPatch,
      augments: fixture.page.augments || [],
      combos: fixture.page.combos || [],
      build: fixture.page.build || null,
      skills: fixture.page.skills || null,
    };
    pageChampion = fixture.championId;
    pageRefresh = Date.now() + 86400000;
  }
  if (fixture.grades) {
    gradePage = { championId: fixture.championId, grades: fixture.grades };
  }
}

function loadLevelupFixture() {
  session.championName = "Teemo";
  session.manual = false;
  session.offerIds = ["", "", ""];
  live = {
    inGame: true,
    isMayhem: false,
    championName: "Teemo",
    level: 4,
    items: [],
    abilities: { Q: 1, W: 1, E: 1, R: 0 },
    sim: true,
  };
  championBuild = {
    ok: true,
    championName: "Teemo",
    skillPath: ["E", "Q", "W", "E", "E", "R", "E", "Q", "E", "Q", "R", "Q", "Q", "W", "W", "R", "W", "W"],
    skills: ["E", "Q", "W"],
    skillOrder: "E > Q > W",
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
    const userDataDir = app.getPath("userData");
    codeChannel.confirmBoot(userDataDir);
    const { recordConfirmedPortableUpdate } = require("../shared/portableHandoff");
    if (app.isPackaged) recordConfirmedPortableUpdate(userDataDir);
    const token=argValue("--confirm-start");
    if(token&&!simDesktop&&/^[a-f0-9]{32}$/.test(token))setTimeout(()=>{
      if(desktop&&!desktop.isDestroyed()&&!desktop.webContents.isCrashed())
        require("./portableCheck").confirm(app.getPath("userData"),token);
    },12000);
    sendState({ desktop: "boot" });
    if (screenshotPath && simDesktop) {
      const delay = 4500;
      setTimeout(captureAndQuit, delay);
    }
  });
  ipcMain.on("desktop-live-view", (_event, view) => {
    if (view === "players" || view === "guide") liveView = view;
  });
  ipcMain.on("desktop-tab", (_event, tab) => {
    const nextTab = tab === "overlay" ? "live" : tab;
    if (
      nextTab === "live" ||
      nextTab === "builds" ||
      nextTab === "leaderboards" ||
      nextTab === "friends" ||
      nextTab === "skins" ||
      nextTab === "settings" ||
      nextTab === "history"
    ) {
      desktopTab = nextTab;
    }
  });
  ipcMain.handle("avoid-add", (_event, payload) => {
    const player = payload && payload.player;
    const dir = app.getPath("userData");
    const result = addAvoided(readAvoidList(dir), player, {
      note: payload && typeof payload.note === "string" ? payload.note : undefined,
      gameId: avoidGameId(),
    });
    const list = writeAvoidList(dir, result.list);
    sendState({ forceDesktop: true });
    return { list, alert: avoidAlertState.visible || [] };
  });
  ipcMain.handle("avoid-remove", (_event, payload) => {
    const dir = app.getPath("userData");
    const key = payload && typeof payload === "object" ? payload.key || payload : payload;
    const result = removeAvoided(readAvoidList(dir), key);
    const list = writeAvoidList(dir, result.list);
    sendState({ forceDesktop: true });
    return { list };
  });
  ipcMain.handle("avoid-note", (_event, payload) => {
    const dir = app.getPath("userData");
    const list = writeAvoidList(dir, setAvoidNote(readAvoidList(dir), payload && payload.key, payload && payload.note));
    sendState({ forceDesktop: true });
    return { list };
  });
  ipcMain.handle("avoid-dismiss", () => {
    avoidAlertState = dismissAvoidAlert(avoidAlertState);
    sendState({ forceDesktop: true });
    return { ok: true };
  });
  ipcMain.handle("local-report",localReport);
  ipcMain.handle("leaderboards-load", async (_event, options) => {
    return loadLeaderboards(app.getPath("userData"), {
      force: Boolean(options && options.force),
      onUpdate: (snapshot) => {
        if (desktop && !desktop.isDestroyed()) {
          desktop.webContents.send("leaderboards-update", snapshot);
        }
      },
    });
  });
  ipcMain.handle("leaderboards-refresh", async () => {
    return loadLeaderboards(app.getPath("userData"), {
      force: true,
      onUpdate: (snapshot) => {
        if (desktop && !desktop.isDestroyed()) {
          desktop.webContents.send("leaderboards-update", snapshot);
        }
      },
    });
  });
  ipcMain.handle("owned-skins", event => readOwnedSkins(withClientRequest,
    () => clientConnected && !simDesktop && desktop && !desktop.isDestroyed() && event.sender === desktop.webContents));
  ipcMain.handle("history-game-detail", async (_event, payload) => {
    if (!historyGameService) {
      return { ok: false, source: "fallback", detail: null, error: "Match details are unavailable." };
    }
    const result = await historyGameService.fetchGameDetail(payload || {});
    if (
      result &&
      result.ok &&
      result.source !== "fallback" &&
      result.detail &&
      !result.detail.partial &&
      matchRecorder
    ) {
      const updated = matchRecorder.updateFromDetail(payload && payload.gameId, result.detail, itemNames);
      if (updated.changed) sendState();
    }
    return result;
  });
  ipcMain.handle("save-settings", (_event, patch) => {
    const next = { ...settings, ...(patch || {}), nudge: patch?.nudge || settings.nudge };
    if (patch && patch.hudNudge) next.hudNudge = { ...settings.hudNudge, ...patch.hudNudge };
    settings = normalizeSettings(next);
    saveSettings();
    applyLoginItemSettings();
    sendState({ forceDesktop: true });
    return publicSettings(settings, currentInstallKind());
  });
  ipcMain.handle("personal-note-load", (_event, payload) => {
    const championId = Number(payload && payload.championId) || 0;
    const buildMode = String((payload && payload.buildMode) || "").toLowerCase();
    return {
      text: loadPersonalNote(app.getPath("userData"), championId, buildMode),
    };
  });
  ipcMain.handle("personal-note-save", (_event, payload) => {
    const championId = Number(payload && payload.championId) || 0;
    const buildMode = String((payload && payload.buildMode) || "").toLowerCase();
    const text = typeof (payload && payload.text) === "string" ? payload.text : "";
    return {
      text: savePersonalNote(app.getPath("userData"), championId, buildMode, text),
    };
  });
  ipcMain.handle("apply-runes", async () => applyCurrentRunes());
  ipcMain.handle("apply-spells", async () => applyCurrentSpells());
  ipcMain.handle("import-loadout", async () => importCurrentLoadout());
  ipcMain.handle("check-updates", async () => {
    if (!updater) return updateState;
    updateState = await updater.check();
    sendState();
    return updateState;
  });
  ipcMain.handle("install-update", async () => {
    if (!updater) return updateState;
    updateState = await updater.downloadAndInstall();
    sendState();
    return updateState;
  });
  ipcMain.handle("toggle-taken", (_event, name) => {
    const match = resolveTyped(name);
    if (!match) return viewState();
    if (session.taken.includes(match.augmentId)) {
      session.taken = session.taken.filter((id) => id !== match.augmentId);
    } else {
      session.taken.push(match.augmentId);
    }
    sendState();
    return viewState();
  });
  ipcMain.handle("add-item-set", async (_event, payload) => addCurrentItemSet(payload || {}));
  ipcMain.handle("select-build", async (_event, payload) => {
    const selected = liveMatch && typeof liveMatch.selectBuild === "function"
      ? liveMatch.selectBuild(payload && payload.buildSlug, payload && payload.skillId)
      : null;
    if (selected) {
      championBuild = selected;
    } else if (championBuild) {
      if (payload && payload.buildSlug) championBuild.selectedBuildSlug = payload.buildSlug;
      if (payload && payload.skillId) championBuild.selectedSkillId = payload.skillId;
      const chosen = (championBuild.builds || []).find((build) => build.slug === championBuild.selectedBuildSlug);
      if (chosen) {
        championBuild.items = chosen.items;
        championBuild.buildName = chosen.name;
        championBuild.title = chosen.title || chosen.name;
        championBuild.funBuildId = chosen.funBuildId || "";
        championBuild.whyItWorks = chosen.whyItWorks || chosen.note || "";
        championBuild.augments = chosen.augments || [];
        championBuild.sourceLabel = chosen.sourceLabel || championBuild.sourceLabel;
        championBuild.sourceUrl = chosen.sourceUrl || championBuild.sourceUrl;
      }
      const skill = (championBuild.skillOrders || []).find((row) => row.id === championBuild.selectedSkillId);
      if (skill) {
        championBuild.skillPath = skill.path || championBuild.skillPath;
        championBuild.skillOrder = skill.order || championBuild.skillOrder;
      }
    }
    sendState();
    return championBuild;
  });
  ipcMain.handle("hud-nudge", (_event, dx, dy) => {
    settings.hudNudge.x = Math.round((settings.hudNudge.x || 0) + Number(dx || 0));
    settings.hudNudge.y = Math.round((settings.hudNudge.y || 0) + Number(dy || 0));
    saveSettings();
    sendState();
    return settings.hudNudge;
  });
  ipcMain.handle("remove-blitz-sets", async () => {
    if (live.inGame) return {ok:false,message:"Wait until the match ends to remove item sets."};
    try {
      const client = await withClientRequest();
      if (!client.ok) return client;
      return await removeBlitzSets(client.request, {
        clientDir:require("./lcu").clientDirectory(), userDataDir:app.getPath("userData"),
      });
    } catch (error) {
      return {ok:false,message:error.message};
    }
  });
  ipcMain.handle("remove-item-sets", async () => removeCurrentItemSets());
  ipcMain.handle("open-external", async (_event, url) => {
    if (!allowedExternalUrl(url)) return false;
    await shell.openExternal(url);
    return true;
  });
  ipcMain.handle("pick-champion", async (event, key, id) => {
    if (!desktop || event.sender !== desktop.webContents || !liveMatch || simDesktop || live.inGame) {
      return { ok: false, message: "Open a live ARAM lobby to pick." };
    }
    const result = await liveMatch.pickChampion(key, id);
    void refreshLive().catch(error => log("Lobby refresh failed: " + error.message));
    return result;
  });
  ipcMain.handle("set-offer", (_event, names) => {
    const list = offerEntries(names);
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
  ipcMain.handle("open-credit", async (_event, url) => {
    const target = typeof url === "string" && /^https:\/\//.test(url) ? url : CREDIT_URL;
    await shell.openExternal(target);
  });
}

async function captureAndQuit() {
  const target = simDesktop ? desktop : overlay;
  if (!target || target.isDestroyed()) {
    app.quit();
    return;
  }
  if (screenshotWidth >= 1040 && target === desktop) {
    const shotHeight = screenshotHeight >= 600 ? screenshotHeight : 880;
    target.setSize(screenshotWidth, shotHeight);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (screenshotOpenLinks && target === desktop && !target.isDestroyed()) {
    await target.webContents.executeJavaScript(`(() => {
      const toggles = document.querySelectorAll(".scout-links-toggle:not(:disabled)");
      const btn = toggles[toggles.length - 1];
      btn?.click();
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 350));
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
  extendCatalog(stats.catalog, [{ name: "Bolstered" }]);
  if (ocrFile) {
    const result = await readOfferFromPng(ocrFile, stats.catalog.list, { x: 0, y: 0 });
    process.stdout.write(`${JSON.stringify(result)}\n`);
    app.quit();
    return;
  }
  if (simName) loadFixture(simName);
  if (simLevelup) loadLevelupFixture();
  loadFunIndex();
  matchRecorder = createMatchRecorder({ userDataDir: app.getPath("userData") });
  historyGameService = createHistoryGameService({
    userDataDir: app.getPath("userData"),
    readChampByNumeric: cachedChampionLookup,
    simDesktop,
    readAuth: findClientAuth,
    readGame: (auth, gameId) => readMatchHistoryGame(auth, gameId),
    readRankedStats: (auth, puuid) => readRankedStats(auth, puuid),
    readLocalPuuid: async () => {
      const auth = await findClientAuth();
      if (!auth) return "";
      try {
        const payload = await lcuRequest(auth, "GET", "/lol-summoner/v1/current-summoner");
        return summonerPuuid(payload);
      } catch (_error) {
        return "";
      }
    },
  });
  void backfillHistoryMatches(false);
  updater = createUpdater({
    busy: currentUpdateActivity,
    currentVersion: app.getVersion(),
    userDataDir: app.getPath("userData"),
    onChange: (next) => {
      updateState = next;
      sendState();
    },
  });
  updateState = updater.snapshot();
  codeChannel.startBootWatch(app.getPath("userData"), () => {
    log("Code update rolled back after a failed startup.");
    updateState = updater.snapshot();
    sendState();
  });
  liveMatch = createLiveMatch({
    readLobby: !simDesktop,
    onSpellCheck: headless || simDesktop ? null : require("./spellReminder").check,
    patch: (stats && stats.statsPatch) || "26.24",
    catalog: { champions: stats.champions || [] },
    userDataDir: app.getPath("userData"),
    getFunIndex: () => funIndex,
    getChampionPage: () => championPage,
    getItemsByName: () => itemsByName,
    getSettings: () => settings,
    logTiming: timingLog,
    log,
    onLobbyUpdate: (next) => {
      if (!next) return;
      if (!next.live?.inGame || next.live.gameTime === 0) updateScout(next);
      if (next.live) live = next.live;
      if (next.roster) roster = next.roster;
      if (Object.prototype.hasOwnProperty.call(next, "championBuild")) championBuild = next.championBuild || null;
      clientConnected = Boolean(next.clientConnected);
      if (Object.prototype.hasOwnProperty.call(next, "champSelect")) champSelect = next.champSelect || null;
      if (Object.prototype.hasOwnProperty.call(next, "benchOptions")) benchOptions = next.benchOptions || [];
      sendState();
    },
  });
  loadLookups(app.getPath("userData")).catch(() => {});
  if (simDesktop) applySimDesktop();
  if (!simDesktop && !simName && !simLevelup && !headless && !screenshotPath) {
    const friends = createFriends({
      store: sessionStore(app.getPath("userData"), require("electron").safeStorage),
      presence: friendPresence,
    });
    ipcMain.handle("friends", (event, action, value) => {
      if (!desktop || event.sender !== desktop.webContents || event.senderFrame !== event.sender.mainFrame) return;
      return friends(action, value);
    });
    const heartbeat = setInterval(async () => {
      const result = await friends();
      if (desktop && !desktop.isDestroyed()) desktop.webContents.send("friends-update", result);
    }, 12000);
    app.once("before-quit", () => clearInterval(heartbeat));
  }
  await ensureChampionPage(currentChampionId());
  registerIpc();
  createOverlay();
  warmWorker();
  if (!headless) {
    applyLoginItemSettings();
    createTray();
    if (!startHidden) {
      createDesktop(true, desktopTab);
  startLeaderboardsRefreshLoop(app.getPath("userData"), (snapshot) => {
    if (desktop && !desktop.isDestroyed()) {
      desktop.webContents.send("leaderboards-update", snapshot);
    }
  });
    }
    if (!simDesktop) {
      lcuWs = createLcuWsClient({
        onEvent: (event) => {
          const uri = String(event?.uri || "");
          applyPhaseNavigation(phaseNavigation.onEvent(event));
          if (liveMatch && typeof liveMatch.noteLcuEvent === "function") liveMatch.noteLcuEvent(event);
          if (
            uri.includes("/lol-champ-select/v1/session") ||
            uri.includes("/lol-lobby-team-builder/champ-select/v1/subset-champion-list")
          ) {
            // During a game, late champ-select events only check the authoritative gameflow phase.
            if (liveMatch && typeof liveMatch.isGameActive === "function" && liveMatch.isGameActive()) {
              triggerLiveRefresh({ forceGameflow: true });
            } else {
              triggerLiveRefresh({ forceChampSelect: true, forceGameflow: true });
            }
          } else if (uri === "/lol-lobby/v2/lobby") {
            triggerLiveRefresh({ forceGameflow: true });
          } else if (uri.includes("/lol-gameflow/v1/")) {
            triggerLiveRefresh({ forceGameflow: true, forceChampSelect: true });
          }
        },
        onStatus: (wsUp) => {
          log(`LCU websocket ${wsUp ? "connected" : "disconnected"}`);
          scheduleLivePoll();
        },
      });
      stopLockfileWatch = watchLockfile(() => {
        if (!clientConnected) triggerLiveRefresh({ forceGameflow: true });
      });
    }
    if(!simDesktop)globalShortcut.register("CommandOrControl+Shift+F9",localReport);
    if (!simDesktop) globalShortcut.register("CommandOrControl+Shift+L", () => {
      scoutMuted = !scoutMuted;
      if (scoutMuted) scoutWindow.close();
    });
    globalShortcut.register("CommandOrControl+Shift+M", () => createDesktop(true, "live"));
    await refreshLive({ forceGameflow: true, forceChampSelect: true });
    scheduleLivePoll();
    scheduleOcr();
    if (!simDesktop) {
      updater.check().then((next) => {
        updateState = next;
        sendState();
      }).catch(() => {});
    }
    setInterval(() => {
      loadStats(app.getPath("userData"))
        .then((next) => {
          stats = next;
          extendCatalog(stats.catalog, [{ name: "Bolstered" }]);
          gradePage = null;
          pageRefresh = 0;
          pageRequest++;
          loadFunIndex();
          sendState({ desktop: "catalog" });
        })
        .catch((error) => log(`Refresh failed: ${error.message}`));
    }, 24 * 60 * 60 * 1000);
  } else {
    sendState();
  }
}

if (process.platform === "win32") app.setAppUserModelId("com.mayhemnotes.app");

if(argValue("--watch-start")&&process.env.PORTABLE_EXECUTABLE_FILE){
  const check=require("./portableCheck");
  app.whenReady().then(()=>check.watch(app.getPath("userData"),argValue("--watch-start"),async()=>{
    if(!app.requestSingleInstanceLock())return;
    app.releaseSingleInstanceLock();
    await check.launch(process.env.PORTABLE_EXECUTABLE_FILE,[]);
  })).catch(e=>log(e.message)).finally(()=>app.quit());
} else if (!headless && !simDesktop && !simLevelup && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.whenReady().then(boot).catch((error) => {
    const userDataDir = app.getPath("userData");
    const { appRoot, packagedRoot } = require("../shared/appPaths");
    const { readJson } = require("../shared/channelState");
    const channelRollback = require("../shared/channelRollback");
    const active = readJson(path.join(require("../shared/appPaths").channelDir(userDataDir), "active.json"));
    if (channelRollback.bundleBootIsUnconfirmed(userDataDir)) {
      channelRollback.handleBundleBootFailure(userDataDir, active, error);
      codeChannel.relaunchApp();
      return;
    }
    log(`Startup failed: ${error.stack || error.message}`);
    app.quit();
  });
}

app.on("second-instance", () => createDesktop(true));
app.on("window-all-closed", () => {
  if (headless) app.quit();
});
app.on("will-quit", () => { stopLeaderboardsRefreshLoop(); });
app.on("before-quit", () => {
  isQuitting = true;
});
app.on("will-quit", () => {
  isQuitting = true;
  lcuWs?.close();
  stopLockfileWatch?.();
  if (wsWakeTimer) clearTimeout(wsWakeTimer);
  scoutWindow.destroy();
  require("./spellReminder").hide();
  rimWatch?.kill();
  gameFocusLoop.stop();
  stopFocusWatch();
  globalShortcut.unregisterAll();
  if (pollTimer) clearTimeout(pollTimer);
  if (ocrTimer) clearTimeout(ocrTimer);
});
