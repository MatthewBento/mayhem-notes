"use strict";

const DEFAULT_RECAP_DEBOUNCE_MS = 2500;
const MAX_RECAP_EVENTS = 120;

const IGNORED_RECAP_ITEM_IDS = new Set([
  2003, // Health Potion
  2009, // Total Biscuit of Rejuvenation
  2010, // Total Biscuit of Everlasting Will
  2031, // Refillable Potion
  2033, // Corrupting Potion
  2047, // Oracle's Extract
  2052, // Poro-Snax
  2055, // Control Ward
  2138, // Elixir of Iron
  2139, // Elixir of Sorcery
  2140, // Elixir of Wrath
  2150, // Elixir of Skill
  2151, // Elixir of Avarice
  2152, // Elixir of Force
  2403, // Minion Dematerializer
  3340, // Stealth Ward
  3348, // Arcane Sweeper
  3349, // Poro-Snax (alt)
  3363, // Farsight Alteration
  3364, // Oracle Lens
]);

const IGNORED_RECAP_NAME_RE =
  /\b(potion|elixir|biscuit|ward|lens|poro-snax|oracle's extract|farsight alteration|arcane sweeper)\b/i;

function cleanGameTime(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.floor(num);
}

function formatGameTime(seconds) {
  const total = cleanGameTime(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function isIgnoredRecapItem(item) {
  if (!item || typeof item !== "object") return true;
  if (Number.isInteger(item.slot) && item.slot === 6) return true;
  const id = Number(item.id ?? item.itemID ?? item.itemId ?? item.gameItemId) || 0;
  if (id && IGNORED_RECAP_ITEM_IDS.has(id)) return true;
  const name = String(item.name || item.displayName || "").trim();
  if (!id && !name) return true;
  if (name && IGNORED_RECAP_NAME_RE.test(name)) return true;
  return false;
}

function itemKey(item) {
  if (item.id) return `id:${item.id}`;
  return `name:${item.name.toLowerCase()}`;
}

function normalizeRecapItems(items) {
  if (!Array.isArray(items)) return [];
  const counts = new Map();
  for (const raw of items) {
    if (isIgnoredRecapItem(raw)) continue;
    const id = Number(raw.id ?? raw.itemID ?? raw.itemId ?? raw.gameItemId) || 0;
    const name = String(raw.name || raw.displayName || "").trim();
    const count = Math.max(1, Math.min(6, Math.floor(Number(raw.count) || 1)));
    const entry = { id, name, count };
    const key = itemKey(entry);
    const existing = counts.get(key);
    if (existing) {
      existing.count = Math.min(6, existing.count + count);
      if (!existing.name && name) existing.name = name;
    } else {
      counts.set(key, entry);
    }
  }
  return [...counts.values()].sort((a, b) => itemKey(a).localeCompare(itemKey(b)));
}

function diffItemSnapshots(prevItems, nextItems) {
  const prev = normalizeRecapItems(prevItems);
  const next = normalizeRecapItems(nextItems);
  const prevMap = new Map(prev.map((item) => [itemKey(item), item]));
  const nextMap = new Map(next.map((item) => [itemKey(item), item]));
  const added = [];
  const removed = [];

  for (const [key, item] of nextMap.entries()) {
    const before = prevMap.get(key);
    const delta = item.count - (before ? before.count : 0);
    for (let i = 0; i < delta; i += 1) {
      added.push({ id: item.id, name: item.name });
    }
  }
  for (const [key, item] of prevMap.entries()) {
    const after = nextMap.get(key);
    const delta = item.count - (after ? after.count : 0);
    for (let i = 0; i < delta; i += 1) {
      removed.push({ id: item.id, name: item.name });
    }
  }
  if (!added.length && !removed.length) return null;
  return { added, removed };
}

function normalizeTimelineItem(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = Number(raw.id ?? raw.itemID ?? raw.itemId ?? raw.gameItemId) || 0;
  const name = String(raw.name || raw.displayName || "").trim();
  if (!id && !name) return null;
  return { id, name };
}

function normalizeRecapTimeline(raw) {
  if (!Array.isArray(raw)) return [];
  const normalized = [];
  for (let i = 0; i < raw.length; i += 1) {
    const entry = raw[i];
    if (!entry || typeof entry !== "object") continue;
    const gameTime = cleanGameTime(entry.gameTime);
    if (entry.kind === "augment") {
      const augmentId = String(entry.augmentId || entry.id || "").trim();
      const name = String(entry.name || augmentId).trim();
      if (!augmentId && !name) continue;
      normalized.push({
        kind: "augment",
        gameTime,
        augmentId,
        name,
        _index: i,
      });
    } else if (entry.kind === "build") {
      const added = Array.isArray(entry.added) ? entry.added.map(normalizeTimelineItem).filter(Boolean) : [];
      const removed = Array.isArray(entry.removed) ? entry.removed.map(normalizeTimelineItem).filter(Boolean) : [];
      if (!added.length && !removed.length) continue;
      normalized.push({
        kind: "build",
        gameTime,
        added,
        removed,
        _index: i,
      });
    }
  }
  normalized.sort((a, b) => a.gameTime - b.gameTime || a._index - b._index);
  return normalized.slice(0, MAX_RECAP_EVENTS).map(({ _index, ...event }) => event);
}

function augmentKey(entry) {
  if (typeof entry === "string" || typeof entry === "number") {
    return String(entry).trim().toLowerCase();
  }
  if (!entry || typeof entry !== "object") return "";
  const id = String(entry.augmentId || entry.id || "").trim();
  const name = String(entry.name || "").trim();
  return (id || name).toLowerCase();
}

function createRecapTracker(options = {}) {
  const debounceMs = Number.isFinite(options.debounceMs) ? Math.max(0, options.debounceMs) : DEFAULT_RECAP_DEBOUNCE_MS;
  const nowFn = typeof options.now === "function" ? options.now : () => Date.now();

  let lastCommittedItems = [];
  let pending = null;
  let events = [];
  let recordedAugments = new Set();

  function commitPending() {
    if (!pending) return;
    const diff = diffItemSnapshots(lastCommittedItems, pending.items);
    if (diff) {
      events.push({
        kind: "build",
        gameTime: pending.gameTime,
        added: diff.added,
        removed: diff.removed,
      });
      lastCommittedItems = pending.items;
    }
    pending = null;
  }

  function observe(input = {}) {
    const gameTime = cleanGameTime(input.gameTime);
    const now = nowFn();

    if (Array.isArray(input.taken)) {
      const currentKeys = new Set();
      for (const raw of input.taken) {
        const key = augmentKey(raw);
        if (!key) continue;
        currentKeys.add(key);
        if (!recordedAugments.has(key)) {
          recordedAugments.add(key);
          const scalar = typeof raw === "string" || typeof raw === "number" ? String(raw).trim() : "";
          const augmentId = String((raw && (raw.augmentId || raw.id)) || scalar).trim();
          const name = String((raw && raw.name) || scalar || augmentId).trim();
          events.push({
            kind: "augment",
            gameTime,
            augmentId,
            name,
          });
        }
      }
      if (recordedAugments.size > currentKeys.size) {
        events = events.filter((event) => {
          if (event.kind !== "augment") return true;
          return currentKeys.has(augmentKey(event));
        });
        recordedAugments = currentKeys;
      }
    }

    if (input.inventoryKnown !== false && Array.isArray(input.items)) {
      if (pending && now - pending.updatedAt >= debounceMs) {
        commitPending();
      }
      const nextItems = normalizeRecapItems(input.items);
      const diffFromCommitted = diffItemSnapshots(lastCommittedItems, nextItems);
      if (!diffFromCommitted) {
        pending = null;
      } else if (debounceMs <= 0) {
        pending = { items: nextItems, gameTime, updatedAt: now };
        commitPending();
      } else if (pending && !diffItemSnapshots(pending.items, nextItems)) {
        if (now - pending.updatedAt >= debounceMs) {
          commitPending();
        }
      } else {
        pending = { items: nextItems, gameTime, updatedAt: now };
      }
    }
  }

  function flush() {
    commitPending();
    return normalizeRecapTimeline(events);
  }

  function snapshot() {
    return normalizeRecapTimeline(events);
  }

  function reset() {
    lastCommittedItems = [];
    pending = null;
    events = [];
    recordedAugments = new Set();
  }

  return {
    observe,
    flush,
    snapshot,
    reset,
  };
}

module.exports = {
  DEFAULT_RECAP_DEBOUNCE_MS,
  IGNORED_RECAP_ITEM_IDS,
  isIgnoredRecapItem,
  normalizeRecapItems,
  diffItemSnapshots,
  normalizeRecapTimeline,
  formatGameTime,
  createRecapTracker,
};
