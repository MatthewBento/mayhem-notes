"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("mayhem", {
  onState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on("state", listener);
    return () => ipcRenderer.removeListener("state", listener);
  },
  ready: () => ipcRenderer.send("overlay-ready"),
  setOffer: (names) => ipcRenderer.invoke("set-offer", names),
  markTaken: (name) => ipcRenderer.invoke("mark-taken", name),
  removeTaken: (augmentId) => ipcRenderer.invoke("remove-taken", augmentId),
  clearOffer: () => ipcRenderer.invoke("clear-offer"),
  nudge: (dx, dy) => ipcRenderer.invoke("nudge", dx, dy),
  openCredit: () => ipcRenderer.invoke("open-credit"),
});
