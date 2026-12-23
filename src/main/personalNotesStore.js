"use strict";

const fs = require("fs");
const path = require("path");
const {
  loadNotesFromJson,
  getNote,
  setNote,
  serializeNotesStore,
} = require("../shared/personalNotes");

let memoryStore = null;

function notesFile(userDataDir) {
  return path.join(userDataDir, "personal-notes.json");
}

function readStore(userDataDir) {
  if (memoryStore) return memoryStore;
  try {
    memoryStore = loadNotesFromJson(fs.readFileSync(notesFile(userDataDir), "utf8"));
  } catch (_error) {
    memoryStore = {};
  }
  return memoryStore;
}

function writeStore(userDataDir, store) {
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(notesFile(userDataDir), serializeNotesStore(store));
  memoryStore = store;
}

function loadPersonalNote(userDataDir, championId, buildMode) {
  return getNote(readStore(userDataDir), championId, buildMode);
}

function savePersonalNote(userDataDir, championId, buildMode, text) {
  const current = readStore(userDataDir);
  const { store: next, changed } = setNote(current, championId, buildMode, text);
  if (!changed) return getNote(current, championId, buildMode);
  const file = notesFile(userDataDir);
  const hadFile = fs.existsSync(file);
  const empty = !Object.keys(next).length;
  if (empty && !hadFile) {
    memoryStore = next;
    return "";
  }
  writeStore(userDataDir, next);
  return getNote(next, championId, buildMode);
}

function resetPersonalNotesCache() {
  memoryStore = null;
}

module.exports = {
  notesFile,
  loadPersonalNote,
  savePersonalNote,
  resetPersonalNotesCache,
  readStore,
};