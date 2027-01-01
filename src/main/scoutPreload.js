"use strict";
const {ipcRenderer} = require("electron");
// The sandboxed scout page keeps scripts disabled in its content policy.
document.addEventListener?.("DOMContentLoaded", () => {
  function syncAppearance() {
    let value;
    try { value = localStorage.getItem("mayhem.appearance"); } catch { return; }
    const [theme, mode] = (value || "").split("/");
    document.documentElement.dataset.theme = theme === "rift" ? "rift" : "classic";
    document.documentElement.dataset.mode = ["dark", "light"].includes(mode) ? mode : "system";
  }
  syncAppearance();
  window.addEventListener("storage", syncAppearance);
});
ipcRenderer.on("scout",(_,model)=>{
  const node=(tag,text,cls="")=>{
    const el=document.createElement(tag);
    el.textContent=text;
    el.className=cls;
    return el;
  };
  document.querySelector("header span").textContent=model.selecting?"CHAMP SELECT":"LOADING";
  const avoidBox=document.getElementById("avoid-alert");
  if(avoidBox){
    const hits=Array.isArray(model.avoidAlert)?model.avoidAlert:[];
    avoidBox.replaceChildren();
    avoidBox.hidden=!hits.length;
    if(hits.length){
      avoidBox.append(node("div",hits.length===1?"Avoid list: 1 player in this game":`Avoid list: ${hits.length} players in this game`,"avoid-title"));
      for(const hit of hits){
        const line=node("div","","avoid-line");
        line.append(node("span",hit.name),node("span",hit.label,`avoid-side ${hit.relation==="ally"?"ally":"opponent"}`));
        if(hit.detail)line.append(node("span",hit.detail,"avoid-detail"));
        avoidBox.append(line);
      }
    }
  }
  document.querySelector(".head .ally").textContent=model.neutral?"BLUE TEAM":"YOUR TEAM";
  document.querySelector(".head .enemy").textContent=model.neutral?"RED TEAM":"ENEMIES";
  const pending=[...model.allies,...model.enemies].filter(p=>p.pending).length;
  document.querySelector("footer b").textContent=pending
    ? `Checking recent games · ${pending} remaining` : "— Rank unavailable · Up to 10 games";
  const rankCell=value=>{
    const [tier,lp]=value.split(/ (?=\d+ LP$)/);
    const cell=node("b",tier,"tier");
    if(lp)cell.append(node("small"," "+lp));
    return cell;
  };
  for (const key of ["allies","enemies"]) {
    const list=document.getElementById(key);
    if(list.previousElementSibling) list.previousElementSibling.hidden=!model[key].length;
    list.replaceChildren();
    for(const p of model[key]){
      const row=node("div","","row");
      const name=node("strong",p.champion);
      const record=node("b",p.record,p.scope?"detail":"");
      if(p.scope)record.append(node("small"," "+p.scope));
      const call=node("b",p.label,p.pending?"pending":(p.tone||"")+(p.streak?" detail":""));
      if(p.streak)call.append(node("small"," "+p.streak));
      const lastCell=node("span","—","last-game-cell");
      if(p.lastGameChamp&&p.lastGameRelation){
        lastCell.replaceChildren();
        lastCell.textContent="";
        lastCell.append(node("span",p.lastGameChamp,"last-game-champ"));
        const rel=p.lastGameRelation==="ally"?"ally":"enemy";
        lastCell.append(node("span",p.lastGameRelation,`last-game-rel ${rel}`));
      }
      row.append(name,node("span",p.name),lastCell,rankCell(p.rank),rankCell(p.flex),record,node("span",p.kda),call);
      list.append(row);
    }
    if(!model[key].length) list.append(node("div",key==="enemies"?"Enemies · Waiting for reveal":"Waiting for players…","waiting"));
  }
});
