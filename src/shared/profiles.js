"use strict";

const HIDDEN_NAMES = new Set([
  "",
  "unknown",
  "anonymous",
  "hidden",
  "streamer",
  "player",
]);

const ANONYMOUS_CHAMP_SELECT_NAMES = new Set([
  "gromp",
  "murk wolf",
  "murkwolf",
  "raptor",
  "krug",
  "scuttle crab",
  "scuttlecrab",
  "ally 1",
  "ally 2",
  "ally 3",
  "ally 4",
  "ally 5",
]);

function clean(value) {
  return String(value || "").trim();
}

function splitRiotId(riotId, gameName, tagLine) {
  const name = clean(gameName);
  const tag = clean(tagLine);
  if (name && tag) return { name, tag };
  const raw = clean(riotId);
  const hash = raw.lastIndexOf("#");
  if (hash > 0 && hash < raw.length - 1) {
    return { name: raw.slice(0, hash), tag: raw.slice(hash + 1) };
  }
  return { name: name || raw, tag };
}

function looksHiddenName(value) {
  const text = clean(value).toLowerCase();
  if (!text) return true;
  if (HIDDEN_NAMES.has(text)) return true;
  if (text.includes("streamer mode")) return true;
  return false;
}

function isAnonymousChampSelectName(value) {
  const text = clean(value).toLowerCase().replace(/#.*$/, "").trim();
  if (!text) return false;
  return ANONYMOUS_CHAMP_SELECT_NAMES.has(text);
}

function isAnonymousChampSelectPlayer(player) {
  if (!player || typeof player !== "object") return false;
  const ids = splitRiotId(player.riotId, player.riotIdGameName || player.gameName, player.riotIdTagLine || player.tagLine);
  return (
    isAnonymousChampSelectName(ids.name) ||
    isAnonymousChampSelectName(player.summonerName) ||
    isAnonymousChampSelectName(player.riotId)
  );
}

function isHiddenPlayer(player) {
  if (!player || typeof player !== "object") return true;
  if (player.hidden === true) return true;
  const puuid = clean(player.puuid);
  const ids = splitRiotId(player.riotId, player.riotIdGameName || player.gameName, player.riotIdTagLine || player.tagLine);
  const summoner = clean(player.summonerName);
  const hasRiotId = Boolean(ids.name && ids.tag && !looksHiddenName(ids.name));
  const hasSummoner = Boolean(summoner && !looksHiddenName(summoner) && !summoner.includes("#"));
  if (!hasRiotId && !hasSummoner) return true;
  if (player.requirePuuid && !puuid) return true;
  return false;
}

function displayRiotId(player) {
  if (isHiddenPlayer(player)) return "";
  const ids = splitRiotId(player.riotId, player.riotIdGameName || player.gameName, player.riotIdTagLine || player.tagLine);
  if (ids.name && ids.tag) return `${ids.name}#${ids.tag}`;
  return ids.name || clean(player.summonerName);
}

function profileUrls(region, name, tag) {
  const short = clean(region).toLowerCase();
  const gameName = clean(name);
  const tagLine = clean(tag);
  if (!short || !gameName || !tagLine) {
    return { opgg: "", ugg: "", log: "" };
  }
  const slug = `${encodeURIComponent(gameName)}-${encodeURIComponent(tagLine)}`;
  return {
    opgg: `https://op.gg/lol/summoners/${short}/${slug}`,
    ugg: `https://u.gg/lol/profile/${short}/${slug}/overview`,
    log: `https://www.leagueofgraphs.com/summoner/${short}/${slug}`,
  };
}

function allowedExternalUrl(url) {
  try {
    const parsed = new URL(String(url || ""));
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === "op.gg" ||
      host === "www.op.gg" ||
      host === "u.gg" ||
      host === "www.u.gg" ||
      host === "www.leagueofgraphs.com" ||
      host === "leagueofgraphs.com" ||
      host === "arammayhem.com" ||
      host === "www.arammayhem.com" ||
      host === "blitz.gg" ||
      host === "www.blitz.gg" ||
      host === "wasfun.lol" ||
      host === "www.wasfun.lol" ||
      host === "yearin.lol" ||
      host === "www.yearin.lol" ||
      host.endsWith(".yearin.lol") ||
      host === "reddit.com" ||
      host === "www.reddit.com" ||
      host === "old.reddit.com"
    );
  } catch (_error) {
    return false;
  }
}

module.exports = {
  splitRiotId,
  looksHiddenName,
  isAnonymousChampSelectName,
  isAnonymousChampSelectPlayer,
  isHiddenPlayer,
  displayRiotId,
  profileUrls,
  allowedExternalUrl,
};
