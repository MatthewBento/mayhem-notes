"use strict";

const ids = new Map(require("../../bundled/arammayhem/items.json").rows.map(i=>[i.itemId, Number(i.gameItemId)]));

function rows(html, size) {
  const result = [];
  const pattern = /Pick Rate\s*<span[^>]*>([\d.]+%)<\/span>[^]*?Win Rate\s*<span[^>]*>([\d.]+%)<\/span>/g;
  let start = 0;
  for (const match of html.matchAll(pattern)) {
    const items = Array.from(html.slice(start,match.index).matchAll(/href="\/items\/([^/"]+)\//g), m=>ids.get(m[1]));
    start = match.index + match[0].length;
    if (items.length === size && items.every(Boolean) && new Set(items).size === size)
      result.push({items,pickRate:match[1],winRate:match[2]});
  }
  return result;
}

function parseWays(html) {
  const groups = html.split("Starting Items").findLast(part=>part.includes("data-build-way=")) || "";
  const cores = rows((html.split(">Core Builds<").pop() || "").slice(0,90000),3);
  const ways = [];
  for (const part of groups.split('data-build-way="').slice(1)) {
    const type = part.split('"')[0];
    if (!type.split("-").every(t=>["ap","ad","tank","support","hybrid"].includes(t))) continue;
    for (const row of rows(part,6)) {
      const core = cores.find(c=>c.items.every(id=>row.items.includes(id)));
      if (core) {
        const rest = row.items.filter(id=>!core.items.includes(id));
        row.items = [...core.items,...rest];
        row.core = true;
      }
      ways.push({...row,type});
    }
  }
  return ways;
}
module.exports = {parseWays};
