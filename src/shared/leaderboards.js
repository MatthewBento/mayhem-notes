"use strict";

const TIER_ORDER = ["S+", "S", "A", "B", "C", "D"];

function decodeHtml(text) {
  return String(text || "")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

function normKey(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function parsePercent(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value <= 1 && value > 0 ? Number((value * 100).toFixed(2)) : Number(value.toFixed(2));
  }
  const num = Number(String(value || "").replace(/[^0-9.-]/g, ""));
  if (!Number.isFinite(num)) return null;
  return Number(num.toFixed(2));
}

function normalizeTier(raw) {
  const s = String(raw || "").trim().toUpperCase();
  if (!s) return "";
  if (TIER_ORDER.includes(s)) return s;
  const num = Number(s);
  if (num === 0) return "S+";
  if (num === 1) return "S";
  if (num === 2) return "A";
  if (num === 3) return "B";
  if (num === 4) return "C";
  if (num === 5) return "D";
  return "";
}

function tierRank(tier) {
  const idx = TIER_ORDER.indexOf(normalizeTier(tier));
  return idx === -1 ? TIER_ORDER.length : idx;
}

function capitalize(str) {
  const s = String(str || "").trim();
  if (!s) return "";
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

function formatBuildType(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return "Core";
  if (s === "ad") return "AD";
  if (s === "ap") return "AP";
  if (s === "as") return "Attack Speed";
  if (s === "onhit" || s === "on-hit") return "On-Hit";
  if (s === "crit") return "Crit";
  if (s === "lethality") return "Lethality";
  if (s === "tank") return "Tank";
  if (s === "bruiser") return "Bruiser";
  if (s === "support") return "Support";
  return capitalize(s);
}

function extractPatchFromHtml(html) {
  const m = String(html || "").match(/Patch\s*(\d+\.\d+)/i);
  return m ? m[1] : "";
}

function parseMayhemTierListFull(html) {
  const text = String(html || "");
  const rows = [];
  const seen = new Set();
  const cardRe = /<a href="\/build\/([^"]+)\/" class="champion-card[\s\S]*?<\/a>/gi;
  let m;
  while ((m = cardRe.exec(text))) {
    const block = m[0];
    const rawSlug = m[1];
    const slug = normKey(rawSlug);
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);

    const winRateMatch = block.match(/data-win-rate="([0-9.]+)"/i);
    const rankMatch = block.match(/data-hero-rank="(\d+)"/i);
    const tagsMatch = block.match(/data-tags="([^"]*)"/i);
    const imgMatch = block.match(/<img[^>]+src="([^"]+)"/i);
    const nameMatch = block.match(/class="champion-card-name"[^>]*>([^<]+)</i) || block.match(/<img[^>]+alt="([^"]+)"/i);
    const tierMatch = block.match(/champion-tier-chip[^>]*>\s*([SABCD]\+?)\s*</i);
    const roleMatch = block.match(/champion-role[^>]*>\s*([^<]+?)\s*</i);

    const tags = tagsMatch
      ? tagsMatch[1].split(",").map((t) => capitalize(t.trim())).filter(Boolean)
      : [];
    const role = roleMatch ? decodeHtml(roleMatch[1]) : tags[0] || "";
    const winRate = winRateMatch ? parsePercent(winRateMatch[1]) : null;
    const tier = tierMatch ? normalizeTier(tierMatch[1]) : "";
    const rank = rankMatch ? Number(rankMatch[1]) : rows.length + 1;
    const portraitUrl = imgMatch ? imgMatch[1] : "";

    rows.push({
      slug,
      championId: rawSlug,
      name: decodeHtml(nameMatch ? nameMatch[1] : capitalize(rawSlug)),
      winRate,
      pickRate: null,
      pickRateChange: null,
      games: null,
      kda: null,
      tier,
      rank,
      role,
      tags,
      portraitUrl,
      source: "arammayhem.com",
    });
  }
  return {
    patch: extractPatchFromHtml(text),
    rows,
  };
}

function parseMayhemAugmentsPage(html) {
  const text = String(html || "");
  const rows = [];
  const seen = new Set();
  const rowRe = /<a href="\/augments\/([^"]+)\/" class="augment-rank-row[\s\S]*?<\/a>/gi;
  let m;
  while ((m = rowRe.exec(text))) {
    const block = m[0];
    const rawSlug = m[1];
    const slug = normKey(rawSlug);
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);

    const rarityMatch = block.match(/data-rarity="([^"]+)"/i);
    const availMatch = block.match(/data-availability="([^"]+)"/i);
    const liveRankMatch = block.match(/data-live-rank="(\d+)"/i);
    const allRankMatch = block.match(/data-all-rank="(\d+)"/i);
    const imgMatch = block.match(/<img[^>]+src="([^"]+)"[^>]*alt="([^"]+)"/i);
    const tierMatch = block.match(/text-tier-[a-z]+[^>]*>\s*([SABCD]\+?)\s*</i);
    const pickRateMatch = block.match(/(\d{1,2}\.\d{1,2})%/);

    // Top champions (icons at end of row)
    const topChampions = [];
    const champImgRe = /<img[^>]+src="(https?:\/\/[^"]*\/champions\/icons\/([^/"]+)\/[^"]+)"[^>]*alt="([^"]+)"/gi;
    let cm;
    while ((cm = champImgRe.exec(block))) {
      topChampions.push({
        slug: normKey(cm[2]),
        name: decodeHtml(cm[3]),
        iconUrl: cm[1],
      });
    }

    let iconUrl = imgMatch ? imgMatch[1] : "";
    if (iconUrl && iconUrl.startsWith("/")) {
      iconUrl = "https://arammayhem.com" + iconUrl;
    }

    rows.push({
      slug: rawSlug,
      key: slug,
      name: decodeHtml(imgMatch ? imgMatch[2] : rawSlug.replace(/-/g, " ")),
      rarity: (rarityMatch ? rarityMatch[1] : "gold").toLowerCase(),
      availability: (availMatch ? availMatch[1] : "live").toLowerCase(),
      rank: Number((liveRankMatch && liveRankMatch[1]) || (allRankMatch && allRankMatch[1]) || rows.length + 1),
      tier: tierMatch ? normalizeTier(tierMatch[1]) : "",
      winRate: null,
      pickRate: pickRateMatch ? parsePercent(pickRateMatch[1]) : null,
      pickRateChange: null,
      iconUrl,
      topChampions: topChampions.slice(0, 6),
      source: "arammayhem.com",
    });
  }
  return {
    patch: extractPatchFromHtml(text),
    rows,
  };
}

function extractOpggFlight(html) {
  const chunks = [];
  const re = /self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g;
  let m;
  while ((m = re.exec(String(html || "")))) {
    try {
      chunks.push(JSON.parse('"' + m[1] + '"'));
    } catch {
      /* skip malformed chunk */
    }
  }
  return chunks.join("");
}

function parseOpggMayhemFallback(html) {
  const flight = extractOpggFlight(html);
  const champions = [];
  const seen = new Set();
  const champRe = /\{"key":"([^"]+)","name":"([^"]+)","image_url":"([^"]+)","champion_id":(\d+),"id":\d+,"tier":(\d+),"rank":(\d+)\}/g;
  let m;
  while ((m = champRe.exec(flight))) {
    const slug = normKey(m[1]);
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    champions.push({
      slug,
      championId: m[1],
      numericId: Number(m[4]),
      name: decodeHtml(m[2]),
      portraitUrl: m[3],
      tier: normalizeTier(m[5]),
      rank: Number(m[6]),
      winRate: null,
      pickRate: null,
      games: null,
      kda: null,
      role: "",
      tags: [],
      source: "OP.GG",
    });
  }
  return {
    patch: extractPatchFromHtml(html),
    champions,
  };
}

function parseOpggAramApi(payload) {
  const list = Array.isArray(payload && payload.data) ? payload.data : [];
  const byNumericId = new Map();
  for (const entry of list) {
    const id = Number(entry && entry.id);
    if (!id) continue;
    const avg = entry.average_stats || {};
    byNumericId.set(id, {
      numericId: id,
      games: Number(avg.play) || 0,
      winRate: parsePercent(avg.win_rate),
      pickRate: parsePercent(avg.pick_rate),
      kda: Number.isFinite(Number(avg.kda)) ? Number(Number(avg.kda).toFixed(2)) : null,
      tier: normalizeTier(avg.tier),
      rank: Number(avg.rank) || 0,
      role: Array.isArray(entry.roles) && entry.roles[0] ? capitalize(entry.roles[0].name) : "",
    });
  }
  return {
    patch: (payload && payload.meta && payload.meta.version) || "",
    matchCount: (payload && payload.meta && payload.meta.match_count) || 0,
    byNumericId,
  };
}

function ddragonChampionIcon(championId, ddragonVersion = "16.24.1") {
  const cid = String(championId || "").trim();
  if (!cid) return "";
  return `https://ddragon.leagueoflegends.com/cdn/${ddragonVersion}/img/champion/${cid}.png`;
}

function mergeChampions({ tierRows = [], jsonChamps = [], opggFallback = [], opggAramByNumeric = new Map(), numericBySlug = new Map(), ddragonVersion = "16.24.1" }) {
  const jsonBySlug = new Map();
  for (const row of jsonChamps || []) {
    const k = normKey(row.slug || row.championId || (row.name && row.name.en));
    if (k) jsonBySlug.set(k, row);
  }
  const opggBySlug = new Map();
  for (const row of opggFallback || []) {
    if (row.slug) opggBySlug.set(row.slug, row);
  }

  const baseRows = tierRows.length ? tierRows : opggFallback;
  const merged = baseRows.map((row) => {
    const slug = normKey(row.slug || row.championId || row.name);
    const jr = jsonBySlug.get(slug);
    const fb = opggBySlug.get(slug);
    const numericId = row.numericId || (fb && fb.numericId) || numericBySlug.get(slug) || 0;
    const opgg = numericId ? opggAramByNumeric.get(numericId) : null;

    const winRate = row.winRate != null ? row.winRate : (opgg ? opgg.winRate : null);
    const pickRate = jr && Number.isFinite(Number(jr.pickRate))
      ? Number(Number(jr.pickRate).toFixed(2))
      : (opgg ? opgg.pickRate : row.pickRate);
    const pickRateChange = jr && Number.isFinite(Number(jr.pickRateChange))
      ? Number(Number(jr.pickRateChange).toFixed(2))
      : null;

    return {
      slug,
      championId: (jr && jr.championId) || row.championId || slug,
      numericId,
      name: (jr && jr.name && jr.name.en) || row.name || slug,
      tier: normalizeTier(row.tier || (fb && fb.tier) || (opgg && opgg.tier)),
      rank: Number(row.rank) || (fb && fb.rank) || 999,
      winRate,
      pickRate,
      pickRateChange,
      games: opgg ? opgg.games : null,
      kda: opgg ? opgg.kda : null,
      role: row.role || (opgg && opgg.role) || "",
      tags: Array.isArray(row.tags) ? row.tags : [],
      portraitUrl: (jr && jr.championId ? ddragonChampionIcon(jr.championId, ddragonVersion) : "") || row.portraitUrl || (fb && fb.portraitUrl) || "",
      source: row.source || "arammayhem.com",
    };
  });

  merged.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    const tr = tierRank(a.tier) - tierRank(b.tier);
    if (tr !== 0) return tr;
    return (b.winRate || 0) - (a.winRate || 0);
  });

  return merged.map((row, idx) => ({ ...row, rank: idx + 1 }));
}

function mergeAugments({ augPageRows = [], jsonAugs = [], champBySlug = new Map() }) {
  const jsonByKey = new Map();
  for (const row of jsonAugs || []) {
    const keys = [normKey(row.slug), normKey(row.augmentId), normKey(row.name && row.name.en)].filter(Boolean);
    for (const k of keys) jsonByKey.set(k, row);
  }

  const merged = [];
  for (const row of augPageRows || []) {
    if (row.availability === "retired") continue;
    const jr = jsonByKey.get(normKey(row.slug)) || jsonByKey.get(normKey(row.name));
    merged.push({
      slug: row.slug,
      augmentId: (jr && jr.augmentId) || row.slug,
      name: (jr && jr.name && jr.name.en) || row.name,
      rarity: (row.rarity || (jr && jr.rarity) || "gold").toLowerCase(),
      tier: normalizeTier(row.tier),
      rank: Number(row.rank) || 999,
      winRate: row.winRate,
      pickRate: jr && Number.isFinite(Number(jr.pickRate))
        ? Number(Number(jr.pickRate).toFixed(2))
        : row.pickRate,
      pickRateChange: jr && Number.isFinite(Number(jr.pickRateChange)) ? Number(Number(jr.pickRateChange).toFixed(2)) : null,
      iconUrl: row.iconUrl || "",
      topChampions: Array.isArray(row.topChampions)
        ? row.topChampions.map((c) => {
            const matched = champBySlug.get(normKey(c.slug || c.name));
            return matched && matched.portraitUrl ? { ...c, iconUrl: matched.portraitUrl } : c;
          })
        : [],
      source: row.source || "arammayhem.com",
    });
  }

  merged.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    const tr = tierRank(a.tier) - tierRank(b.tier);
    if (tr !== 0) return tr;
    return (b.winRate || 0) - (a.winRate || 0);
  });

  return merged.map((row, idx) => ({ ...row, rank: idx + 1 }));
}

function tierFromScore(rankIndex, total) {
  if (!total) return "B";
  const pct = rankIndex / total;
  if (pct < 0.08) return "S+";
  if (pct < 0.22) return "S";
  if (pct < 0.45) return "A";
  if (pct < 0.72) return "B";
  if (pct < 0.90) return "C";
  return "D";
}

function formatCategory(cat) {
  const s = String(cat || "").toLowerCase();
  if (s.includes("boot")) return "Boots";
  if (s.includes("prismatic")) return "Prismatic";
  if (s.includes("legendary")) return "Legendary";
  if (s.includes("starter")) return "Starter";
  if (s.includes("epic")) return "Epic";
  return capitalize(s) || "Item";
}

function aggregateBuildsAndItems({ champions = [], pagesBySlug = {}, itemsRows = [], augments = [], ddragonVersion = "16.24.1" }) {
  const itemByGameId = new Map();
  for (const row of itemsRows || []) {
    const gid = String(row.gameItemId || "");
    if (!gid) continue;
    itemByGameId.set(gid, {
      itemId: row.itemId,
      gameItemId: gid,
      name: (row.name && row.name.en) || row.itemId,
      category: formatCategory(row.category),
      cost: Number(row.cost) || 0,
      iconUrl: `https://ddragon.leagueoflegends.com/cdn/${ddragonVersion}/img/item/${gid}.png`,
    });
  }

  const augmentByKey = new Map();
  for (const aug of augments || []) {
    augmentByKey.set(normKey(aug.name), aug);
    augmentByKey.set(normKey(aug.slug), aug);
  }

  const builds = [];
  const itemStats = new Map();
  let totalBuildsAnalyzed = 0;

  for (const champ of champions) {
    const page = pagesBySlug[champ.slug];
    if (!page) continue;

    const ways = Array.isArray(page.ways) ? page.ways : [];
    const pageAugs = Array.isArray(page.augments)
      ? page.augments.slice(0, 8).map((a) => {
          const found = augmentByKey.get(normKey(a.name || a.augmentId || ""));
          return {
            name: (found && found.name) || a.name || "",
            rarity: (found && found.rarity) || String(a.rarity || "gold").toLowerCase(),
            tier: normalizeTier(a.tier || (found && found.tier)),
            winRate: parsePercent(a.winRate) ?? (found ? found.winRate : null),
            iconUrl: (found && found.iconUrl) || "",
          };
        }).filter((a) => a.name)
      : [];

    for (const way of ways) {
      const itemIds = Array.isArray(way.items) ? way.items.map(String).filter(Boolean) : [];
      if (!itemIds.length) continue;
      const winRate = parsePercent(way.winRate) ?? champ.winRate;
      const pickRate = parsePercent(way.pickRate);
      if (winRate == null) continue;
      totalBuildsAnalyzed++;

      const resolvedItems = itemIds.map((gid) => {
        const meta = itemByGameId.get(gid);
        return meta || {
          itemId: gid,
          gameItemId: gid,
          name: `Item #${gid}`,
          category: "Item",
          cost: 0,
          iconUrl: `https://ddragon.leagueoflegends.com/cdn/${ddragonVersion}/img/item/${gid}.png`,
        };
      });

      const buildType = formatBuildType(way.type || champ.role || "Core");
      builds.push({
        id: `${champ.slug}-${buildType.toLowerCase()}-${itemIds.slice(0, 3).join("-")}`,
        championSlug: champ.slug,
        championId: champ.championId,
        championName: champ.name,
        portraitUrl: champ.portraitUrl,
        role: champ.role || buildType,
        buildType,
        tier: champ.tier || "",
        winRate,
        pickRate,
        games: champ.games,
        items: resolvedItems,
        augments: pageAugs.slice(0, 6),
        source: "arammayhem.com",
      });

      for (const item of resolvedItems) {
        if (!itemByGameId.has(item.gameItemId)) continue;
        let agg = itemStats.get(item.gameItemId);
        if (!agg) {
          agg = {
            ...item,
            weightSum: 0,
            winWeighted: 0,
            appearances: 0,
            champMap: new Map(),
          };
          itemStats.set(item.gameItemId, agg);
        }
        const weight = Math.max(0.25, pickRate || 1);
        agg.weightSum += weight;
        agg.winWeighted += winRate * weight;
        agg.appearances += 1;
        if (!agg.champMap.has(champ.slug)) {
          agg.champMap.set(champ.slug, {
            slug: champ.slug,
            name: champ.name,
            portraitUrl: champ.portraitUrl,
          });
        }
      }
    }
  }

  builds.sort((a, b) => (b.winRate || 0) - (a.winRate || 0) || (b.pickRate || 0) - (a.pickRate || 0));
  const rankedBuilds = builds.map((b, idx) => ({
    ...b,
    rank: idx + 1,
    tier: tierFromScore(idx, builds.length),
  }));

  const rawItems = [...itemStats.values()].map((agg) => {
    const winRate = Number((agg.winWeighted / agg.weightSum).toFixed(2));
    const pickRate = totalBuildsAnalyzed
      ? Number(((agg.appearances / totalBuildsAnalyzed) * 100).toFixed(1))
      : null;
    const score = winRate + Math.min(4, Math.log2(agg.appearances + 1) * 1.1);
    return {
      itemId: agg.itemId,
      gameItemId: agg.gameItemId,
      name: agg.name,
      category: agg.category,
      cost: agg.cost,
      iconUrl: agg.iconUrl,
      winRate,
      pickRate,
      buildsCount: agg.appearances,
      topChampions: [...agg.champMap.values()].slice(0, 5),
      score,
      source: "arammayhem.com",
    };
  });

  rawItems.sort((a, b) => b.score - a.score || b.winRate - a.winRate);
  const rankedItems = rawItems.map(({ score: _score, ...item }, idx) => ({
    ...item,
    rank: idx + 1,
    tier: tierFromScore(idx, rawItems.length),
  }));

  return { builds: rankedBuilds, items: rankedItems };
}

function filterAndSortRows(rows, options = {}) {
  const query = normKey(options.query || "");
  const tier = normalizeTier(options.tier || "");
  const category = String(options.category || "").toLowerCase();
  const sortBy = options.sortBy || "rank";
  const sortDir = options.sortDir === "desc" ? -1 : 1;

  const filtered = (rows || []).filter((row) => {
    if (tier && normalizeTier(row.tier) !== tier) return false;
    if (category && category !== "all") {
      const candidates = [row.role, row.rarity, row.category, row.buildType, ...(row.tags || [])]
        .filter(Boolean)
        .map((v) => String(v).toLowerCase());
      if (!candidates.includes(category)) return false;
    }
    if (query) {
      const hay = [row.name, row.championName, row.buildType, row.role, row.rarity, row.category]
        .filter(Boolean)
        .map(normKey)
        .join(" ");
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  const num = (val, fallback) => (val == null || !Number.isFinite(Number(val)) ? fallback : Number(val));
  filtered.sort((a, b) => {
    let cmp = 0;
    if (sortBy === "name") {
      const an = String(a.name || a.championName || "");
      const bn = String(b.name || b.championName || "");
      cmp = an.localeCompare(bn);
    } else if (sortBy === "tier") {
      cmp = tierRank(a.tier) - tierRank(b.tier) || (a.rank || 0) - (b.rank || 0);
    } else if (sortBy === "winRate") {
      cmp = num(a.winRate, -1) - num(b.winRate, -1);
    } else if (sortBy === "pickRate") {
      cmp = num(a.pickRate, -1) - num(b.pickRate, -1);
    } else if (sortBy === "games") {
      cmp = num(a.games ?? a.buildsCount, -1) - num(b.games ?? b.buildsCount, -1);
    } else if (sortBy === "cost") {
      cmp = num(a.cost, -1) - num(b.cost, -1);
    } else {
      cmp = num(a.rank, 9999) - num(b.rank, 9999);
    }
    if (cmp !== 0) return cmp * sortDir;
    return num(a.rank, 9999) - num(b.rank, 9999);
  });

  return filtered;
}

function formatRelativeTime(iso, nowMs = Date.now()) {
  if (!iso) return "";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 45) return "just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

module.exports = {
  TIER_ORDER,
  normKey,
  parsePercent,
  normalizeTier,
  tierRank,
  parseMayhemTierListFull,
  parseMayhemAugmentsPage,
  parseOpggMayhemFallback,
  parseOpggAramApi,
  mergeChampions,
  mergeAugments,
  aggregateBuildsAndItems,
  filterAndSortRows,
  formatRelativeTime,
};
