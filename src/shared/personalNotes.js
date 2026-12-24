"use strict";

const MAX_NOTE_LENGTH = 280;
const BUILD_MODES = new Set(["aram", "mayhem", "sr"]);

function normalizeNoteText(text) {
  const trimmed = String(text ?? "").trim();
  if (!trimmed) return "";
  return trimmed.slice(0, MAX_NOTE_LENGTH);
}

function isKnownBuildMode(buildMode) {
  return BUILD_MODES.has(String(buildMode || "").toLowerCase());
}

function noteKey(championId, buildMode) {
  const id = Number(championId) || 0;
  const mode = String(buildMode || "").toLowerCase();
  if (!id || !BUILD_MODES.has(mode)) return "";
  return `${id}:${mode}`;
}

function parseNotesStore(raw) {
  if (!raw || typeof raw !== "object") return {};
  const notes = raw.notes && typeof raw.notes === "object" ? raw.notes : {};
  const clean = {};
  for (const [key, value] of Object.entries(notes)) {
    if (typeof value !== "string") continue;
    const text = normalizeNoteText(value);
    if (text) clean[key] = text;
  }
  return clean;
}

function loadNotesFromJson(text) {
  try {
    return parseNotesStore(JSON.parse(text));
  } catch (_error) {
    return {};
  }
}

function getNote(store, championId, buildMode) {
  const key = noteKey(championId, buildMode);
  if (!key) return "";
  return store[key] || "";
}

function setNote(store, championId, buildMode, text) {
  const key = noteKey(championId, buildMode);
  if (!key) return { store, changed: false };
  const normalized = normalizeNoteText(text);
  const previous = store[key] || "";
  if (!normalized && !previous) return { store, changed: false };
  if (normalized === previous) return { store, changed: false };
  const next = { ...store };
  if (!normalized) delete next[key];
  else next[key] = normalized;
  return { store: next, changed: true };
}

function serializeNotesStore(store) {
  return JSON.stringify({ notes: store }, null, 2);
}

function createPersonalNoteSession() {
  let generation = 0;
  let championId = 0;
  let buildMode = "";

  function setContext(championNumericId, mode) {
    const nextId = Number(championNumericId) || 0;
    const nextMode = String(mode || "").toLowerCase();
    if (nextId !== championId || nextMode !== buildMode) {
      generation += 1;
      championId = nextId;
      buildMode = nextMode;
    }
    return generation;
  }

  function snapshot() {
    return { generation, championId, buildMode };
  }

  function matchesSnapshot(snap) {
    if (!snap) return false;
    return snap.generation === generation && snap.championId === championId && snap.buildMode === buildMode;
  }

  return { setContext, snapshot, matchesSnapshot };
}

// Each editor instance owns one champion/mode pair. Only user input changes
// the draft after the first edit, even when a load or save resolves late.
function createNoteEditor(context, save, timers = globalThis) {
  let pending = null;
  let timer = null;
  let edited = false;

  function flush() {
    if (timer !== null) timers.clearTimeout(timer);
    timer = null;
    if (pending === null) return;
    const text = pending;
    pending = null;
    return save({ ...context, text });
  }

  function edit(text) {
    edited = true;
    pending = text;
    if (timer !== null) timers.clearTimeout(timer);
    timer = timers.setTimeout(flush, 350);
  }

  return { edit, flush, canLoad: () => !edited };
}

module.exports = {
  createNoteEditor,
  MAX_NOTE_LENGTH,
  BUILD_MODES,
  isKnownBuildMode,
  normalizeNoteText,
  noteKey,
  parseNotesStore,
  loadNotesFromJson,
  getNote,
  setNote,
  serializeNotesStore,
  createPersonalNoteSession,
};