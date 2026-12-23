"use strict";

function skillLetters(value) {
  return String(value || "")
    .split(/[^QWER]+/i)
    .map((part) => part.toUpperCase())
    .filter((letter) => letter === "Q" || letter === "W" || letter === "E" || letter === "R");
}

function uniqueBasics(letters) {
  const seen = [];
  for (const letter of letters) {
    if ((letter === "Q" || letter === "W" || letter === "E") && !seen.includes(letter)) seen.push(letter);
  }
  return seen;
}

function publishedSkills(pageOrSkills) {
  const skills = pageOrSkills && pageOrSkills.skills && !Array.isArray(pageOrSkills.skills)
    ? pageOrSkills.skills
    : pageOrSkills;
  const orderLetters = uniqueBasics(skillLetters(skills && (skills.order || skills.skillOrder)));
  const path = Array.isArray(skills && (skills.path || skills.skillPath))
    ? (skills.path || skills.skillPath)
        .map((letter) => String(letter || "").toUpperCase())
        .filter((letter) => letter === "Q" || letter === "W" || letter === "E" || letter === "R")
    : [];
  const fromPath = uniqueBasics(path);
  const basics = orderLetters.length ? orderLetters : fromPath;
  return {
    skillOrder: basics.length ? basics.join(" > ") : "",
    skills: basics,
    skillPath: path,
    pickRate: (skills && skills.pickRate) || "",
    winRate: (skills && skills.winRate) || "",
  };
}

function applyPublishedSkills(choice, pageOrSkills) {
  const published = publishedSkills(pageOrSkills);
  if (!choice) return published;
  return {
    ...choice,
    skillOrder: published.skillOrder,
    skills: published.skills,
    skillPath: published.skillPath,
  };
}

const api = {
  skillLetters,
  publishedSkills,
  applyPublishedSkills,
};

if (typeof module === "object" && module.exports) {
  module.exports = api;
}
if (typeof window !== "undefined") {
  window.MayhemPublishedSkills = api;
}
