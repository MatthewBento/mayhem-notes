"use strict";

function formatRate(value) {
  if (value == null || value === "") return null;
  const numeric = Number(String(value).replace(/%/g, ""));
  if (!Number.isFinite(numeric)) return null;
  return String(Math.round(numeric * 100) / 100);
}

function appearanceRate(note) {
  return formatRate(note && note.appearance);
}

function globalPickRate(note) {
  return formatRate(note && note.pickRate);
}

function pillSubtitle(note, championName) {
  const who = championName || "this champion";
  const appearance = appearanceRate(note);
  const pick = globalPickRate(note);
  if (note && note.best) {
    if (appearance) return { topPick: true, detail: `${appearance}% on ${who}.` };
    if (pick) return { topPick: true, detail: `${pick}% of games.` };
    return { topPick: true, detail: "" };
  }
  if (pick) return { topPick: false, detail: `Picked in ${pick}% of games.` };
  if (appearance) return { topPick: false, detail: `Picked in ${appearance}% of ${who} games.` };
  return { topPick: false, detail: "" };
}

function compactCallout(note) {
  if (!note) return "";
  if (note.destiny && note.destiny.name) return String(note.destiny.name);
  if (note.funBuild) return "Fun build";
  return "";
}

function displayGrade(note) {
  const grade = String((note && note.grade) || "").trim();
  if (!grade) return "—";
  if (grade === "S+" || grade === "Avoid") return grade === "S+" ? "S" : "D";
  return grade.slice(0, 1);
}

function gradeTone(grade) {
  const letter = String(grade || "").toUpperCase();
  if (letter.startsWith("S")) return "gold";
  if (letter.startsWith("A") || letter.startsWith("B")) return "slate";
  return "muted";
}

if (typeof module !== "undefined") {
  module.exports = {
    formatRate,
    pillSubtitle,
    compactCallout,
    displayGrade,
    gradeTone,
  };
}
