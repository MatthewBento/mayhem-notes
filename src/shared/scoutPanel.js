"use strict";

function panelModel({phase, roster, live} = {}) {
  if (!roster || roster.waiting || live?.inGame && (live.gameTime > 0 || live.gameTime == null)) return null;
  const selecting = phase === "ChampSelect";
  if (!selecting && !["GameStart","InProgress","Reconnect"].includes(phase)) return null;
  const players = [...(roster.blue || []), ...(roster.red || [])];
  const side = players.find(p=>p.you)?.team || (roster.champSelect ? "blue" : "");
  if (!players.length || !side) return null;
  const row = p=>{
    const hidden = p.hidden || p.anonymous;
    const form = hidden ? null : p.scout?.form;
    const signal = hidden ? null : p.scout?.assessment;
    const flex = (!p.solo || ["—","Unranked"].includes(p.solo)) && p.flex && !["—","Unranked"].includes(p.flex);
    const rank = flex ? p.flex+" · F" : p.solo || "—";
    const streak = p.scout?.tags?.find(t=>["win-streak","loss-streak"].includes(t.id));
    return {
      champion:p.championName || "Picking",
      name:hidden ? "Hidden" : p.you ? "You" : p.riotId || p.gameName || "—",
      rank:hidden ? "—" : rank.replace(/ \d+ LP/,""),
      record:form?.shortText || (p.scout?.status==="pending" ? "…" : "—"),
      scope:form?.scope || "", kda:form?.kda!=null ? form.kda.toFixed(2) : "—",
      label:signal?.label || (form ? "—" : hidden ? "Hidden" : p.scout?.status==="pending" ? "Checking…" : "Unavailable"),
      tone:signal?.tone || "", streak:hidden ? "" : streak?.proof || "",
    };
  };
  return {selecting, allies:players.filter(p=>p.team===side).map(row),
    enemies:roster.champSelect && roster.enemiesKnown===false ? [] : players.filter(p=>p.team!==side).map(row)};
}
module.exports={panelModel};
