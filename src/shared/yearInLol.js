"use strict";

const { splitRiotId } = require("./profiles");
const { shortRegion } = require("./region");

const YEARIN_ORIGIN = "https://yearin.lol";

/** Latest recap season shown on yearin.lol (Nov–Nov patches). */
const YEARIN_CURRENT_YEAR = 2026;

/** Seasons with published recaps (newest first). */
const YEARIN_RECAP_YEARS = [2026, 2025, 2024, 2023, 2022, 2021];

const YEARIN_HOST_SUFFIXES = [
  "yearin.lol",
  "api.yearin.lol",
  "cdn.yearin.lol",
  "cupcake.yearin.lol",
];

function cleanPart(value) {
  return String(value || "").trim();
}

function yearInLolProfileSlug(gameName, tagLine) {
  const name = cleanPart(gameName);
  const tag = cleanPart(tagLine);
  if (!name || !tag) return "";
  return `${encodeURIComponent(name)}-${encodeURIComponent(tag)}`;
}

function normalizeYearInAccount(raw) {
  if (!raw || typeof raw !== "object") return null;
  const ids = splitRiotId(raw.riotId, raw.gameName, raw.tagLine);
  if (!ids.name || !ids.tag) return null;
  const region = shortRegion(raw.region) || cleanPart(raw.region).toLowerCase();
  return {
    gameName: ids.name,
    tagLine: ids.tag,
    region,
    riotId: `${ids.name}#${ids.tag}`,
  };
}

function accountFromRoster(roster) {
  if (!roster || roster.waiting) return null;
  const players = [...(roster.blue || []), ...(roster.red || [])];
  const you = players.find((player) => player && player.you);
  if (!you) return null;
  return normalizeYearInAccount({
    gameName: you.gameName,
    tagLine: you.tagLine,
    riotId: you.riotId,
    region: roster.region,
  });
}

function resolveYearInAccount({ settingsAccount, roster, fallback } = {}) {
  const saved = normalizeYearInAccount(settingsAccount);
  if (saved) return { ...saved, source: "settings" };
  const fromRoster = accountFromRoster(roster);
  if (fromRoster) return { ...fromRoster, source: "roster" };
  const hint = normalizeYearInAccount(fallback);
  if (hint) return { ...hint, source: fallback?.source || "lcu" };
  return null;
}

function parseRiotIdInput(text) {
  const raw = cleanPart(text);
  if (!raw) return null;
  const ids = splitRiotId(raw, "", "");
  if (!ids.name || !ids.tag) return null;
  return { gameName: ids.name, tagLine: ids.tag, riotId: `${ids.name}#${ids.tag}` };
}

function normalizeRecapYear(year) {
  const value = Number(year);
  if (!Number.isFinite(value)) return YEARIN_CURRENT_YEAR;
  return YEARIN_RECAP_YEARS.includes(value) ? value : YEARIN_CURRENT_YEAR;
}

/**
 * Build a YearIn.LoL profile recap URL.
 * Profiles: /profile/{region?}/{gameName}-{tag} (OP.GG-style slug, not #).
 * Prior seasons use the same path with a ?yil= query (matches CDN yil-{year} buckets).
 */
function yearInLolRecapUrl({ gameName, tagLine, region, year } = {}) {
  const slug = yearInLolProfileSlug(gameName, tagLine);
  if (!slug) return "";
  const short = shortRegion(region);
  const path = short ? `/profile/${short}/${slug}` : `/profile/${slug}`;
  const url = new URL(path, YEARIN_ORIGIN);
  const season = normalizeRecapYear(year);
  if (season !== YEARIN_CURRENT_YEAR) url.searchParams.set("yil", String(season));
  return url.toString();
}

function yearInLolHomeUrl() {
  return `${YEARIN_ORIGIN}/`;
}

function isYearInLolUrl(url) {
  try {
    const parsed = new URL(String(url || ""));
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return YEARIN_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
  } catch (_error) {
    return false;
  }
}

module.exports = {
  YEARIN_ORIGIN,
  YEARIN_CURRENT_YEAR,
  YEARIN_RECAP_YEARS,
  yearInLolProfileSlug,
  normalizeYearInAccount,
  accountFromRoster,
  resolveYearInAccount,
  parseRiotIdInput,
  normalizeRecapYear,
  yearInLolRecapUrl,
  yearInLolHomeUrl,
  isYearInLolUrl,
};