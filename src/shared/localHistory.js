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
    review: Array.isArray(raw.review) ? raw.review.slice(0, 12) : [],
    damage: Number.isFinite(raw.damage) ? raw.damage : null,
    kills: asNumber(raw.kills),
    deaths: asNumber(raw.deaths),
    assists: asNumber(raw.assists),
    scoreboard: Array.isArray(raw.scoreboard)
      ? raw.scoreboard
          .filter((p) => typeof p?.championName === "string" && p.championName.trim() && ["ally", "enemy"].includes(p.side))
          .slice(0, 16)
          .map((p) => ({
            championName: p.championName.trim(),
            side: p.side,
            you: p.you === true && p.side === "ally",
            kills: asNumber(p.kills),
            deaths: asNumber(p.deaths),
            assists: asNumber(p.assists),
          }))
      : [],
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

function needsDetailBackfill(match) {
  if (!match || typeof match !== "object" || !String(match.gameId || "").trim()) return false;
  const k = asNumber(match.kills);
  const d = asNumber(match.deaths);
  const a = asNumber(match.assists);
  if (k == null || d == null || a == null) return true;
  if (k === 0 && d === 0 && a === 0) return true;
  if (match.damage == null || match.damage === 0) return true;
  if (!Array.isArray(match.items) || match.items.length === 0) return true;
  if (match.win == null) return true;
  return false;
}

function extractLocalPlayerFromDetail(detail) {
  if (!detail || typeof detail !== "object") return null;
  const allies = Array.isArray(detail.ally?.players) ? detail.ally.players : [];
  const enemies = Array.isArray(detail.enemy?.players) ? detail.enemy.players : [];
  return allies.find((player) => player && player.you) || enemies.find((player) => player && player.you) || null;
}

function mergeDetailIntoMatch(match, detail, itemNames = {}) {
  if (!match || typeof match !== "object" || !detail || typeof detail !== "object" || detail.partial) {
    return { match, changed: false };
  }
  const you = extractLocalPlayerFromDetail(detail);
  if (!you) return { match, changed: false };

  let changed = false;
  const next = { ...match };

  const detailKills = asNumber(you.kills);
  const detailDeaths = asNumber(you.deaths);
  const detailAssists = asNumber(you.assists);
  if (detailKills != null && detailDeaths != null && detailAssists != null) {
    if (next.kills !== detailKills || next.deaths !== detailDeaths || next.assists !== detailAssists) {
      next.kills = detailKills;
      next.deaths = detailDeaths;
      next.assists = detailAssists;
      changed = true;
    }
  }

  const detailDamage = asNumber(you.damage ?? you.championDamage);
  if (detailDamage != null && detailDamage > 0 && next.damage !== detailDamage) {
    next.damage = detailDamage;
    changed = true;
  }

  const detailItems = Array.isArray(you.items)
    ? you.items
        .map((item) => {
          const id = asNumber(item && (item.id || item.itemID || item.gameItemId)) || 0;
          const existingName =
            (item && item.name) ||
            (Array.isArray(match.items) && match.items.find((row) => Number(row.id) === id)?.name) ||
            itemNames[id] ||
            itemNames[String(id)] ||
            "";
          return { id, name: String(existingName || "") };
        })
        .filter((item) => item.id > 0)
        .slice(0, 6)
    : [];
  if (detailItems.length) {
    const prevKey = (Array.isArray(next.items) ? next.items : []).map((row) => Number(row.id)).join(",");
    const nextKey = detailItems.map((row) => row.id).join(",");
    if (prevKey !== nextKey) {
      next.items = detailItems;
      changed = true;
    }
  }

  const detailWin =
    detail.ally && typeof detail.ally.win === "boolean" ? detail.ally.win : null;
  if (detailWin !== null && next.win !== detailWin) {
    next.win = detailWin;
    changed = true;
  }

  const detailDuration = asNumber(detail.duration);
  if (detailDuration != null && detailDuration > 0 && (!next.duration || next.duration < detailDuration)) {
    next.duration = detailDuration;
    changed = true;
  }

  return { match: changed ? normalizeLocalMatch(next) || next : match, changed };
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
  needsDetailBackfill,
  extractLocalPlayerFromDetail,
  mergeDetailIntoMatch,
  winningAugmentSummary,
  kdaLabel,
  resultLabel,
  snapshotFromLive,
  champKey,
};
