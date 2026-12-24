"use strict";

const { normalizeYearInAccount } = require("./yearInLol");

function savedYearInAccount(settings) {
  if (!settings || typeof settings !== "object") return null;
  return normalizeYearInAccount(settings.yearInLol);
}

function hasSavedYearInAccount(settings) {
  return Boolean(savedYearInAccount(settings));
}

/**
 * Whether the recap embed should be active (account confirmed, not editing).
 */
function recapsEmbedReady({ settings, sessionConfirmed, editing }) {
  if (editing) return false;
  return hasSavedYearInAccount(settings) || Boolean(sessionConfirmed);
}

/**
 * Whether to show the Riot ID setup form instead of the account summary row.
 */
function shouldShowRecapsSetup({ settings, sessionConfirmed, editing }) {
  if (editing) return true;
  return !recapsEmbedReady({ settings, sessionConfirmed, editing: false });
}

function draftFromSources({ account, settings, roster } = {}) {
  const saved = savedYearInAccount(settings);
  if (saved) {
    return { riotInput: saved.riotId, region: saved.region || "" };
  }
  if (account && account.riotId) {
    return { riotInput: account.riotId, region: account.region || "" };
  }
  if (account && account.gameName && account.tagLine) {
    return {
      riotInput: `${account.gameName}#${account.tagLine}`,
      region: account.region || "",
    };
  }
  if (roster && roster.region) {
    return { riotInput: "", region: roster.region };
  }
  return { riotInput: "", region: "" };
}

/** Sync incoming account/settings into draft fields only when safe. */
function shouldSyncRecapsDraft({ editing, draftDirty }) {
  if (editing) return false;
  if (draftDirty) return false;
  return true;
}

/** Stable key for deduplicating recap loads (settings-backed account + year). */
function recapsLoadSignature(settings, year) {
  const saved = savedYearInAccount(settings);
  if (!saved) return "";
  const region = saved.region || "";
  return `${saved.gameName}#${saved.tagLine}|${region}|${Number(year) || 0}`;
}

function shouldTriggerRecapsLoad({ signature, editing, embedReady }) {
  if (!embedReady || editing) return false;
  return Boolean(signature);
}

/** When the native WebContentsView should paint over the recap stage (not DOM overlays). */
function recapsNativeContentVisible({ embedReady, showSetup, embedPhase }) {
  if (!embedReady || showSetup) return false;
  return embedPhase === "ready";
}

function recapsCancelEditDraft({ account, settings } = {}) {
  return draftFromSources({ account, settings, roster: null });
}

// Only the latest request can reveal native content or offer Retry.
async function runRecapRequest(ref, signature, start, update) {
  const request = { signature };
  ref.current = request;
  update("loading", "");
  let result;
  try {
    result = await start();
  } catch {
    result = null;
  }
  if (ref.current !== request) return;
  if (result?.ok) update("ready", "");
  else update("error", result?.message || "Couldn't load recap.");
}

module.exports = {
  runRecapRequest,
  savedYearInAccount,
  hasSavedYearInAccount,
  recapsEmbedReady,
  shouldShowRecapsSetup,
  draftFromSources,
  shouldSyncRecapsDraft,
  recapsLoadSignature,
  shouldTriggerRecapsLoad,
  recapsCancelEditDraft,
  recapsNativeContentVisible,
};