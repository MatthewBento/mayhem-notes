"use strict";

const {championIds} = require("../../bundled/shop.json");
const champions = require("../../bundled/arammayhem/champions.json").rows;

// Data Dragon primary Tanks plus common secondary-role frontliners.
const tanks = new Set(("Alistar Amumu Blitzcrank Braum Chogath DrMundo Galio KSante Leona " +
  "Malphite Maokai Nautilus Nunu Ornn Poppy Rammus Rell Sejuani Shen Singed Sion Skarner " +
  "TahmKench Zac Taric Thresh Volibear").split(" "));
const byId = new Map(champions.filter(c=>tanks.has(c.championId))
  .map(c=>[championIds[c.championId],c.name.en]));

function tankReminder(session,mode) {
  if (!session || !(mode?.isAram || mode?.isMayhem) || session.localPlayerCellId == null) return null;
  // Do not fall back to the first teammate or a hovered pick.
  const me = session.myTeam?.find(p=>p && p.cellId===session.localPlayerCellId);
  const champion = byId.get(Number(me?.championId));
  if (!champion) return null;
  const spells = [Number(me.spell1Id),Number(me.spell2Id)];
  if (!spells.every(id=>Number.isInteger(id) && id>0)) return null;
  const missing = [];
  if (!spells.includes(4)) missing.push("Flash");
  if (!spells.includes(32)) missing.push("Mark (Snowball)");
  if (!missing.length) return null;
  return {champion, missing, key:champion+"/"+missing.join("/")};
}

function trackSpells(show, hide) {
  let last = "";
  return (session, mode) => {
    const reminder = tankReminder(session, mode);
    const key = reminder?.key || "";
    if (key === last) return;
    last = key;
    if (reminder) show(reminder);
    else hide();
  };
}

module.exports = {tankReminder,trackSpells};
