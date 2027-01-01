"use strict";

// Avoid list: players the user never wants on their team (or in their game) again.
// Stored locally in userData/avoid-list.json, keyed by PUUID with a Riot ID fallback.

const MAX_NOTE = 140;

function cleanText(value, max = 80) {
  return String(value == null ? "" : value).replace(/\s+/g, " ").trim().slice(0, max);
}

function normalizeRiotId(value) {
  const text = cleanText(value, 64).toLowerCase();
  if (!text || text === "#" || text === "unknown" || text === "unknown#unknown") return "";
  return text;
}

function playerRiotId(player) {
  if (!player) return "";
  const direct = cleanText(player.riotId, 64);
  if (direct && direct !== "#") return direct;
  const name = cleanText(player.gameName || player.riotIdGameName, 40);
  const tag = cleanText(player.tagLine || player.riotIdTagLine, 16);
  if (name && tag) return name + "#" + tag;
  return name || "";
}

function normalizeEntry(raw) {
  if (!raw || typeof raw !== "object") return null;
  const puuid = cleanText(raw.puuid, 120);
  const riotId = cleanText(raw.riotId, 64) || playerRiotId(raw);
  if (!puuid && !normalizeRiotId(riotId)) return null;
  return {
    puuid,
    riotId,
    champion: cleanText(raw.champion, 40),
    addedAt: cleanText(raw.addedAt, 40) || new Date().toISOString(),
    gameId: cleanText(raw.gameId, 40),
    note: cleanText(raw.note, MAX_NOTE),
  };
}

function normalizeAvoidList(raw) {
  const list = Array.isArray(raw) ? raw : raw && Array.isArray(raw.players) ? raw.players : [];
  const out = [];
  for (const item of list) {
    const entry = normalizeEntry(item);
    if (!entry) continue;
    if (out.some((existing) => sameAvoidedPlayer(existing, entry))) continue;
    out.push(entry);
  }
  return out;
}

function sameAvoidedPlayer(a, b) {
  if (!a || !b) return false;
  if (a.puuid && b.puuid) return a.puuid === b.puuid;
  const ra = normalizeRiotId(a.riotId);
  const rb = normalizeRiotId(b.riotId);
  return Boolean(ra && rb && ra === rb);
}

// PUUID first; Riot ID only when either side has no PUUID.
function matchesAvoided(entry, player) {
  if (!entry || !player || player.you) return false;
  const playerPuuid = cleanText(player.puuid, 120);
  if (entry.puuid && playerPuuid) return entry.puuid === playerPuuid;
  const riot = normalizeRiotId(playerRiotId(player));
  const stored = normalizeRiotId(entry.riotId);
  return Boolean(riot && stored && riot === stored);
}

function findAvoided(list, player) {
  return (list || []).find((entry) => matchesAvoided(entry, player)) || null;
}

function entryKey(entry) {
  if (!entry) return "";
  return entry.puuid ? "p:" + entry.puuid : "r:" + normalizeRiotId(entry.riotId);
}

function addAvoided(list, player, context = {}) {
  const current = normalizeAvoidList(list);
  if (!player || player.you || player.hidden || player.anonymous) return { list: current, added: false };
  const puuid = cleanText(player.puuid, 120);
  const riotId = playerRiotId(player);
  if (!puuid && !normalizeRiotId(riotId)) return { list: current, added: false };
  const existing = findAvoided(current, player);
  if (existing) {
    // Fill in a PUUID we learned later, and update the note if one was given.
    if (!existing.puuid && puuid) existing.puuid = puuid;
    if (context.note != null) existing.note = cleanText(context.note, MAX_NOTE);
    return { list: current, added: false, entry: existing };
  }
  const entry = normalizeEntry({
    puuid,
    riotId,
    champion: player.championName && !["Lobby", "Picking", "Not picked", "Unknown"].includes(player.championName) ? player.championName : "",
    addedAt: context.addedAt || new Date().toISOString(),
    gameId: context.gameId || "",
    note: context.note || "",
  });
  if (!entry) return { list: current, added: false };
  return { list: [entry, ...current], added: true, entry };
}

function removeAvoided(list, key) {
  const current = normalizeAvoidList(list);
  const target = typeof key === "string" ? key : entryKey(key);
  if (!target) return { list: current, removed: false };
  const next = current.filter((entry) => {
    if (entryKey(entry) === target) return false;
    if (typeof key === "object" && key) return !matchesAvoided(entry, key) && !sameAvoidedPlayer(entry, normalizeEntry(key) || {});
    // Allow removal by the other identifier too.
    if (target.startsWith("p:") && entry.puuid === target.slice(2)) return false;
    if (target.startsWith("r:") && normalizeRiotId(entry.riotId) === target.slice(2)) return false;
    return true;
  });
  return { list: next, removed: next.length !== current.length };
}

function setAvoidNote(list, key, note) {
  const current = normalizeAvoidList(list);
  const target = String(key || "");
  for (const entry of current) {
    if (entryKey(entry) === target) entry.note = cleanText(note, MAX_NOTE);
  }
  return current;
}

function rosterPlayers(roster) {
  if (!roster || roster.waiting) return [];
  return [...(Array.isArray(roster.blue) ? roster.blue : []), ...(Array.isArray(roster.red) ? roster.red : [])].filter(
    (player) => player && typeof player === "object",
  );
}

function yourSide(roster) {
  const players = rosterPlayers(roster);
  const you = players.find((player) => player.you);
  if (you && (you.team === "red" || you.team === "blue")) return you.team;
  // Champ select and pre-game lobbies always put your team on blue.
  if (roster && (roster.champSelect || roster.lobby)) return "blue";
  return "";
}

// Returns avoided players in the current roster with ON YOUR TEAM / OPPONENT.
function classifyAvoided(list, roster) {
  const entries = normalizeAvoidList(list);
  if (!entries.length) return [];
  const players = rosterPlayers(roster);
  if (!players.length) return [];
  const side = yourSide(roster);
  const enemiesHidden = Boolean(roster && roster.champSelect && roster.enemiesKnown === false);
  const hits = [];
  for (const player of players) {
    if (player.you || player.hidden || player.anonymous) continue;
    if (enemiesHidden && side && player.team !== side) continue;
    const entry = findAvoided(entries, player);
    if (!entry) continue;
    const key = entryKey(entry);
    if (hits.some((hit) => hit.key === key)) continue;
    const relation = side && player.team ? (player.team === side ? "ally" : "opponent") : "unknown";
    hits.push({
      key,
      puuid: entry.puuid || cleanText(player.puuid, 120),
      name: playerRiotId(player) || entry.riotId || "Unknown player",
      champion: player.championName && !["Lobby", "Picking", "Not picked"].includes(player.championName) ? player.championName : entry.champion || "",
      relation,
      label: relation === "ally" ? "ON YOUR TEAM" : relation === "opponent" ? "OPPONENT" : "IN YOUR GAME",
      note: entry.note || "",
      addedAt: entry.addedAt || "",
    });
  }
  return hits;
}

function rosterPhaseKind(roster) {
  if (!roster) return "none";
  if (roster.champSelect) return "select";
  if (roster.lobby) return "lobby";
  if (roster.waiting) return "none";
  if (roster.inGame) return "game";
  return "none";
}

function createAvoidAlertState() {
  return {
    session: 0,
    active: false,
    sawGame: false,
    lastKind: "none",
    leftPre: false,
    gapAfterGame: false,
    alerted: [],
    dismissed: false,
    visible: [],
  };
}

const IDLE_PHASES = new Set(["None", "EndOfGame", "PreEndOfGame", "WaitingForStats", "TerminatedInError"]);

// Once-per-game alerting. A session runs from lobby/champ select through the game.
// The alert shows when an avoided player is first seen in the session, and again only
// if a new avoided player shows up later (for example opponents revealed at game load).
function updateAvoidAlert(state, { roster, list, phase = "" } = {}) {
  const next = { ...(state || createAvoidAlertState()), alerted: [...((state && state.alerted) || [])] };
  const kind = rosterPhaseKind(roster);
  if (kind === "none") {
    next.visible = [];
    if (next.active && next.sawGame) next.gapAfterGame = true;
    if (next.active && !next.sawGame && IDLE_PHASES.has(phase)) next.leftPre = true;
    if (IDLE_PHASES.has(phase)) next.lastKind = "none";
    return next;
  }
  let fresh = !next.active;
  if (next.active && (kind === "select" || kind === "lobby")) {
    if (next.sawGame && (next.gapAfterGame || next.lastKind === "game")) fresh = true;
    if (!next.sawGame && next.leftPre) fresh = true;
  }
  if (fresh) {
    next.session += 1;
    next.active = true;
    next.sawGame = false;
    next.alerted = [];
    next.dismissed = false;
  }
  next.leftPre = false;
  next.gapAfterGame = false;
  if (kind === "game") next.sawGame = true;
  next.lastKind = kind;
  const hits = classifyAvoided(list, roster);
  const unseen = hits.filter((hit) => !next.alerted.includes(hit.key));
  if (unseen.length) {
    for (const hit of unseen) next.alerted.push(hit.key);
    next.dismissed = false;
  }
  next.visible = next.dismissed ? [] : hits;
  return next;
}

function dismissAvoidAlert(state) {
  return { ...state, dismissed: true, visible: [] };
}

module.exports = {
  MAX_NOTE,
  normalizeRiotId,
  playerRiotId,
  normalizeEntry,
  normalizeAvoidList,
  sameAvoidedPlayer,
  matchesAvoided,
  findAvoided,
  entryKey,
  addAvoided,
  removeAvoided,
  setAvoidNote,
  classifyAvoided,
  yourSide,
  rosterPhaseKind,
  createAvoidAlertState,
  updateAvoidAlert,
  dismissAvoidAlert,
};
