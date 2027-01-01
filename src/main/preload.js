"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("mayhem", {
  report:()=>ipcRenderer.invoke("local-report"),
  fetchOwnedSkins: () => ipcRenderer.invoke("owned-skins"),
  fetchHistoryGame: (payload) => ipcRenderer.invoke("history-game-detail", payload),
  onState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on("state", listener);
    return () => ipcRenderer.removeListener("state", listener);
  },
  onDesktop: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on("desktop-state", listener);
    return () => ipcRenderer.removeListener("desktop-state", listener);
  },
  ready: () => ipcRenderer.send("overlay-ready"),
  desktopReady: () => ipcRenderer.send("desktop-ready"),
  desktopBoot: () => ipcRenderer.send("desktop-boot"),
  setDesktopTab: (tab) => ipcRenderer.send("desktop-tab", tab),
  setDesktopLiveView: (view) => ipcRenderer.send("desktop-live-view", view),
  pickChampion: (key, id) => ipcRenderer.invoke("pick-champion", key, id),
  setOffer: (names) => ipcRenderer.invoke("set-offer", names),
  markTaken: (name) => ipcRenderer.invoke("mark-taken", name),
  removeTaken: (augmentId) => ipcRenderer.invoke("remove-taken", augmentId),
  clearOffer: () => ipcRenderer.invoke("clear-offer"),
  nudge: (dx, dy) => ipcRenderer.invoke("nudge", dx, dy),
  openCredit: (url) => ipcRenderer.invoke("open-credit", url),
  openExternal: (url) => ipcRenderer.invoke("open-external", url),
  saveSettings: (patch) => ipcRenderer.invoke("save-settings", patch),
  avoidAdd: (payload) => ipcRenderer.invoke("avoid-add", payload),
  avoidRemove: (payload) => ipcRenderer.invoke("avoid-remove", payload),
  avoidNote: (payload) => ipcRenderer.invoke("avoid-note", payload),
  avoidDismiss: () => ipcRenderer.invoke("avoid-dismiss"),
  loadPersonalNote: (payload) => ipcRenderer.invoke("personal-note-load", payload),
  savePersonalNote: (payload) => ipcRenderer.invoke("personal-note-save", payload),
  applyRunes: () => ipcRenderer.invoke("apply-runes"),
  applySpells: () => ipcRenderer.invoke("apply-spells"),
  importLoadout: () => ipcRenderer.invoke("import-loadout"),
  checkUpdates: () => ipcRenderer.invoke("check-updates"),
  installUpdate: () => ipcRenderer.invoke("install-update"),
  toggleTaken: (name) => ipcRenderer.invoke("toggle-taken", name),
  addItemSet: (payload) => ipcRenderer.invoke("add-item-set", payload),
  removeBlitzSets: () => ipcRenderer.invoke("remove-blitz-sets"),
  removeItemSets: () => ipcRenderer.invoke("remove-item-sets"),
  selectBuild: (payload) => ipcRenderer.invoke("select-build", payload),
  hudNudge: (dx, dy) => ipcRenderer.invoke("hud-nudge", dx, dy),
  yearInSetBounds: (bounds) => ipcRenderer.invoke("yearin-set-bounds", bounds),
  yearInSetVisible: (visible) => ipcRenderer.invoke("yearin-set-visible", visible),
  yearInSetContentVisible: (visible) => ipcRenderer.invoke("yearin-set-content-visible", visible),
  yearInLoad: (payload) => ipcRenderer.invoke("yearin-load", payload),
  yearInReload: () => ipcRenderer.invoke("yearin-reload"),
  yearInOpenExternal: () => ipcRenderer.invoke("yearin-open-external"),
  onYearInLoadState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on("yearin-load-state", listener);
    return () => ipcRenderer.removeListener("yearin-load-state", listener);
  },
  onYearInMeasure: (callback) => {
    const listener = () => callback();
    ipcRenderer.on("yearin-measure", listener);
    return () => ipcRenderer.removeListener("yearin-measure", listener);
  },
});
