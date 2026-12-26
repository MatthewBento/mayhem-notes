"use strict";

const { asId, withFinalBuild, uniqueStarterItems, slugify } = require("../shared/itemBuild");
const { buildItemSet, itemSetTitle, addItemSet } = require("./lcuWriter");

function itemIdsFromBuild(build) {
  const items = (build && build.items) || {};
  const ids = (rows) => (rows || []).map((item) => asId(item)).filter((id) => id > 0);
  const decorated = withFinalBuild({
    starter: ids(items.starter),
    boots: ids(items.boots),
    core: ids(items.core),
    fourth: ids(items.fourth),
    fifth: ids(items.fifth),
    sixth: ids(items.sixth),
    situational: ids(items.situational),
  });
  return {
    starter: uniqueStarterItems(decorated.starter).map((item) => asId(item)).filter((id) => id > 0),
    final: ids(items.final).length ? ids(items.final).slice(0, 6) : ids(decorated.final),
    situational: ids(items.situational).length ? ids(items.situational) : ids(decorated.situational),
  };
}

const { shopBlocks } = require("./mayhemShop");

function itemSetFromChoice(choice, champId, map, mode) {
  const items = itemIdsFromBuild(choice);
  const set = buildItemSet({
    champId,
    buildSlug: choice.slug || slugify(choice.name || "Standard"),
    buildName: choice.name || "Standard",
    title: itemSetTitle(choice.shopName || choice.name || "Standard", choice.champion || choice.championName),
    map,
    items,
  });
  if (mode === "mayhem" && map === "HA") {
    set.blocks = shopBlocks(items, champId) || set.blocks;
  }
  return set;
}

function createShopSync(options = {}) {
  const log =
    typeof options.log === "function" ? options.log : () => {};
  let lastKey = "";
  let status = "";
  let waitingStatus = "";
  let retryAt = 0;
  let syncSeq = 0;
  let pendingSync = Promise.resolve();
  function enqueue(run) {
    const work = pendingSync.then(run);
    pendingSync = work.catch(() => {});
    return work;
  }
  return function sync(request, build, champId, map, userDataDir) {
    if (!build) {
      syncSeq += 1;
      return enqueue(() => {
        lastKey = "";
        status = "";
        waitingStatus = "";
        retryAt = 0;
        return "";
      });
    }
    const generation = ++syncSeq;
    const job = enqueue(async () => {
      if (generation !== syncSeq) return;
      // Missing input is temporary. Keep the cached result for the next valid poll.
      waitingStatus = "";
      if (!champId) {
        waitingStatus = "Waiting for League’s champion ID.";
        return;
      }
      const choices = build.builds?.length ? build.builds : [build];
      const sets = choices.map((choice) => itemSetFromChoice(choice, champId, map, build.mode));
      const selected = sets[choices.findIndex((choice) => choice.slug === build.selectedBuildSlug)] || sets[0];
      // Replacing all Mayhem sets with only the alternatives would erase the selected build.
      if (!selected.blocks.length) {
        waitingStatus = "Waiting for item data.";
        return;
      }
      const itemSets = sets.filter((set) => set.blocks.length);
      const key = JSON.stringify([selected.uid, itemSets]);
      if (key === lastKey && Date.now() < retryAt) return;
      if (generation !== syncSeq) return;
      // A superseded PUT can still reach League. Invalidate the previous
      // success before writing so switching back restores that build.
      lastKey = "";
      const championLabel = build.championName || build.championId || champId;
      try {
        const save = (itemSets) => addItemSet(request, { userDataDir, itemSets, replaceMayhem: true });
        let result = await save(itemSets);
        if (generation !== syncSeq) return;
        const selectedOnly = result.tooLarge && itemSets.length > 1;
        if (selectedOnly) {
          result = await save([selected]);
          if (generation !== syncSeq) return;
        }
        if (result.tooLarge) {
          // A different build or a sync reset can try again. Time alone won't free space.
          lastKey = key;
          retryAt = Infinity;
          status = result.message;
          log(`Shop sync paused for ${championLabel}: ${status}`);
          return;
        }
        if (!result.ok) throw new Error(result.message);
        lastKey = key;
        retryAt = Infinity;
        status = "Saved for " + championLabel + " · Shop → Item Sets → MN:";
        if (selectedOnly) status += " · Only the selected build fit in League.";
        log(
          `Shop sync wrote ${result.setCount ?? itemSets.length} item set(s) for ${championLabel} ` +
            `(${result.payloadBytes ?? "?"} bytes payload)`,
        );
      } catch (error) {
        if (generation !== syncSeq) return;
        lastKey = key;
        retryAt = Date.now() + 15000;
        const message = (error && error.message) || String(error);
        status = "Item sets unconfirmed · Retrying in 15s. " + message;
        log(
          `Shop sync failed for ${championLabel} (${itemSets.length} set(s)): ${message}`,
        );
      }
    });
    return job.then(() => pendingSync).then(() => waitingStatus || status);
  };
}

module.exports = { createShopSync, itemSetFromChoice };
