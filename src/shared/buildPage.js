"use strict";

function decode(text) {
  return String(text || "")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&nbsp;/g, " ");
}

function visibleText(html) {
  return decode(String(html || "").replace(/<[^>]+>/g, " "))
    .replace(/\s+'/g, "'")
    .replace(/\s+([.,;:])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function sliceBetween(html, startMark, endMark) {
  const start = html.indexOf(startMark);
  if (start < 0) return "";
  const end = endMark ? html.indexOf(endMark, start + startMark.length) : -1;
  return html.slice(start, end > start ? end : start + 80000);
}

function parseAugments(html) {
  const chunk = sliceBetween(html, "Best Augments", "Augment Combos");
  const pattern =
    /text-rarity-(silver|gold|prismatic)"[^>]*title="([^"]+)"[\s\S]*?text-tier-([a-z0-9+]+)"[^>]*>([^<]+)[\s\S]*?Appearance rate:[\s\S]*?font-data[^>]*>([0-9.]+%)/g;
  const augments = [];
  for (const match of chunk.matchAll(pattern)) {
    const shown = visibleText(match[4]);
    const letter = (shown.split("·")[0] || "").trim();
    const rankMatch = shown.match(/#(\d+)/);
    if (!letter) continue;
    augments.push({
      name: decode(match[2]),
      rarity: match[1],
      tier: letter,
      rank: rankMatch ? Number(rankMatch[1]) : null,
      appearance: match[5],
    });
  }
  return augments;
}

function parseBuild(html) {
  const chunk = sliceBetween(html, ">Ways to Build<", "Starting Items");
  const pickAt = chunk.indexOf("Pick Rate");
  if (pickAt < 0) return null;
  const items = [...chunk.slice(0, pickAt).matchAll(/title="([^"]+)"/g)].map((match) => decode(match[1]));
  if (!items.length) return null;
  const rates = chunk.slice(pickAt);
  const pick = rates.match(/font-data[^>]*>([0-9.]+%)/);
  const win = rates.match(/Win Rate[\s\S]*?font-data[^>]*>([0-9.]+%)/);
  return {
    items,
    pickRate: pick ? pick[1] : "",
    winRate: win ? win[1] : "",
  };
}

function parseSkillPath(chunk) {
  const sequence = String(chunk || "").match(/Skill Sequence:\s*([QWER](?:\s+[QWER]){2,})/i);
  if (!sequence) return [];
  return sequence[1]
    .trim()
    .split(/\s+/)
    .map((letter) => letter.toUpperCase())
    .filter((letter) => letter === "Q" || letter === "W" || letter === "E" || letter === "R");
}

function parseSkills(html) {
  const chunk = sliceBetween(html, "Skill Priority", "Core Builds");
  const order = chunk.match(/text-primary[^>]*>\s*([QWER](?:&gt;|>)[QWER](?:&gt;|>)[QWER])/);
  if (!order) return null;
  const pick = chunk.match(/Pick Rate[\s\S]*?font-data[^>]*>([0-9.]+%)/);
  const win = chunk.match(/Win Rate[\s\S]*?font-data[^>]*>([0-9.]+%)/);
  return {
    order: decode(order[1]).replace(/>/g, " > "),
    path: parseSkillPath(chunk),
    pickRate: pick ? pick[1] : "",
    winRate: win ? win[1] : "",
  };
}

function parseChampionStats(html) {
  const text = String(html || "");
  const win = text.match(/Win Rate<\/dt>\s*<dd[^>]*>\s*([0-9.]+%)/i) || text.match(/Win Rate[\s\S]{0,180}?([0-9.]+%)/i);
  const tier =
    text.match(/champion-tier-chip[^>]*>\s*([SABCD]\+?)/i) ||
    text.match(/Tier<\/dt>[\s\S]{0,240}?>([SABCD]\+?)</i) ||
    text.match(/\b([SABCD]\+?)\s*tier\b/i);
  if (!win && !tier) return null;
  return {
    winRate: win ? win[1] : "",
    tier: tier ? String(tier[1]).toUpperCase() : "",
  };
}

function parseCombos(html) {
  const chunk = sliceBetween(html, "data-combo-list", "Ways to Build");
  if (!chunk) return [];
  const combos = [];
  for (const card of chunk.split("<article").slice(1)) {
    if (!card.includes("combo-card")) continue;
    const augments = [...card.matchAll(/\/augments\/[^"]*" alt="([^"]+)"/g)].map((match) => decode(match[1]));
    const paragraph = card.match(/<p class="text-sm text-muted-foreground"[^>]*>([\s\S]*?)<\/p>/);
    const writeup = paragraph ? visibleText(paragraph[1]) : "";
    if (!augments.length || !writeup) continue;
    combos.push({ augments: [...new Set(augments)], writeup });
  }
  return combos;
}

function parseBuildPage(html) {
  return {
    augments: parseAugments(html),
    build: parseBuild(html),
    skills: parseSkills(html),
    combos: parseCombos(html),
    stats: parseChampionStats(html),
  };
}

module.exports = {
  parseBuildPage,
  parseSkills,
  parseChampionStats,
};
