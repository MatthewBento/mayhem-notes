const root = "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global";
const cache = new Map();

export function filterOwned(rows, championId, ids) {
  if (!rows || !ids) return rows;
  // League encodes the champion ID in all but the final three skin digits.
  const allowed = new Set(championId ? ids : ids.map(id => Math.floor(id / 1000)));
  return rows.filter(row => allowed.has(row.id));
}

export function asset(path) {
  const local = path?.toLowerCase();
  if (!local?.startsWith("/lol-game-data/assets/") || local.includes("..")) return "";
  return root + "/default/" + local.slice("/lol-game-data/assets/".length);
}

export function roster(rows) {
  // The 60000 series contains alternate mode copies of the same champions.
  return rows.filter(c => Number.isInteger(c.id) && c.id > 0 && c.id < 60000 && c.name)
    .map(c => ({ id: c.id, name: c.name, icon: asset(c.squarePortraitPath) }))
    .sort((a,b) => a.name.localeCompare(b.name, "en"));
}

export function previewOptions(skin, variant) {
  if (variant) return [{ src: variant.image, caption: variant.name || "Chroma" }];
  const portrait = { src: skin.portrait, caption: "Loading screen art" };
  const model = { src: skin.model, caption: "Original model" };
  return skin.chromas.length ? [model, portrait] : [portrait, model];
}

export function collection(data) {
  return data.skins.map(s => {
    const splash = asset(s.uncenteredSplashPath || s.splashPath);
    const dir = asset(s.splashPath || s.tilePath).split("/images/")[0];
    const chromas = (s.chromas || []).map(c => ({
      id: c.id, name: c.name, image: asset(c.chromaPath || c.tilePath),
      colors: (c.colors || []).filter(v => /^#[0-9a-f]{6}$/i.test(v)),
    }));
    return {
      id: s.id, name: s.isBase ? "Classic " + data.name : s.name,
      portrait: asset(s.loadScreenPath), tile: asset(s.tilePath || s.loadScreenPath), splash, centered: asset(s.splashPath),
      model: /\/skins\/[^/]+$/.test(dir) ? dir + "/chromapreview.chromaassetmigration.png" : "",
      chromas, legacy: s.isLegacy,
    };
  });
}

export async function catalog(id, signal) {
  if (cache.has(id)) return cache.get(id);
  const path = id ? "champions/" + id : "champion-summary";
  const response = await fetch(root + "/en_us/v1/" + path + ".json", {
    credentials: "omit", signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  });
  if (!response.ok) throw Error("Catalog unavailable");
  const json = await response.json();
  const rows = id ? collection(json) : roster(json);
  if (!rows.length) throw Error("Empty catalog");
  if (cache.size >= 12) cache.delete(cache.keys().next().value);
  cache.set(id, rows);
  return rows;
}
