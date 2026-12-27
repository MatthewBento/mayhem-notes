"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {adjust,shopping,summary,team,counters}=require("../src/main/companion");
const {attachLobbyScout}=require("../src/shared/lobbyScout");
const {createMatchRecorder,readEndOfGameWin}=require("../src/main/matchRecorder");
const {publicSettings}=require("../src/shared/settings");
const {probe,watch,confirm}=require("../src/main/portableCheck");
const build={items:{final:[{id:3089}]}};
const live={championName:"Brand",items:[{id:1058}],gold:1200,inventoryKnown:true,dead:true};
const notes=[{name:"Infernal Conduit",grade:"S"},{name:"Lightning Strikes",grade:"C"},{name:"Other",grade:"B"}];
test("signature pairing, inventory and AP fit preserve source grades",()=>{
 const [a,b]=adjust(notes,{build,live,pairs:[{offered:true,name:"Infernal Conduit",withName:"Test"}]});
 assert.equal(a.grade,"S++");assert.equal(a.best,true);assert.equal(b.grade,"D");assert.equal(notes[0].grade,"S");
});
test("kit conflict never rises and reroll requires three distinct graded cards",()=>{
 const bad=[{name:"Back to Basics",grade:"Avoid"},notes[1],{name:"Third",grade:"D"}];
 assert.equal(adjust(bad)[0].grade,"F");assert.ok(adjust(bad).every(n=>n.reroll));
 for(const set of [bad.slice(0,2),[bad[0],bad[0],bad[2]],[bad[0],{},bad[2]]])assert.ok(!adjust(set).some(n=>n.reroll));
});
test("quest inventory is checked without inventing stack counts",()=>{
 const {questProgress}=require("../src/main/companion");
 const cards=[{name:"Quest: Steel Your Heart"},{name:"Ultra Hydra"},{name:"Icathia's Fall"}];
 const results=questProgress(cards,{inventoryKnown:true,items:[{name:"Heartsteel"},{name:"Ultra Hydra"},{name:"Sunfire Aegis"}]},{});
 assert.match(results[0],/✓ Heartsteel/);assert.match(results[1],/Reward owned/);assert.match(results[2],/○ Hollow Radiance/);
});
test("owned component counts once and alternatives respect gold",()=>{
 const names={1058:"Rod",3089:"Cap"};
 assert.deepEqual(shopping(build,live,names),["Rod · 1200g"]);
 assert.deepEqual(shopping(build,{...live,items:[{id:1058,count:2}]},names),["Cap · 1100g"]);
 for(const change of [{dead:false},{gold:null},{gold:1100},{inventoryKnown:false},{items:[{id:3089}]}])
   assert.deepEqual(shopping(build,{...live,...change},names),[]);
});
test("champion history excludes unknown results and low samples",()=>{
 const history=Array.from({length:6},()=>({championName:"Brand",win:true,augments:[notes[2]],funBuildName:"Mage"}));
 assert.equal(adjust(notes,{history,live})[2].grade,"A");
 history[0].win=null;assert.equal(adjust(notes,{history,live})[2].grade,"B");
 assert.equal(summary(history)[0].games,5);
});
test("shared history requires same team and respects hidden players",()=>{
 const blue=["a","b","c","d"].map(puuid=>({puuid,team:"blue",you:puuid==="a",hidden:puuid==="d",championName:"Lux"}));
 const games=Array.from({length:6},(_,i)=>({gameId:i+1,teamId:100,championName:"Lux",win:true}));
 const histories={a:games,b:games,c:games.map(g=>({...g,teamId:200})),d:games};
 const roster={blue};
 attachLobbyScout(roster,histories);
 assert.equal(blue[1].scout.shared.length,1);
 assert.match(blue[1].scout.shared[0],/Met 6/);
 assert.equal(roster.scout.duos.length,1);
 histories.c=[games[0],games[0],games[1],{...games[2],remake:true}];
 attachLobbyScout(roster,histories);
 assert.equal(roster.scout.duos.length,1);
 histories.c.push(games[3]);
 attachLobbyScout(roster,histories);
 assert.deepEqual(roster.scout.duos.map(pair=>pair.games),[6,3,3]);
 assert.equal(blue[1].scout.shared.length,1);
});
test("bench and purchase signals follow the local team",()=>{
 const blue=["Lux","Brand","Ahri","Orianna","Ziggs"].map((championName,i)=>({championName,you:!i,team:"blue"}));
 const red=["Zed","Jinx"].map(championName=>({championName,team:"red",purchases:[3065]}));
 assert.match(team({blue},[{championName:"Braum"}],[]).join(" "),/Braum/);
 assert.match(counters({blue,red,inGame:true},live,build).join(" "),/Void Staff/);
});
test("match review and postgame damage persist",async()=>{
 const r=createMatchRecorder();
 r.remember({live:{...live,inGame:true,review:[{name:"Other",grade:"B"}]},build,gameId:"1"});
 const [m]=await r.finish({readEndOfGame:()=>readEndOfGameWin(async()=>({localPlayer:{stats:{win:true,TOTAL_DAMAGE_DEALT_TO_CHAMPIONS:34000}}}),true)});
 assert.equal(m.damage,34000);assert.equal(m.review[0].grade,"B");assert.equal(m.win,true);
});
test("overlay preferences clamp and round trip",()=>{
 const a=publicSettings({appearance:{size:90,opacity:-5,accent:"url(foo)",compact:true},nudge:{x:23,y:-8}});
 assert.deepEqual(a.appearance,{size:18,opacity:45,accent:"#ffda75",compact:true});assert.equal(a.nudge.x,23);
});
test("watchdog recovers only when a ready signal is absent",async()=>{
 const dir=require("os").tmpdir(),token=require("crypto").randomBytes(16).toString("hex");
 let count=0;
 confirm(dir,token);
 assert.equal(await watch(dir,token,()=>count++,0),true);
 assert.equal(await watch(dir,token,()=>count++,0),false);
 assert.equal(count,1);
 await assert.rejects(watch(dir,"../bad",()=>count++,0));
});
test("portable startup check rejects missing screenshots and failed processes",async()=>{
 const root=require("os").tmpdir();
 await assert.rejects(probe("test",root,async()=>{}),/preview/);
 await assert.rejects(probe("test",root,async()=>{throw Error("crash")}),/crash/);
});