"use strict";

const { normalizeName } = require("./matchName");

function parseGrades(html, champion, patch) {
  const page = html.match(/<title>(.*?) ARAM Mayhem Build: [^<]*?\((\d+\.\d+)\)<\/title>/i);
  if (!page || normalizeName(page[1].replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'")) !== normalizeName(champion)) return null;
  const [year, release] = patch.split(".").map(Number);
  if (page[2] !== patch && page[2] !== year + "." + (release - 1)) return null;
  const grades = {};
  for (const row of html.matchAll(/<tr class="augment-row[^>]*>([\s\S]*?)<\/tr>/g)) {
    const tier = row[1].match(/class="tier-pill">T([1-4])</);
    const title = row[1].match(/class="augment-name">([^<]+)</);
    if (!tier || !title) continue;
    const name = title[1].replace(/&#x27;|&#39;|&apos;/g, "'").replace(/&amp;/g, "&");
    grades[normalizeName(name)] = { name, grade: "ABCD"[Number(tier[1]) - 1], patch: page[2] };
  }
  return Object.keys(grades).length ? grades : null;
}

function gradeOffer(notes, champion, grades) {
  const order = ["S+", "S", "A", "B", "C", "D", "Avoid"];
  const result = notes.map(note => {
    if (!note.found) return note;
    const key = normalizeName(note.name);
    const pair = normalizeName(champion) + "/" + key;
    const primary = /^[SABCD]$/.test(note.tier) ? note.tier : "";
    const fallback = grades?.[key];
    const grade = primary || fallback?.grade || "";
    const source = primary ? "ARAM Mayhem" : grade ? "AM.net · " + fallback.patch : "No tier data";
    const row = { ...note, grade, gradeSource: source, badge: "", label: "" };
    if (pair === "brand/infernalconduit") {
      return { ...row, grade: "S+", gradeSource: "Signature pick",
        lines: ["Brand’s passive keeps applying burn stacks after a single spell."] };
    }
    if (pair === "karma/backtobasics") {
      return { ...row, grade: "Avoid", gradeSource: "Kit conflict",
        lines: ["Seals Mantra. You lose empowered Q, W healing and the team shield on E."] };
    }
    return row;
  });
  const ranked = result.filter(n => n.grade);
  if (ranked.length >= 3 && ranked.length === result.length && new Set(ranked.map(n => normalizeName(n.name))).size === result.length) {
    const sources = new Set(ranked.filter(n => !["S+", "Avoid"].includes(n.grade)).map(n => n.gradeSource));
    const best = Math.min(...ranked.map(n => order.indexOf(n.grade)));
    const top = ranked.filter(n => n.grade === order[best]);
    const secondary = ranked.map(n => grades?.[normalizeName(n.name)]?.grade);
    const agrees = secondary.every(Boolean) && ranked.every((n, i) => n === top[0] ||
      order.indexOf(secondary[i]) > order.indexOf(secondary[ranked.indexOf(top[0])]));
    if ((sources.size <= 1 || agrees || best === 0) && top.length === 1 && best <= 3) top[0].best = true;
  }
  return result;
}

module.exports = { parseGrades, gradeOffer };
