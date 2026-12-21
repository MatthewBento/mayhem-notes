"use strict";

const { formatNumber } = require("./patch");

const TAG_KIND = {
  god: "positive",
  strong: "positive",
  trap: "caution",
  blackTech: "neutral",
  entertainment: "neutral",
  bug: "neutral",
};

function rarityLabel(rarity) {
  const value = String(rarity || "").toLowerCase();
  if (value === "silver") return "Silver";
  if (value === "gold") return "Gold";
  if (value === "prismatic") return "Prismatic";
  return rarity ? String(rarity) : "";
}

function shorten(text, max) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > 40 ? cut.slice(0, space) : cut).trim()}…`;
}

function pickRateLine(augment, comparedPatch) {
  const rate = formatNumber(augment.pickRate);
  if (rate == null) return null;
  if (augment.presence === "new") {
    return `New in this data release. Picked in ${rate}% of games overall.`;
  }
  const change = augment.pickRateChange;
  if (change == null || !comparedPatch) {
    return `Picked in ${rate}% of games overall.`;
  }
  const amount = formatNumber(Math.abs(change));
  if (Number(change) > 0) {
    return `Picked in ${rate}% of games overall, up ${amount} pts since ${comparedPatch}.`;
  }
  if (Number(change) < 0) {
    return `Picked in ${rate}% of games overall, down ${amount} pts since ${comparedPatch}.`;
  }
  return `Picked in ${rate}% of games overall, unchanged since ${comparedPatch}.`;
}

function comboLines(augmentId, championName, rows, takenIds, nameOf) {
  if (!rows.length) {
    return {
      tags: [],
      line: championName
        ? `No combo published for ${championName}.`
        : "No combo published for this champion.",
    };
  }
  const tags = [];
  for (const row of rows) {
    for (const tag of row.types || []) {
      if (!tags.includes(tag)) tags.push(tag);
    }
  }
  const withTaken = rows.find((row) =>
    (row.augmentIds || []).some((id) => id !== augmentId && takenIds.includes(id)),
  );
  const focus = withTaken || rows.find((row) => (row.types || []).length) || rows[0];
  const others = (focus.augmentIds || [])
    .filter((id) => id !== augmentId)
    .map((id) => nameOf(id))
    .filter(Boolean);
  const shown = others.slice(0, 3);
  const extra = others.length - shown.length;
  const partnerText = shown.join(", ") + (extra > 0 ? ` and ${extra} more` : "");
  const tagText = (focus.types || []).join(", ");
  let line;
  if (withTaken && partnerText) {
    line = tagText
      ? `Same published combo as ${partnerText} (${tagText}).`
      : `Same published combo as ${partnerText}.`;
  } else if (tagText && partnerText) {
    line = `Tagged ${tagText} on ${championName} with ${partnerText}.`;
  } else if (tagText) {
    line = `Tagged ${tagText} on ${championName}.`;
  } else if (partnerText) {
    line = `Listed on ${championName} with ${partnerText}, with no tag.`;
  } else {
    line = `Listed on ${championName}, with no tag.`;
  }
  return { tags, line };
}

function labelFor(tags, championName, listed) {
  if (!tags.length) {
    return {
      text: listed && championName ? `Listed · ${championName}` : "No champion tag",
      kind: "none",
    };
  }
  const kind = tags.some((tag) => TAG_KIND[tag] === "caution")
    ? "caution"
    : tags.some((tag) => TAG_KIND[tag] === "positive")
      ? "positive"
      : "neutral";
  const who = championName ? ` · ${championName}` : "";
  return {
    text: `${tags.join(", ")}${who}`,
    kind,
  };
}

/**
 * Build the note under one offered card from supplied records only.
 * tags come from arammayhem.com combo rows. Pick rates come from their
 * augment file. Effect text is the game description. Nothing here is scored.
 */
function buildNote({ augment, championName, comboRows, takenIds, nameOf, comparedPatch }) {
  if (!augment) {
    return {
      found: false,
      label: "Not in the stats file",
      labelKind: "none",
      badge: "",
      lines: ["This name is not in the current arammayhem.com data."],
      rarity: "",
      icon: "",
    };
  }
  const taken = Array.isArray(takenIds) ? takenIds : [];
  const combos = comboLines(
    augment.augmentId,
    championName,
    comboRows || [],
    taken,
    nameOf || (() => ""),
  );
  const label = labelFor(combos.tags, championName, (comboRows || []).length > 0);
  const lines = [];
  if (augment.effect) {
    lines.push(`Effect: ${shorten(augment.effect, 96)}`);
  }
  const rate = pickRateLine(augment, comparedPatch);
  if (rate) lines.push(rate);
  if (combos.line) lines.push(combos.line);
  return {
    found: true,
    augmentId: augment.augmentId,
    name: augment.name,
    rarity: rarityLabel(augment.rarity),
    icon: augment.icon || "",
    label: label.text,
    labelKind: label.kind,
    badge: augment.pickRateRank != null ? `pick rate #${augment.pickRateRank}` : "",
    lines: lines.slice(0, 3),
    tags: combos.tags,
  };
}

function buildOfferNotes({ names, catalogById, championId, championName, combos, taken, comparedPatch }) {
  const nameOf = (id) => catalogById[id]?.name || id;
  const takenIds = (taken || []).map((entry) => entry.augmentId).filter(Boolean);
  return names.map((entry) => {
    const augment = entry && entry.augmentId ? catalogById[entry.augmentId] : null;
    const comboRows = augment
      ? (combos || []).filter(
          (row) => row.championId === championId && (row.augmentIds || []).includes(augment.augmentId),
        )
      : [];
    const note = buildNote({
      augment,
      championName,
      comboRows,
      takenIds,
      nameOf,
      comparedPatch,
    });
    return {
      ...note,
      query: entry?.query || augment?.name || "",
      name: augment?.name || entry?.query || "",
    };
  });
}

module.exports = {
  rarityLabel,
  buildNote,
  buildOfferNotes,
  TAG_KIND,
};
