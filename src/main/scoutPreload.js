"use strict";
const {ipcRenderer} = require("electron");
ipcRenderer.on("scout",(_,model)=>{
  const node=(tag,text,cls="")=>{
    const el=document.createElement(tag);
    el.textContent=text;
    el.className=cls;
    return el;
  };
  document.querySelector("header span").textContent=model.selecting?"CHAMP SELECT":"LOADING";
  document.querySelector(".ally").textContent=model.neutral?"BLUE TEAM":"YOUR TEAM";
  document.querySelector(".enemy").textContent=model.neutral?"RED TEAM":"ENEMIES";
  const rankCell=value=>{
    const [tier,lp]=value.split(/ (?=\d+ LP$)/);
    const cell=node("b",tier,"tier");
    if(lp)cell.append(node("small"," "+lp));
    return cell;
  };
  for (const key of ["allies","enemies"]) {
    const list=document.getElementById(key);
    list.replaceChildren();
    for(const p of model[key]){
      const row=node("div","","row");
      const name=node("strong",p.champion);
      const record=node("b",p.record);
      if(p.scope)record.append(node("small"," "+p.scope));
      const call=node("b",p.label,p.tone);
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
    if(!model[key].length) list.append(node("div","Waiting for League to reveal players…","waiting"));
  }
});
