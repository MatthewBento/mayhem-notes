"use strict";

const REGION_MAP = {
  na: "na",
  na1: "na",
  euw: "euw",
  euw1: "euw",
  eune: "eune",
  eun1: "eune",
  kr: "kr",
  oce: "oce",
  oc1: "oce",
  jp: "jp",
  jp1: "jp",
  br: "br",
  br1: "br",
  lan: "lan",
  la1: "lan",
  las: "las",
  la2: "las",
  tr: "tr",
  tr1: "tr",
  ru: "ru",
  ph: "ph",
  ph2: "ph",
  sg: "sg",
  sg2: "sg",
  th: "th",
  th2: "th",
  tw: "tw",
  tw2: "tw",
  vn: "vn",
  vn2: "vn",
};

function normalizeRegionCode(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function shortRegion(value) {
  const key = normalizeRegionCode(value);
  if (!key) return "";
  if (REGION_MAP[key]) return REGION_MAP[key];
  const stripped = key.replace(/\d+$/, "");
  if (REGION_MAP[stripped]) return REGION_MAP[stripped];
  return "";
}

function regionFromLocale(payload) {
  if (!payload || typeof payload !== "object") return "";
  return (
    shortRegion(payload.webRegion) ||
    shortRegion(payload.region) ||
    shortRegion(payload.platformId) ||
    shortRegion(payload.locale && String(payload.locale).split("_")[1]) ||
    ""
  );
}

function regionBadge(value) {
  const short = shortRegion(value) || normalizeRegionCode(value);
  return short ? short.toUpperCase() : "";
}

module.exports = {
  REGION_MAP,
  shortRegion,
  regionFromLocale,
  regionBadge,
};
