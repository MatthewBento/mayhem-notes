"use strict";

function panelModel({phase, roster, live} = {}) {
  if (!roster || roster.waiting || live?.inGame && (live.gameTime > 0 || live.gameTime == null)) return null;
  const selecting = phase === "ChampSelect";
  if (!selecting && !["GameStart","InProgress","Reconnect"].includes(phase)) return null;
  const players = [...(roster.blue || []), ...(roster.red || [])];
  const side = players.find(p=>p.you)?.team || (roster.champSelect ? "blue" : "");
  if (!players.length) return null;
  const first = side || "blue";
  const row = p=>{
    const hidden = p.hidden || p.anonymous;
    const pending = !hidden && p.scout?.status==="pending";
    const form = hidden ? null : p.scout?.form;
    const signal = hidden || !side ? null : p.scout?.assessment;
    const rank = value => hidden || !value ? "—" : value;
    const streak = p.scout?.tags?.find(t=>["win-streak","loss-streak"].includes(t.id));
    return {
      champion:p.championName || "Picking",
      name:hidden ? "Hidden" : p.you ? "You" : p.riotId || p.gameName || "—",
      rank:rank(p.solo), flex:rank(p.flex),
      pending,
      record:form?.shortText || (pending ? "…" : "—"),
      scope:form?.scope || "", kda:form?.kda!=null ? form.kda.toFixed(2) : "—",
      label:signal?.label || (form ? "—" : hidden ? "Hidden" : pending ? "Checking…" : p.scout?.status==="empty" ? "No games" : "Unavailable"),
      tone:signal?.tone || "", streak:hidden ? "" : streak?.proof || "",
      lastGame:hidden ? "" : p.scout?.lastGame?.label || "",
      lastGameChamp:hidden ? "" : p.scout?.lastGame?.championName || "",
      lastGameRelation:hidden ? "" : p.scout?.lastGame?.relation || "",
    };
  };
  return {selecting, neutral:!side, allies:players.filter(p=>p.team===first).map(row),
    enemies:roster.champSelect && roster.enemiesKnown===false ? [] : players.filter(p=>p.team!==first).map(row)};
}
function withAvoidAlert(model, hits) {
  if (!model) return model;
  const list = Array.isArray(hits) ? hits : [];
  if (!list.length) return model;
  return {
    ...model,
    avoidAlert: list.map((hit) => ({
      name: String(hit.name || "Unknown player"),
      label: String(hit.label || "IN YOUR GAME"),
      relation: hit.relation === "ally" ? "ally" : "opponent",
      detail: [hit.note, hit.addedAt ? "Added " + new Date(hit.addedAt).toLocaleDateString("en-US") : ""].filter(Boolean).join(" · "),
    })),
  };
}
module.exports={panelModel, withAvoidAlert};
