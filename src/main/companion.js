"use strict";
const {recipes}=require("../../bundled/shop.json");
const {loadChampionTraits,champKey,damageProfile,enemyCounterTips,enemyPlayers}=require("../shared/enemyCounters");
const scale=["S++","S+","S","A","B","C","D","F"];
const id=i=>Number(i?.id||i?.itemID||i?.gameItemId||i);
const finals=build=>build?.items?.final?.length?build.items.final:
  ["core","boots","fourth","fifth","sixth"].flatMap(key=>build?.items?.[key]?.slice(0,key==="core"?3:1)||[]);
const tagged=(i,t)=>recipes[id(i)]?.[2]?.includes(t);
function style(build,items=[]){
  const score=arr=>arr.reduce((n,i)=>n+Number(!!tagged(i,"SpellDamage"))-Number(!!tagged(i,"Damage")),0);
  const value=score(items)*2+score(finals(build));
  return value>0?"AP":value<0?"AD":/\bAP\b/i.test(build?.buildName)?"AP":/\b(AD|crit|lethality)\b/i.test(build?.buildName)?"AD":"";
}
function adjust(notes,{build,live={},pairs=[],history=[]}={}){
  const kind=style(build,live.items);
  const result=notes.map(note=>{
    const base=note.grade==="Avoid"?"F":note.grade;
    if(!base||!scale.includes(base))return note;
    const pair=pairs.find(p=>p.offered&&champKey(p.name)===champKey(note.name));
    const reasons=[];
    if(note.gradeSource==="Signature pick")reasons.push("Signature pick");
    let index=scale.indexOf(base);
    if(base==="F")reasons.push("Kit conflict");
    else {
      const featured=note.funBuild?.badge==="Selected build"||
        (Array.isArray(build?.augments)&&build.augments.some(a=>a&&(a.augmentId===note.augmentId&&note.augmentId||champKey(a.name||a)===champKey(note.name))));
      if(featured){index--;reasons.push("Selected build")}
      if(pair){index--; reasons.push("Pairs with "+pair.withName)}
      if(kind==="AP"&&/^(infernal conduit|witchful thinking|phenomenal evil)$/i.test(note.name)){
        index--;reasons.push("AP build fit");
      }
      if(kind==="AD"&&/^(lightning strikes|deft|twice thrice)$/i.test(note.name)&&
        [...finals(build),...(live.items||[])].some(i=>tagged(i,"AttackSpeed"))){
        index--;reasons.push("Attack speed fit");
      }
      if(kind==="AP"&&/^lightning strikes$/i.test(note.name)&&![...finals(build),...(live.items||[])].some(i=>tagged(i,"AttackSpeed"))){
        index++;reasons.push("Little attack speed");
      }
      const sample=history.filter(m=>m.championName===live.championName&&m.win!=null&&m.augments?.some(a=>a.name===note.name));
      if(sample.length>=6){
        const n=sample.filter(m=>m.win).length;
        reasons.push("Yours "+n+"/"+sample.length);
        if(n/sample.length>=.75)index--;
        if(n/sample.length<=.25)index++;
      }
      index=Math.max(pair&&["S+","S"].includes(base)?0:1,Math.min(index,6));
    }
    return {...note,base,grade:scale[index],context:reasons.join(" · "),best:false};
  });
  const ranked=result.filter(n=>n.base);
  if(ranked.length>=3&&ranked.length===result.length&&new Set(ranked.map(n=>n.name)).size===result.length){
    const best=Math.min(...ranked.map(n=>scale.indexOf(n.grade)));
    const leaders=ranked.filter(n=>scale.indexOf(n.grade)===best);
    if(leaders.length===1&&best<=3)leaders[0].best=true;
    if(best>=5)for(const n of ranked)n.reroll=true;
  }
  return result;
}
function shopping(build,live,names={}){
  if(!live.dead||!live.inventoryKnown||!Number.isFinite(live.gold))return [];
  const bag=(live.items||[]).flatMap(i=>Array(Math.min(6,Number(i.count)||1)).fill(id(i)));
  function consume(i){
    const pos=bag.indexOf(i);
    if(pos<0)return false;
    bag.splice(pos,1);return true;
  }
  const targets=finals(build).filter(i=>!consume(id(i)));
  function visit(i){
    if(consume(i))return {paid:recipes[i]?.[0]||0,options:[]};
    const recipe=recipes[i];
    if(!recipe)return {paid:0,options:[]};
    const parts=recipe[1].map(visit);
    const paid=parts.reduce((n,p)=>n+p.paid,0);
    const cost=recipe[0]-paid;
    const options=cost>0&&cost<=live.gold&&names[i]?[names[i]+" · "+cost+"g"]:parts.flatMap(p=>p.options);
    return {paid,options};
  }
  return [...new Set(targets.flatMap(t=>visit(id(t)).options))].slice(0,3);
}
function summary(history){
  const groups=new Map();
  for(const m of history){
    if(m.win==null)continue;
    const keys=[m.funBuildName&&"Build · "+m.funBuildName,...(m.augments||[]).map(a=>"Augment · "+a.name)];
    if(m.review?.some(r=>r.alternative))keys.push("Chose another option");
    for(const key of new Set(keys.filter(Boolean))){
      const label=m.championName+" · "+key;
      const row=groups.get(label)||{label,wins:0,games:0};
      row.games++;row.wins+=Number(m.win);groups.set(label,row);
    }
  }
  return [...groups.values()].sort((a,b)=>(b.wins+1)/(b.games+2)-(a.wins+1)/(a.games+2));
}
function team(roster,bench,history){
  const all=[...(roster?.blue||[]),...(roster?.red||[])];
  const me=all.find(p=>p.you);
  if(!me)return [];
  const traits=loadChampionTraits().byKey;
  const trait=p=>traits[champKey(p.championName||p.championId)];
  const allies=all.filter(p=>p.team===me.team&&!p.you).map(trait).filter(Boolean);
  if(allies.length<3)return [];
  const gaps=rows=>[!rows.some(t=>t.tank)&&"frontline",!rows.some(t=>t.hardCc)&&"hard CC",
    rows.filter(t=>damageProfile(t).ap).length>=3&&"physical damage",
    rows.filter(t=>damageProfile(t).ad).length>=3&&"magic damage"].filter(Boolean);
  const missing=gaps([...allies,trait(me)].filter(Boolean));
  const options=bench.filter(p=>!p.current&&trait(p)).map(p=>{
    const fills=gaps(allies).filter(g=>!gaps([...allies,trait(p)]).includes(g));
    const sample=history.filter(m=>m.championName===p.championName&&m.win!=null);
    const wins=sample.filter(m=>m.win).length;
    return {text:[p.championName,...fills,sample.length?"You won "+wins+"/"+sample.length:p.tier].filter(Boolean).join(" · "),
      score:fills.length+(wins+1)/(sample.length+2)};
  }).sort((a,b)=>b.score-a.score);
  return [missing.length?"Possible gaps · "+missing.join(", "):"Frontline, control and mixed damage represented",
    ...options.slice(0,3).map(p=>"Bench · "+p.text)];
}
// The compact shop catalog omits defensive tags. Traverse recipes to the
// basic components so completed items still count after a purchase.
function defensive(i,tag,depth=0){
  if(depth>8)return false;
  const base={SpellBlock:[1033,1057,3111],Armor:[1029,1031,3047],Health:[1028,1011]};
  return base[tag].includes(id(i))||tagged(i,tag)||recipes[id(i)]?.[1].some(p=>defensive(p,tag,depth+1));
}
function counters(roster,live,build){
  const tips=enemyCounterTips(roster,{items:live.items}).map(t=>t.detail);
  const foes=enemyPlayers(roster);
  const kind=style(build,live.items);
  if(!kind)return tips;
  const ap=kind==="AP";
  for(const [tag,choice] of [["SpellBlock","Void Staff or Cryptbloom"],["Armor","Lord Dominik's Regards or Mortal Reminder"],["Health",ap?"Liandry's Torment or Riftmaker":"Blade of the Ruined King or Eclipse"]]){
    if(tag!=="Health"&&ap!==(tag==="SpellBlock"))continue;
    if(foes.filter(p=>p.purchases?.some(i=>defensive(i,tag))).length>=2)tips.unshift("Multiple enemies buying "+(tag==="SpellBlock"?"MR":tag)+" · "+choice);
  }
  return tips;
}
function questProgress(cards,live,catalog,destiny){
  const owned=(live.items||[]).map(t=>champKey(t.name));
  const has=name=>owned.includes(champKey(name));
  const result=[];
  for(const card of cards){
    const name=card.name, effect=catalog[card.augmentId]?.effect||"";
    if(/weapon of destiny/i.test(name)){
      result.push(destiny?.()?.detail||name);continue;
    }
    const rule=[
      [/wooglet/i,["Rabadon's Deathcap","Zhonya's Hourglass"],"Wooglet's Witchcap"],
      [/steel your heart|heartsteel/i,["Heartsteel"]],
      [/ultra hydra/i,["Ravenous Hydra","Profane Hydra","Titanic Hydra"],"Ultra Hydra"],
      [/icathia.s fall/i,["Sunfire Aegis","Hollow Radiance"],"Void Immolation"]
    ].find(([re])=>re.test(name));
    if(rule&&live.inventoryKnown){
      const [,items,reward]=rule;
      const progress=reward&&has(reward)?"Reward owned":items.map(i=>(has(i)?"✓ ":"○ ")+i).join(" / ");
      result.push(name+" · "+progress);
    }else if(rule||/quest/i.test(name)||/quest:/i.test(effect)){
      result.push(name+" · "+(effect.match(/QUEST:\s*([^.]*)/i)?.[1]||"Progress unavailable"));
    }
  }
  return result;
}
module.exports={adjust,shopping,team,summary,counters,questProgress};