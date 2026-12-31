"use strict";

const fs = require("fs");
const path = require("path");
const {
  parseOpggBuild,
  parseUggBuild,
  championSlug,
  opggBuildUrl,
  uggBuildUrl,
  patchUnderscore,
} = require("../shared/buildParser");
const { withFinalBuild, slugify } = require("../shared/itemBuild");

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const VERSIONS_URL = "https://ddragon.leagueoflegends.com/api/versions.json";
const PERKSTYLES_URL =
  "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/perkstyles.json";
const PERKS_URL = "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/perks.json";
const CHAMP_SUMMARY_URL =
  "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/champion-summary.json";

const memory = {
  version: "",
  perkstyles: null,
  perksById: null,
  itemsById: null,
  spellsById: null,
  champsByNumeric: null,
  champsById: null,
};

function cacheDir(userDataDir) {
  return path.join(userDataDir || "", "cache", "builds");
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (_error) {
    return null;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value));
}

async function fetchText(url, accept) {
  const response = await fetch(url, {
    headers: {
      Accept: accept || "*/*",
      "User-Agent": BROWSER_UA,
      "Accept-Language": "en-US,en;q=0.9",
    },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return response.text();
}

async function fetchJson(url) {
  return JSON.parse(await fetchText(url, "application/json"));
}

async function gameVersion(userDataDir) {
  if (memory.version) return memory.version;
  const cached = readJson(path.join(cacheDir(userDataDir), "version.json"));
  try {
    const versions = await fetchJson(VERSIONS_URL);
    memory.version = Array.isArray(versions) ? versions[0] || "" : "";
    if (memory.version) writeJson(path.join(cacheDir(userDataDir), "version.json"), { version: memory.version });
  } catch (_error) {
    memory.version = (cached && cached.version) || "16.24.1";
  }
  return memory.version;
}

async function loadPerkstyles(userDataDir) {
  if (memory.perkstyles) return memory.perkstyles;
  const file = path.join(cacheDir(userDataDir), "perkstyles.json");
  try {
    memory.perkstyles = await fetchJson(PERKSTYLES_URL);
    writeJson(file, memory.perkstyles);
  } catch (_error) {
    memory.perkstyles = readJson(file);
  }
  return memory.perkstyles;
}

async function loadLookups(userDataDir) {
  const version = await gameVersion(userDataDir);
  if (!memory.itemsById) {
    try {
      const items = await fetchJson(`https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/item.json`);
      memory.itemsById = {};
      for (const [id, row] of Object.entries(items.data || {})) {
        memory.itemsById[id] = { id: Number(id), name: row.name || id, icon: `https://ddragon.leagueoflegends.com/cdn/${version}/img/item/${id}.png` };
      }
    } catch (_error) {
      memory.itemsById = {};
    }
  }
  if (!memory.spellsById) {
    try {
      const spells = await fetchJson(`https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/summoner.json`);
      memory.spellsById = {};
      for (const row of Object.values(spells.data || {})) {
        memory.spellsById[Number(row.key)] = {
          id: Number(row.key),
          name: row.name || row.id,
          icon: `https://ddragon.leagueoflegends.com/cdn/${version}/img/spell/${row.id}.png`,
        };
      }
    } catch (_error) {
      memory.spellsById = {};
    }
  }
  if (!memory.perksById) {
    try {
      const perks = await fetchJson(PERKS_URL);
      memory.perksById = {};
      for (const perk of perks || []) {
        memory.perksById[perk.id] = {
          id: perk.id,
          name: perk.name || "",
          icon: perk.iconPath
            ? `https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/${String(perk.iconPath)
                .replace("/lol-game-data/assets/", "")
                .toLowerCase()}`
            : "",
        };
      }
    } catch (_error) {
      memory.perksById = {};
    }
  }
  if (!memory.champsByNumeric) {
    try {
      const summary = await fetchJson(CHAMP_SUMMARY_URL);
      memory.champsByNumeric = {};
      memory.champsById = {};
      for (const row of summary || []) {
        if (!row || Number(row.id) <= 0) continue;
        const entry = {
          numericId: Number(row.id),
          championId: row.alias || "",
          name: row.name || row.alias || "",
          slug: championSlug(row.alias),
        };
        memory.champsByNumeric[entry.numericId] = entry;
        memory.champsById[entry.championId] = entry;
      }
    } catch (_error) {
      memory.champsByNumeric = {};
      memory.champsById = {};
    }
  }
  await loadPerkstyles(userDataDir);
  return memory;
}

function decorateItems(ids, lookups) {
  return (ids || []).map((id) => {
    const known = (lookups.itemsById && lookups.itemsById[String(id)]) || {};
    return { id: Number(id), name: known.name || String(id), icon: known.icon || "" };
  });
}

function decorateSpells(ids, lookups) {
  return (ids || []).map((id) => {
    const known = (lookups.spellsById && lookups.spellsById[id]) || {};
    return { id: Number(id), name: known.name || String(id), icon: known.icon || "" };
  });
}

function decorateRunes(runes, lookups) {
  if (!runes) return null;
  return {
    ...runes,
    perks: (runes.selectedPerkIds || []).map((id, index) => {
      const fromPage = (runes.perks && runes.perks[index]) || {};
      const known = (lookups.perksById && lookups.perksById[id]) || {};
      return {
        id,
        name: fromPage.name || known.name || String(id),
        icon: fromPage.icon || known.icon || "",
      };
    }),
  };
}

function cacheKey(patch, slug, mode, role) {
  return `v031-${patch || "unknown"}-${slug}-${mode}-${role || "any"}`;
}

function decorateBuildItems(items, lookups) {
  return withFinalBuild(
    {
      starter: items.starter || [],
      boots: items.boots || [],
      core: items.core || [],
      fourth: items.fourth || [],
      fifth: items.fifth || [],
      sixth: items.sixth || [],
      situational: items.situational || [],
    },
    lookups.itemsById,
  );
}

function namedBuildsFrom(parsed, lookups) {
  const cores = (parsed.cores && parsed.cores.length ? parsed.cores : [{ items: parsed.items.core || [] }]).slice(0, 3);
  return cores.map((core, index) => {
    const items = decorateBuildItems(
      {
        ...parsed.items,
        core: core.items || parsed.items.core || [],
      },
      lookups,
    );
    const name = index === 0 ? "Standard" : `Core ${index + 1}`;
    return {
      id: slugify(name),
      slug: slugify(name),
      name,
      pickRate: core.pickRate || "",
      winRate: core.winRate || "",
      items,
      skillPath: parsed.skillPath || [],
      skillOrder: parsed.skillOrder || "",
      skills: parsed.skills || [],
    };
  });
}

async function fetchOpgg(slug, mode, role) {
  const url = opggBuildUrl(slug, mode, role);
  const html = await fetchText(url, "text/html");
  const parsed = parseOpggBuild(html);
  if (!parsed) throw new Error("Couldn't load a build from OP.GG");
  return { ...parsed, sourceUrl: url, sourceLabel: "OP.GG" };
}

async function fetchUgg(numericId, slug, mode, role, patch, perkstyles) {
  const queue = mode === "aram" ? "normal_aram" : "ranked_solo_5x5";
  const url = `https://stats2.u.gg/lol/1.5/overview/${patchUnderscore(patch)}/${queue}/${numericId}/1.5.0.json`;
  const payload = await fetchJson(url);
  const parsed = parseUggBuild(payload, { mode, role, perkstyles, region: "12", rank: "10" });
  if (!parsed) throw new Error("Couldn't load a build from U.GG");
  return { ...parsed, sourceUrl: uggBuildUrl(slug, mode), sourceLabel: "U.GG" };
}

async function loadExternalBuild(userDataDir, query) {
  const lookups = await loadLookups(userDataDir);
  const version = await gameVersion(userDataDir);
  const champ =
    (query.championId && lookups.champsById[query.championId]) ||
    (query.numericId && lookups.champsByNumeric[query.numericId]) ||
    null;
  const slug = championSlug((champ && champ.slug) || query.slug || query.championId);
  const numericId = Number((champ && champ.numericId) || query.numericId) || 0;
  const mode = query.mode === "aram" ? "aram" : "sr";
  const role = mode === "sr" ? query.role || "" : "";
  const key = cacheKey(patchUnderscore(version), slug, mode, role);
  const file = path.join(cacheDir(userDataDir), `${key}.json`);
  const cached = readJson(file);
  if (cached && cached.fetchedAt && Date.now() - Date.parse(cached.fetchedAt) < 6 * 60 * 60 * 1000) {
    return cached;
  }

  let parsed = null;
  let error = "";
  try {
    parsed = await fetchOpgg(slug, mode, role);
  } catch (opggError) {
    error = opggError.message || "Couldn't load a build from OP.GG";
    if (numericId) {
      try {
        parsed = await fetchUgg(numericId, slug, mode, role, version, lookups.perkstyles);
        error = "";
      } catch (_uggError) {
        parsed = null;
      }
    }
  }

  if (!parsed) {
    if (cached) return cached;
    return {
      ok: false,
      message: "Couldn't load a build from OP.GG",
      source: "",
      sourceUrl: opggBuildUrl(slug, mode, role),
      sourceLabel: "OP.GG",
    };
  }

  const result = {
    ok: true,
    championId: (champ && champ.championId) || query.championId || "",
    championName: (champ && champ.name) || query.championName || "",
    numericId,
    slug,
    mode,
    role,
    source: parsed.sourceLabel,
    sourceLabel: parsed.sourceLabel,
    sourceUrl: parsed.sourceUrl,
    runes: decorateRunes(parsed.runes, lookups),
    spells: decorateSpells(parsed.spells, lookups),
    items: decorateBuildItems(parsed.items, lookups),
    builds: namedBuildsFrom(parsed, lookups),
    skills: parsed.skills || [],
    skillPath: parsed.skillPath || [],
    skillOrders: parsed.skillOrders || [],
    skillOrder: parsed.skillOrder || "",
    fetchedAt: new Date().toISOString(),
    fallbackNote: error,
  };
  writeJson(file, result);
  return result;
}

function championFromNumeric(numericId) {
  return (memory.champsByNumeric && memory.champsByNumeric[Number(numericId)]) || null;
}

function cachedChampionLookup() {
  return memory.champsByNumeric || {};
}

function championFromId(championId) {
  return (memory.champsById && memory.champsById[championId]) || null;
}

module.exports = {
  loadExternalBuild,
  loadLookups,
  championFromNumeric,
  cachedChampionLookup,
  championFromId,
  BROWSER_UA,
};
