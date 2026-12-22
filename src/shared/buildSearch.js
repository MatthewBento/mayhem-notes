"use strict";

function searchBuilds(catalog, mode, input, selected) {
  const champions = mode === "champion";
  const base = champions ? catalog.champions : catalog.augments;
  const normalize = value => String(value || "").normalize("NFD")
    .replace(/\p{M}|['’.-]/gu, "").toLowerCase().trim().replace(/\s+/g, " ");
  const query = normalize(input);
  const terms = query.split(" ");
  const compact = query.replaceAll(" ", "");
  const matches = text => terms.every(term => text.includes(term));
  const scores = new Map();

  function rank(row) {
    const name = normalize(row.name);
    const key = name.replaceAll(" ", "");
    if (key === compact) return 0;
    if (key.startsWith(compact)) return 1;
    if (key.includes(compact) || matches(name)) return 2;
    const info = name + " " + normalize(row.description);
    if (matches(info)) return 3;
    const builds = (row.buildIds || []).map(id => catalog.byId[id]);
    if (champions) builds.push(...(catalog.trapsByChampion?.[row.name] || []));
    for (const build of builds) {
      if (!build) continue;
      if (!scores.has(build)) {
        scores.set(build, normalize([build.champion, build.title, build.playstyleTag,
          build.whyItWorks, ...(build.augments || []).map(a => a.name),
          ...(build.items || []).map(i => i.name || i)].join(" ")));
      }
      if (matches(info + " " + scores.get(build))) return 4;
    }
    return Infinity;
  }

  const rows = query
    ? (champions ? base.concat(catalog.trapOnlyChampions || []) : base)
      .map(row => ({ row, score: rank(row) }))
      .filter(hit => Number.isFinite(hit.score))
      .sort((a, b) => a.score - b.score).map(hit => hit.row)
    : base;
  return { rows, selected: rows.some(row => row.name === selected) ? selected : rows[0]?.name ?? null };
}

if (typeof module !== "undefined") module.exports = searchBuilds;
