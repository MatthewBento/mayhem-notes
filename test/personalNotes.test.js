"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const {
  loadNotesFromJson,
  getNote,
  setNote,
  serializeNotesStore,
  isKnownBuildMode,
  normalizeNoteText,
  createPersonalNoteSession,
  createNoteEditor,
} = require("../src/shared/personalNotes");
const {
  loadPersonalNote,
  savePersonalNote,
  notesFile,
  resetPersonalNotesCache,
} = require("../src/main/personalNotesStore");

test("save and reload one note for a champion and mode", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mayhem-notes-"));
  resetPersonalNotesCache();
  savePersonalNote(dir, 103, "sr", "  Wave clear early  ");
  assert.equal(loadPersonalNote(dir, 103, "sr"), "Wave clear early");
  const raw = JSON.parse(fs.readFileSync(notesFile(dir), "utf8"));
  assert.equal(raw.notes["103:sr"], "Wave clear early");
});

test("missing note returns empty and does not create a file entry", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mayhem-notes-"));
  resetPersonalNotesCache();
  assert.equal(loadPersonalNote(dir, 222, "aram"), "");
  assert.equal(fs.existsSync(notesFile(dir)), false);
  assert.equal(savePersonalNote(dir, 222, "aram", "   "), "");
  assert.equal(fs.existsSync(notesFile(dir)), false);
});

test("ARAM and Mayhem notes for the same champion stay separate", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mayhem-notes-"));
  resetPersonalNotesCache();
  savePersonalNote(dir, 81, "aram", "poke lane");
  savePersonalNote(dir, 81, "mayhem", "grab augments fast");
  assert.equal(loadPersonalNote(dir, 81, "aram"), "poke lane");
  assert.equal(loadPersonalNote(dir, 81, "mayhem"), "grab augments fast");
  assert.equal(getNote(loadNotesFromJson(fs.readFileSync(notesFile(dir), "utf8")), 81, "sr"), "");
});

test("a late save for champion A does not apply after swapping to champion B", () => {
  const session = createPersonalNoteSession();
  session.setContext(81, "aram");
  const saveForA = session.snapshot();
  session.setContext(222, "aram");
  assert.equal(session.matchesSnapshot(saveForA), false);
  const saveForB = session.snapshot();
  assert.equal(session.matchesSnapshot(saveForB), true);
});

test("mode change shows the matching note context, not another mode", () => {
  let store = {};
  store = setNote(store, 81, "mayhem", "mayhem plan").store;
  store = setNote(store, 81, "aram", "aram plan").store;
  assert.equal(getNote(store, 81, "mayhem"), "mayhem plan");
  assert.equal(getNote(store, 81, "aram"), "aram plan");

  const session = createPersonalNoteSession();
  session.setContext(81, "mayhem");
  const mayhemLoad = session.snapshot();
  session.setContext(81, "aram");
  assert.equal(session.matchesSnapshot(mayhemLoad), false);
  assert.equal(getNote(store, 81, "aram"), "aram plan");
});

test("corrupt notes file loads as empty and does not throw", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mayhem-notes-"));
  resetPersonalNotesCache();
  fs.writeFileSync(notesFile(dir), "{this is not json");
  assert.equal(loadPersonalNote(dir, 103, "sr"), "");
  assert.doesNotThrow(() => loadPersonalNote(dir, 103, "sr"));
});

test("empty trimmed note deletes the stored entry and rewrites the file", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mayhem-notes-"));
  resetPersonalNotesCache();
  savePersonalNote(dir, 103, "sr", "hold tower");
  savePersonalNote(dir, 103, "sr", "  ");
  const raw = JSON.parse(fs.readFileSync(notesFile(dir), "utf8"));
  assert.equal(raw.notes["103:sr"], undefined);
});

test("notes cap at 280 characters and unknown keys are rejected", () => {
  const long = `${"a".repeat(300)}`;
  assert.equal(normalizeNoteText(long).length, 280);
  assert.equal(isKnownBuildMode("sr"), true);
  assert.equal(isKnownBuildMode("unknown"), false);
  const store = {};
  const attempt = setNote(store, 0, "sr", "nope");
  assert.equal(attempt.changed, false);
  assert.deepEqual(store, {});
});

test("serialize round-trip keeps only non-empty notes", () => {
  const store = { "81:aram": "hello" };
  const loaded = loadNotesFromJson(serializeNotesStore(store));
  assert.equal(loaded["81:aram"], "hello");
  assert.equal(loaded["81:mayhem"], undefined);
});
function editorFixture(save) {
  const timers = new Set();
  const editor = createNoteEditor({ championId: 81, buildMode: "aram" }, save, {
    setTimeout(fn, delay) {
      assert.equal(delay, 350);
      timers.add(fn);
      return fn;
    },
    clearTimeout(fn) { timers.delete(fn); },
  });
  return { editor, fire: () => [...timers].map(fn => fn()) };
}

test("cleanup before debounce saves the latest draft to the original champion and mode once", () => {
  const writes = [];
  const { editor, fire } = editorFixture(payload => writes.push(payload));
  editor.edit("p");
  editor.edit("poke");
  editor.flush();
  editor.flush();
  fire();
  assert.deepEqual(writes, [{ championId: 81, buildMode: "aram", text: "poke" }]);
});

test("a late save cannot make the editor accept stale text over newer input", async () => {
  let finish;
  const writes = [];
  const { editor, fire } = editorFixture(({ text }) => {
    writes.push(text);
    if (text === "A") return new Promise(resolve => { finish = resolve; });
  });
  assert.equal(editor.canLoad(), true);
  editor.edit("A");
  const [saving] = fire();
  editor.edit("AB");
  finish({ text: "A" });
  await saving;
  assert.equal(editor.canLoad(), false);
  fire();
  assert.deepEqual(writes, ["A", "AB"]);
});

test("an untouched editor never saves, but clearing a note persists an empty draft", () => {
  const writes = [];
  const { editor } = editorFixture(({ text }) => writes.push(text));
  editor.flush();
  editor.edit("");
  editor.flush();
  assert.deepEqual(writes, [""]);
});
