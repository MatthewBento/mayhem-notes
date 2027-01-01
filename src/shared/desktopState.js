"use strict";

const WAITING_ROSTER = {
  waiting: true,
  inGame: false,
  message: "Start a match or custom game to see the players here.",
};

function waitingRoster() {
  return { ...WAITING_ROSTER };
}

function funBuildsPayload(funIndex) {
  if (!funIndex) return null;
  return {
    patch: funIndex.patch,
    champions: funIndex.champions,
    trapOnlyChampions: funIndex.trapOnlyChampions,
    augments: funIndex.augments,
    byId: funIndex.byId,
    trapsByChampion: funIndex.trapsByChampion,
  };
}

function bootDesktopPayload(state) {
  const payload = {
    kind: "boot",
    tab: (state && state.tab) || "live",
    patch: state && state.patch,
    roster: (state && state.roster) || waitingRoster(),
    funBuilds: funBuildsPayload(state && state.funIndex),
    selectedChampion: state && state.selectedChampion,
    selectedAugment: state && state.selectedAugment,
    buildMode: state && state.buildMode,
    championBuild: (state && state.championBuild) || null,
    liveFunBuilds: (state && state.liveFunBuilds) || null,
    liveGuide: (state && state.liveGuide) || null,
    liveView: (state && state.liveView) || "",
    settings: (state && state.settings) || null,
    clientConnected: Boolean(state && state.clientConnected),
    champSelect: (state && state.champSelect) || null,
    benchOptions: (state && state.benchOptions) || [],
    mode: (state && state.mode) || null,
    update: (state && state.update) || null,
    matchHistory: (state && state.matchHistory) || [],
    synergy: (state && state.synergy) || null,
    takenAugments: (state && state.takenAugments) || [],
    appVersion: (state && state.appVersion) || "",
    importPlan: (state && state.importPlan) || null,
    counterTips: (state && state.counterTips) || [],
    yearInAccount: (state && state.yearInAccount) || null,
    yearInLolYear: (state && state.yearInLolYear) || 0,
    avoidList: (state && state.avoidList) || [],
    avoidAlert: (state && state.avoidAlert) || [],
  };
  if (state && state.forceTab) payload.forceTab = true;
  if (state && state.refreshCatalog) payload.refreshCatalog = true;
  return payload;
}

function liveDesktopPayload(state) {
  return {
    kind: "live",
    patch: state && state.patch,
    roster: (state && state.roster) || waitingRoster(),
    championBuild: (state && state.championBuild) || null,
    liveFunBuilds: (state && state.liveFunBuilds) || null,
    liveGuide: (state && state.liveGuide) || null,
    settings: (state && state.settings) || null,
    clientConnected: Boolean(state && state.clientConnected),
    champSelect: (state && state.champSelect) || null,
    benchOptions: (state && state.benchOptions) || [],
    mode: (state && state.mode) || null,
    update: (state && state.update) || null,
    matchHistory: (state && state.matchHistory) || [],
    synergy: (state && state.synergy) || null,
    takenAugments: (state && state.takenAugments) || [],
    appVersion: (state && state.appVersion) || "",
    importPlan: (state && state.importPlan) || null,
    counterTips: (state && state.counterTips) || [],
    yearInAccount: (state && state.yearInAccount) || null,
    yearInLolYear: (state && state.yearInLolYear) || 0,
    avoidList: (state && state.avoidList) || [],
    avoidAlert: (state && state.avoidAlert) || [],
  };
}

function createUiState() {
  return {
    booted: false,
    tab: "live",
    buildMode: "champion",
    selectedChampion: "Singed",
    selectedAugment: "Mystic Punch",
    funBuilds: null,
    roster: null,
    rosterKey: "",
    championBuild: null,
    championBuildKey: "",
    liveFunBuilds: null,
    liveFunBuildsKey: "",
    liveGuide: null,
    liveGuideKey: "",
    liveView: "guide",
    settings: null,
    settingsKey: "",
    champSelect: null,
    champSelectKey: "",
    benchOptions: [],
    benchOptionsKey: "",
    mode: null,
    update: null,
    matchHistory: [],
    synergy: null,
    takenAugments: [],
    appVersion: "",
    importPlan: null,
    counterTips: [],
    yearInAccount: null,
    yearInLolYear: 0,
    avoidList: [],
    avoidAlert: [],
    clientConnected: false,
    patch: "",
    tabChanged: false,
    buildsChanged: false,
    rosterChanged: false,
    championBuildChanged: false,
    liveFunBuildsChanged: false,
    liveGuideChanged: false,
    settingsChanged: false,
    champSelectChanged: false,
    benchOptionsChanged: false,
  };
}

function applyDesktopPayload(ui, payload) {
  const current = ui || createUiState();
  const next = {
    booted: current.booted,
    tab: current.tab,
    buildMode: current.buildMode,
    selectedChampion: current.selectedChampion,
    selectedAugment: current.selectedAugment,
    funBuilds: current.funBuilds,
    roster: current.roster,
    rosterKey: current.rosterKey,
    championBuild: current.championBuild,
    championBuildKey: current.championBuildKey,
    liveFunBuilds: current.liveFunBuilds,
    liveFunBuildsKey: current.liveFunBuildsKey,
    liveGuide: current.liveGuide,
    liveGuideKey: current.liveGuideKey,
    liveView: current.liveView || "guide",
    settings: current.settings,
    settingsKey: current.settingsKey,
    champSelect: current.champSelect,
    champSelectKey: current.champSelectKey,
    benchOptions: current.benchOptions || [],
    benchOptionsKey: current.benchOptionsKey,
    mode: current.mode,
    update: current.update,
    matchHistory: current.matchHistory || [],
    synergy: current.synergy,
    takenAugments: current.takenAugments || [],
    appVersion: current.appVersion || "",
    importPlan: current.importPlan,
    counterTips: current.counterTips || [],
    yearInAccount: current.yearInAccount,
    yearInLolYear: current.yearInLolYear || 0,
    avoidList: current.avoidList || [],
    avoidAlert: current.avoidAlert || [],
    clientConnected: current.clientConnected,
    patch: current.patch,
    tabChanged: false,
    buildsChanged: false,
    rosterChanged: false,
    championBuildChanged: false,
    liveFunBuildsChanged: false,
    liveGuideChanged: false,
    settingsChanged: false,
    champSelectChanged: false,
    benchOptionsChanged: false,
  };

  if (payload && payload.patch) next.patch = payload.patch;

  const forceTab = Boolean(payload && payload.forceTab && payload.tab);
  const bootTab = !current.booted && payload && payload.tab;
  if (forceTab || bootTab) {
    // Manual navigation only changes the renderer's local tab, so an explicit
    // navigation request must always reach the renderer.
    next.tabChanged = forceTab || next.tab !== payload.tab;
    next.tab = payload.tab;
  }

  const refreshCatalog = Boolean(payload && payload.refreshCatalog && payload.funBuilds);
  if ((!current.booted && payload && payload.funBuilds) || refreshCatalog) {
    next.funBuilds = payload.funBuilds;
    if (!current.booted) {
      if (payload.selectedChampion) next.selectedChampion = payload.selectedChampion;
      if (payload.selectedAugment) next.selectedAugment = payload.selectedAugment;
      if (payload.buildMode) next.buildMode = payload.buildMode;
    }
    next.buildsChanged = true;
  }

  if (payload && (payload.kind === "boot" || payload.forceTab || payload.funBuilds || payload.tab)) {
    next.booted = true;
  }

  if (payload && Object.prototype.hasOwnProperty.call(payload, "roster")) {
    const rosterKey = JSON.stringify(payload.roster || null);
    next.roster = payload.roster;
    if (rosterKey !== current.rosterKey) {
      next.rosterKey = rosterKey;
      next.rosterChanged = true;
    }
  }

  if (payload && Object.prototype.hasOwnProperty.call(payload, "championBuild")) {
    const championBuildKey = JSON.stringify(payload.championBuild || null);
    next.championBuild = payload.championBuild;
    if (championBuildKey !== current.championBuildKey) {
      next.championBuildKey = championBuildKey;
      next.championBuildChanged = true;
    }
  }

  if ((!current.booted || (payload && payload.forceTab)) && payload && payload.liveView) {
    next.liveView = payload.liveView === "players" ? "players" : "guide";
  }

  if (payload && Object.prototype.hasOwnProperty.call(payload, "liveGuide")) {
    const liveGuideKey = JSON.stringify(payload.liveGuide || null);
    next.liveGuide = payload.liveGuide;
    if (liveGuideKey !== current.liveGuideKey) {
      next.liveGuideKey = liveGuideKey;
      next.liveGuideChanged = true;
    }
  }

  if (payload && Object.prototype.hasOwnProperty.call(payload, "liveFunBuilds")) {
    const liveFunBuildsKey = JSON.stringify(payload.liveFunBuilds || null);
    next.liveFunBuilds = payload.liveFunBuilds;
    if (liveFunBuildsKey !== current.liveFunBuildsKey) {
      next.liveFunBuildsKey = liveFunBuildsKey;
      next.liveFunBuildsChanged = true;
    }
  }

  if (payload && Object.prototype.hasOwnProperty.call(payload, "settings")) {
    const settingsKey = JSON.stringify(payload.settings || null);
    next.settings = payload.settings;
    if (settingsKey !== current.settingsKey) {
      next.settingsKey = settingsKey;
      next.settingsChanged = true;
    }
  }

  if (payload && Object.prototype.hasOwnProperty.call(payload, "champSelect")) {
    const champSelectKey = JSON.stringify(payload.champSelect || null);
    next.champSelect = payload.champSelect;
    if (champSelectKey !== current.champSelectKey) {
      next.champSelectKey = champSelectKey;
      next.champSelectChanged = true;
    }
  }

  if (payload && Object.prototype.hasOwnProperty.call(payload, "benchOptions")) {
    const benchOptionsKey = JSON.stringify(payload.benchOptions || []);
    next.benchOptions = payload.benchOptions || [];
    if (benchOptionsKey !== current.benchOptionsKey) {
      next.benchOptionsKey = benchOptionsKey;
      next.benchOptionsChanged = true;
    }
  }

  if (payload && Object.prototype.hasOwnProperty.call(payload, "mode")) {
    next.mode = payload.mode || null;
  }

  if (payload && Object.prototype.hasOwnProperty.call(payload, "clientConnected")) {
    next.clientConnected = Boolean(payload.clientConnected);
    if (next.clientConnected !== current.clientConnected) next.settingsChanged = true;
  }

  if (payload && Object.prototype.hasOwnProperty.call(payload, "update")) {
    next.update = payload.update || null;
  }
  if (payload && Object.prototype.hasOwnProperty.call(payload, "matchHistory")) {
    next.matchHistory = payload.matchHistory || [];
  }
  if (payload && Object.prototype.hasOwnProperty.call(payload, "synergy")) {
    next.synergy = payload.synergy || null;
  }
  if (payload && Object.prototype.hasOwnProperty.call(payload, "takenAugments")) {
    next.takenAugments = payload.takenAugments || [];
  }
  if (payload && payload.appVersion) next.appVersion = payload.appVersion;
  if (payload && Object.prototype.hasOwnProperty.call(payload, "importPlan")) {
    next.importPlan = payload.importPlan || null;
  }
  if (payload && Object.prototype.hasOwnProperty.call(payload, "counterTips")) {
    next.counterTips = payload.counterTips || [];
  }
  if (payload && Object.prototype.hasOwnProperty.call(payload, "yearInAccount")) {
    next.yearInAccount = payload.yearInAccount || null;
  }
  if (payload && Object.prototype.hasOwnProperty.call(payload, "yearInLolYear")) {
    next.yearInLolYear = Number(payload.yearInLolYear) || 0;
  }
  if (payload && Object.prototype.hasOwnProperty.call(payload, "avoidList")) {
    next.avoidList = Array.isArray(payload.avoidList) ? payload.avoidList : [];
  }
  if (payload && Object.prototype.hasOwnProperty.call(payload, "avoidAlert")) {
    next.avoidAlert = Array.isArray(payload.avoidAlert) ? payload.avoidAlert : [];
  }

  return next;
}

const api = {
  waitingRoster,
  funBuildsPayload,
  bootDesktopPayload,
  liveDesktopPayload,
  createUiState,
  applyDesktopPayload,
};

if (typeof module === "object" && module.exports) {
  module.exports = api;
}
if (typeof window !== "undefined") {
  window.MayhemDesktopState = api;
}
