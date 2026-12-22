"use strict";

function matchAdvice(roster, items = []) {
  if (!roster?.inGame || roster.waiting) return [];
  const { blue = [], red = [] } = roster;
  const onBlue = blue.some(p => p.you);
  if (onBlue === red.some(p => p.you)) return [];
  const enemies = onBlue ? red : blue;
  const owns = ids => items.some(item => ids.includes(Number(item.id)));
  const tips = [];
  function suggest(group, minimum, title, detail) {
    const names = new Set(group.split(" "));
    const hits = enemies.filter(p => names.has((p.championId || p.championName || "")
      .toLowerCase().replace(/[^a-z]/g, "")));
    if (hits.length >= minimum) {
      tips.push({ title, detail, enemies: hits.map(p => p.championName || p.championId) });
    }
  }
  if (!owns([3076, 3075, 3123, 3033, 3165, 3916, 6609])) {
    suggest("soraka yuumi sona nami vladimir aatrox briar warwick drmundo swain zac sylas illaoi",
      1, "Healing reduction", "If your team lacks it, try Oblivion Orb for magic damage or Executioner’s Calling for physical damage.");
  }
  if (!owns([3110])) {
    suggest("jinx ashe kogmaw masteryi vayne tryndamere twitch tristana caitlyn yasuo yone kalista draven xayah kaisa jax",
      2, "Basic attacks", "Frontlining with mana? Consider Frozen Heart to slow nearby attackers.");
  }
  if (!owns([3065, 4401, 2504])) {
    suggest("brand lux syndra velkoz xerath veigar ahri ziggs viktor annie anivia karthus cassiopeia lillia rumble kennen",
      2, "Magic damage", "If spell poke is forcing you out, consider Kaenic Rookern on a tank.");
  }
  return tips.slice(0, 2);
}

function markSelectedBuild(callout, build) {
  if (!callout || !build?.funBuildId || !callout.buildIds.includes(build.funBuildId)) return callout;
  const selected = build.builds?.find(row => row.funBuildId === build.funBuildId);
  const title = selected?.title || selected?.name || build.buildName;
  return { ...callout, badge: "Selected build", titles: title ? [title] : callout.titles,
    why: selected?.whyItWorks?.slice(0, 120) || "" };
}

if (typeof module !== "undefined") module.exports = { matchAdvice, markSelectedBuild };
