"use strict";

const fs = require("fs");
const path = require("path");

const MAYHEM_PAGE_PREFIX = "Mayhem Notes";
const MAYHEM_SET_PREFIX = "mayhem-notes-";
const ITEM_SETS_PUT_BYTE_BUDGET = 48 * 1024;
const ITEM_SETS_PUT_BYTE_LIMIT = 64 * 1024;
const ITEM_SETS_TOO_LARGE = "Item sets are too large for League. Remove unused sets in League and try again.";
const VALID_STYLES = new Set([8000, 8100, 8200, 8300, 8400]);

function isIntId(value) {
  return Number.isInteger(Number(value)) && Number(value) > 0;
}

function validateRuneWrite(runes) {
  if (!runes) return "No rune page to apply.";
  const ids = (runes.selectedPerkIds || []).map(Number);
  if (ids.length !== 9 || ids.some((id) => !isIntId(id))) {
    return "That rune page is incomplete.";
  }
  if (!VALID_STYLES.has(Number(runes.primaryStyleId)) || !VALID_STYLES.has(Number(runes.subStyleId))) {
    return "That rune page has an unknown tree.";
  }
  if (Number(runes.primaryStyleId) === Number(runes.subStyleId)) {
    return "Primary and secondary rune trees must be different.";
  }
  return "";
}

function pageBody(name, runes) {
  return {
    name,
    primaryStyleId: Number(runes.primaryStyleId),
    subStyleId: Number(runes.subStyleId),
    selectedPerkIds: runes.selectedPerkIds.map(Number),
    current: true,
  };
}

function findMayhemPage(pages) {
  return (pages || []).find(
    (page) => page && page.isEditable === true && String(page.name || "").startsWith(MAYHEM_PAGE_PREFIX),
  );
}

async function applyRunes(request, runes, options = {}) {
  const invalid = validateRuneWrite(runes);
  if (invalid) return { ok: false, message: invalid };
  const pages = (await request("GET", "/lol-perks/v1/pages")) || [];
  const inventory = (await request("GET", "/lol-perks/v1/inventory")) || {};
  const name = options.name || `${MAYHEM_PAGE_PREFIX}: ${options.championName || "Build"}`;
  const body = pageBody(name, runes);
  const existing = findMayhemPage(pages);
  let pageId = 0;
  try {
    if (existing && existing.id) {
      await request("PUT", `/lol-perks/v1/pages/${existing.id}`, body);
      pageId = Number(existing.id);
    } else if (inventory.canAddCustomPage === true) {
      const created = await request("POST", "/lol-perks/v1/pages", body);
      pageId = Number(created && created.id);
    } else {
      return { ok: false, message: "Your rune pages are full. Free up a page in League first." };
    }
  } catch (error) {
    return { ok: false, message: (error && error.message) || "League wouldn't write the rune page." };
  }
  if (!pageId) return { ok: false, message: "League did not return a rune page id." };
  try {
    await request("PUT", "/lol-perks/v1/currentpage", pageId);
  } catch (error) {
    return { ok: false, message: (error && error.message) || "League wouldn't switch to the new rune page." };
  }
  return { ok: true, message: "Runes applied.", pageId };
}

async function applySpells(request, spells, options = {}) {
  const spell1Id = Number(spells && (spells.spell1Id || spells[0]));
  const spell2Id = Number(spells && (spells.spell2Id || spells[1]));
  if (!isIntId(spell1Id) || !isIntId(spell2Id)) {
    return { ok: false, message: "No summoner spells to apply." };
  }
  if (options.locked) {
    return { ok: false, message: "Spells can only change before lock-in." };
  }
  try {
    await request("PATCH", "/lol-champ-select/v1/session/my-selection", { spell1Id, spell2Id });
    return { ok: true, message: "Summoner spells applied." };
  } catch (error) {
    const text = String((error && error.message) || "");
    if (/lock/i.test(text) || /phase/i.test(text)) {
      return { ok: false, message: "Spells can only change before lock-in." };
    }
    return { ok: false, message: text || "League wouldn't change summoner spells." };
  }
}

function itemSetUid(champId, buildSlug) {
  const slug = String(buildSlug || "standard")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "standard";
  return `${MAYHEM_SET_PREFIX}${champId}-${slug}`;
}

function itemSetTitle(buildName, champion) {
  const { itemSetTitle: sharedTitle } = require("../shared/itemBuild");
  return sharedTitle(buildName, champion);
}

function blockItems(ids) {
  return (ids || [])
    .map((id) => Number(id))
    .filter((id) => Number.isSafeInteger(id) && id > 0)
    .map((id) => ({ id: String(id), count: 1 }));
}

function buildItemSet(options) {
  const champId = Number(options.champId) || 0;
  const items = options.items || {};
  const blocks = [];
  const starterIds = [];
  const seenStarter = new Set();
  for (const raw of items.starter || []) {
    const id = Number(raw);
    if (!id || seenStarter.has(id)) continue;
    seenStarter.add(id);
    starterIds.push(id);
  }
  if (starterIds.length) blocks.push({ type: "Starters", items: blockItems(starterIds) });
  const finalIds = (items.final || []).length
    ? items.final
    : [...(items.core || []), ...(items.boots || []), ...(items.fourth || []), ...(items.fifth || []), ...(items.sixth || [])];
  if (finalIds.length) blocks.push({ type: "Final Build", items: blockItems(finalIds.slice(0, 6)) });
  else if ((options.flatItems || []).length) {
    blocks.push({ type: "Final Build", items: blockItems((options.flatItems || []).slice(0, 6)) });
  }
  const used = new Set((finalIds.length ? finalIds : options.flatItems || []).map((id) => Number(id)));
  const situational = (items.situational || []).filter((id) => !used.has(Number(id)));
  if (situational.length) {
    blocks.push({ type: "Situational", items: blockItems(situational) });
  }
  const map = options.map === "HA" || options.map === "SR" ? options.map : "any";
  const buildSlug = options.buildSlug || options.funBuildId || "standard";
  return {
    uid: options.uid || itemSetUid(champId, buildSlug),
    title: options.title || itemSetTitle(options.buildName || "Standard"),
    type: "custom",
    map,
    mode: "any",
    associatedChampions: champId ? [champId] : [],
    associatedMaps: [],
    sortrank: 0,
    startedFrom: "blank",
    preferredItemSlots: [],
    blocks: blocks.filter(block => block.items.length),
  };
}

function isMayhemItemSet(set) {
  return String((set && set.uid) || "").startsWith(MAYHEM_SET_PREFIX);
}

function mergeItemSets(existingSets, nextSet, options = {}) {
  const incoming = Array.isArray(nextSet) ? nextSet : [nextSet];
  const uids = new Set(incoming.map((set) => set && set.uid).filter(Boolean));
  let kept = (existingSets || []).filter((set) => !set || !uids.has(set.uid));
  if (options.replaceMayhem) {
    kept = kept.filter((set) => !isMayhemItemSet(set));
  }
  return [...kept, ...incoming];
}

function itemSetsPutPayload(current, itemSets) {
  return {
    accountId: current.accountId,
    timestamp: Date.now(),
    itemSets,
  };
}

function itemSetsPutByteLength(current, itemSets) {
  return Buffer.byteLength(JSON.stringify(itemSetsPutPayload(current, itemSets)), "utf8");
}

function pruneMayhemItemSetsForBudget(itemSets, current, options = {}) {
  const budget = options.byteBudget ?? ITEM_SETS_PUT_BYTE_BUDGET;
  const protectedUids = new Set(
    (options.protectedUids || []).filter(Boolean).map((uid) => String(uid)),
  );
  const next = [...(itemSets || [])];
  while (itemSetsPutByteLength(current, next) > budget) {
    const victim = next.findIndex(
      (set) => isMayhemItemSet(set) && !protectedUids.has(String(set.uid || "")),
    );
    if (victim < 0) break;
    next.splice(victim, 1);
  }
  return next;
}

function staleMayhemItemSets(existingSets, incomingSets) {
  const incomingUids = new Set((incomingSets || []).map((set) => set && set.uid).filter(Boolean));
  return (existingSets || []).some((set) => isMayhemItemSet(set) && !incomingUids.has(set.uid));
}

function stripMayhemItemSets(existingSets) {
  return (existingSets || []).filter((set) => !String((set && set.uid) || "").startsWith(MAYHEM_SET_PREFIX));
}

function backupPath(userDataDir) {
  return path.join(userDataDir, "item-sets-backup.json");
}

function writeBackupOnce(userDataDir, payload) {
  if (!userDataDir) return;
  const file = backupPath(userDataDir);
  if (fs.existsSync(file)) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(payload, null, 2));
}

async function readSummonerSets(request) {
  const summoner = await request("GET", "/lol-summoner/v1/current-summoner");
  if (!summoner || !summoner.summonerId) {
    throw new Error("Couldn't read the current summoner.");
  }
  const payload = (await request("GET", `/lol-item-sets/v1/item-sets/${summoner.summonerId}/sets`)) || {};
  if (!Array.isArray(payload.itemSets)) throw new Error("Could not read existing item sets safely.");
  return {
    summonerId: summoner.summonerId,
    accountId: summoner.accountId,
    itemSets: Array.isArray(payload.itemSets) ? payload.itemSets : [],
    raw: payload,
  };
}

async function putItemSets(request, current, itemSets) {
  if (itemSets.some(set => !set || typeof set !== "object" || Array.isArray(set))) {
    throw new Error("League returned incomplete item sets. Existing sets were left unchanged.");
  }
  // Personal and incoming sets can exceed the pruning target. Check the
  // exact UTF-8 body before replacing League's entire collection.
  const payload = itemSetsPutPayload(current, itemSets);
  if (Buffer.byteLength(JSON.stringify(payload), "utf8") > ITEM_SETS_PUT_BYTE_LIMIT) {
    const error = new Error(ITEM_SETS_TOO_LARGE);
    error.code = "ITEM_SETS_TOO_LARGE";
    throw error;
  }
  await request("PUT", `/lol-item-sets/v1/item-sets/${current.summonerId}/sets`, payload);
}

// League replaces the full list on PUT. Serialize manual and automatic edits.
let pendingEdit = Promise.resolve();
function editSets(action) {
  const result = pendingEdit.then(action);
  pendingEdit = result.catch(() => {});
  return result;
}

async function addItemSet(request, options = {}) {
  const nextSets = options.itemSets
    ? options.itemSets
    : [options.itemSet || buildItemSet(options)];
  const usable = nextSets.filter(set => Array.isArray(set?.blocks)).map(set => ({
    ...set,
    blocks: set.blocks.filter(block => Array.isArray(block?.items)).map(block => ({
      ...block,
      items: block.items.filter(item => Number.isSafeInteger(Number(item?.id)) && Number(item.id) > 0),
    })).filter(block => block.items.length),
  })).filter(set => set.blocks.length);
  if (!usable.length) return { ok: false, message: "That build has no items to add." };
  if (usable.some(set => !(set.associatedChampions?.[0] > 0))) {
    return { ok: false, message: "Champion ID unavailable. Try again before loading into game." };
  }
  const replaceMayhem = options.replaceMayhem === true;
  const current = await readSummonerSets(request);
  writeBackupOnce(options.userDataDir, current.raw && Object.keys(current.raw).length ? current.raw : { itemSets: current.itemSets });
  let merged = mergeItemSets(current.itemSets, usable, { replaceMayhem });
  const protectedUids = usable.map((set) => set.uid);
  merged = pruneMayhemItemSetsForBudget(merged, current, { protectedUids });
  const path = "/lol-item-sets/v1/item-sets/" + current.summonerId + "/sets";
  const signature = blocks => Array.isArray(blocks) && JSON.stringify(
    blocks.map(block => Array.isArray(block?.items) ? block.items.map(item => String(item?.id)) : null));
  const contains = sets => Array.isArray(sets) && usable.every(next => sets.some(saved =>
    saved && saved.uid === next.uid && saved.title === next.title &&
    Number(saved.associatedChampions?.[0]) === next.associatedChampions[0] &&
    saved.map === next.map &&
    signature(saved.blocks) === signature(next.blocks)));
  const needsWrite =
    (replaceMayhem && staleMayhemItemSets(current.itemSets, usable)) || !contains(current.itemSets);
  if (needsWrite) {
    try {
      await putItemSets(request, current, merged);
    } catch (error) {
      if (error?.code !== "ITEM_SETS_TOO_LARGE" && error?.statusCode !== 413) throw error;
      return { ok: false, tooLarge: true, message: ITEM_SETS_TOO_LARGE };
    }
    const saved = await request("GET", path);
    if (!contains(saved?.itemSets) || (replaceMayhem && staleMayhemItemSets(saved?.itemSets, usable))) {
      return { ok: false, message: "League did not confirm the new item set." };
    }
  }
  const count = usable.length;
  const payloadBytes = itemSetsPutByteLength(current, merged);
  return {
    ok: true,
    message: "League saved " + count + " · Shop → Item Sets → Mayhem Notes",
    uid: usable[0].uid,
    uids: usable.map((set) => set.uid),
    setCount: merged.length,
    payloadBytes,
  };
}

async function removeMayhemItemSets(request, options = {}) {
  const current = await readSummonerSets(request);
  writeBackupOnce(options.userDataDir, current.raw && Object.keys(current.raw).length ? current.raw : { itemSets: current.itemSets });
  const next = stripMayhemItemSets(current.itemSets);
  const removed = current.itemSets.length - next.length;
  if (!removed) return { ok: true, message: "No Mayhem Notes item sets to remove.", removed: 0 };
  await putItemSets(request, current, next);
  return { ok: true, message: `Removed ${removed} Mayhem Notes item set${removed === 1 ? "" : "s"}.`, removed };
}

module.exports = {
  MAYHEM_PAGE_PREFIX,
  MAYHEM_SET_PREFIX,
  ITEM_SETS_PUT_BYTE_BUDGET,
  isMayhemItemSet,
  itemSetsPutByteLength,
  pruneMayhemItemSetsForBudget,
  validateRuneWrite,
  findMayhemPage,
  applyRunes,
  applySpells,
  itemSetUid,
  itemSetTitle,
  buildItemSet,
  mergeItemSets,
  stripMayhemItemSets,
  addItemSet: (...args) => editSets(() => addItemSet(...args)),
  removeBlitzSets: (request, options) => editSets(() => require("./blitzSets").cleanBlitz(request, {
    ...options, readSets:readSummonerSets, putSets:putItemSets,
  })),
  removeMayhemItemSets: (...args) => editSets(() => removeMayhemItemSets(...args)),
};
