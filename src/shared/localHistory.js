"use strict";

const { normalizeRecapTimeline } = require("./matchRecap");

const HISTORY_LIMIT = 40;

function asNumber(value) {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function champKey(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function normalizeLocalMatch(raw) {
  if (!raw || typeof raw !== "object") return null;
  const championName = String(raw.championName || raw.champion || "").trim();
  if (!championName) return null;
  const win = raw.win === true ? true : raw.win === false ? false : null;
  const items = Array.isArray(raw.items)
    ? raw.items
        .map((item) => ({
          id: asNumber(item && (item.id || item.itemID || item.gameItemId)) || 0,
          name: String((item && item.name) || ""),
        }))
        .filter((item) => item.id || item.name)
    : [];
  const augments = Array.isArray(raw.augments)
    ? raw.augments
        .map((augment) => {
          const scalar = typeof augment === "string" || typeof augment === "number" ? augment : "";
          return {
            augmentId: String(augment?.augmentId || augment?.id || scalar),
            name: String(augment?.name || scalar),
          };
        })
        .filter((augment) => augment.augmentId || augment.name)
    : [];
  return {
    id: String(raw.id || raw.gameId || `${raw.endedAt || ""}-${championName}`),
    gameId: raw.gameId || "",
    endedAt: Number(raw.endedAt) || Date.now(),
    championId: raw.championId || "",
    championName,
    gameMode: String(raw.gameMode || raw.mode || "League"),
    win,
    review: Array.isArray(raw.review)?raw.review.slice(0,12):[],
    damage: Number.isFinite(raw.damage)?raw.damage:null,
    kills: asNumber(raw.kills),
    deaths: asNumber(raw.deaths),
    assists: asNumber(raw.assists),
    scoreboard: Array.isArray(raw.scoreboard) ? raw.scoreboard
      .filter(p => typeof p?.championName === "string" && p.championName.trim() && ["ally", "enemy"].includes(p.side))
      .slice(0, 16)
      .map(p => ({
        championName: p.championName.trim(), side: p.side, you: p.you === true && p.side === "ally",
        kills: asNumber(p.kills), deaths: asNumber(p.deaths), assists: asNumber(p.assists),
      })) : [],
    items,
    augments,
    funBuildId: raw.funBuildId || "",
    funBuildName: raw.funBuildName || raw.buildName || "",
    duration: asNumber(raw.duration),
    teamId: asNumber(raw.teamId),
    recap: normalizeRecapTimeline(raw.recap),
  };
}

function loadLocalHistory(payload) {
  const rows = Array.isArray(payload) ? payload : payload && Array.isArray(payload.matches) ? payload.matches : [];
  return rows.map(normalizeLocalMatch).filter(Boolean).sort((a, b) => (b.endedAt || 0) - (a.endedAt || 0)).slice(0, HISTORY_LIMIT);
}

function upsertLocalMatch(history, match) {
  const next = normalizeLocalMatch(match);
  if (!next) return loadLocalHistory(history);
  const rows = loadLocalHistory(history).filter((row) => row.id !== next.id && !(next.gameId && row.gameId === next.gameId));
  rows.unshift(next);
  return rows.slice(0, HISTORY_LIMIT);
}

function winningAugmentSummary(history) {
  const wins = loadLocalHistory(history).filter((row) => row.win === true);
  const augmentCounts = new Map();
  const buildCounts = new Map();
  for (const match of wins) {
    for (const augment of match.augments || []) {
      const key = augment.name || augment.augmentId;
      if (!key) continue;
      augmentCounts.set(key, (augmentCounts.get(key) || 0) + 1);
    }
    if (match.funBuildName) {
      buildCounts.set(match.funBuildName, (buildCounts.get(match.funBuildName) || 0) + 1);
    }
  }
  const topAugments = [...augmentCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([name, winsCount]) => ({ name, wins: winsCount }));
  const topBuilds = [...buildCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([name, winsCount]) => ({ name, wins: winsCount }));
  return { wins: wins.length, topAugments, topBuilds };
}

function kdaLabel(match) {
  if (!match || match.kills == null || match.deaths == null || match.assists == null) return "—";
  return `${match.kills}/${match.deaths}/${match.assists}`;
}

function resultLabel(match) {
  if (!match || match.win == null) return "Finished";
  return match.win ? "Win" : "Loss";
}

function snapshotFromLive(input = {}) {
  const live = input.live || {};
  const build = input.build || {};
  const taken = input.taken || [];
  return normalizeLocalMatch({
    id: input.gameId ? `game-${input.gameId}` : `game-${Date.now()}`,
    gameId: input.gameId || "",
    endedAt: input.endedAt || Date.now(),
    championId: build.championId || live.championId || "",
    championName: live.championName || build.championName || "",
    gameMode: input.gameMode || live.gameMode || "",
    win: input.win,
    review: live.review,
    damage: live.damage,
    kills: live.kills,
    deaths: live.deaths,
    assists: live.assists,
    scoreboard: live.scoreboard,
    items: live.items || [],
    augments: taken,
    funBuildId: build.funBuildId || "",
    funBuildName: build.funBuildId ? build.buildName || build.title || "" : build.buildName || "",
    duration: live.gameTime,
    recap: input.recap || live.recap || [],
  });
}

module.exports = {
  HISTORY_LIMIT,
  normalizeLocalMatch,
  loadLocalHistory,
  upsertLocalMatch,
  winningAugmentSummary,
  kdaLabel,
  resultLabel,
  snapshotFromLive,
  champKey,
};
