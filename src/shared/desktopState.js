"use strict";

const WAITING_ROSTER = {
  waiting: true,
  inGame: false,
  message: "Waiting for a League game — start a match or custom game and players will appear here",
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
  };
  if (state && state.forceTab) payload.forceTab = true;
  return payload;
}

function liveDesktopPayload(state) {
  return {
    kind: "live",
    patch: state && state.patch,
    roster: (state && state.roster) || waitingRoster(),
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
    patch: "",
    tabChanged: false,
    buildsChanged: false,
    rosterChanged: false,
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
    patch: current.patch,
    tabChanged: false,
    buildsChanged: false,
    rosterChanged: false,
  };

  if (payload && payload.patch) next.patch = payload.patch;

  const forceTab = Boolean(payload && payload.forceTab && payload.tab);
  const bootTab = !current.booted && payload && payload.tab;
  if (forceTab || bootTab) {
    next.tabChanged = next.tab !== payload.tab;
    next.tab = payload.tab;
  }

  if (!current.booted && payload && payload.funBuilds) {
    next.funBuilds = payload.funBuilds;
    if (payload.selectedChampion) next.selectedChampion = payload.selectedChampion;
    if (payload.selectedAugment) next.selectedAugment = payload.selectedAugment;
    if (payload.buildMode) next.buildMode = payload.buildMode;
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
