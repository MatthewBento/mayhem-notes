"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {tankReminder,trackSpells}=require("../src/shared/tankSpells");
const {detectGameMode}=require("../src/shared/gameMode");
const mayhem=detectGameMode({gameflow:{gameData:{queue:{gameMode:"KIWI"}}}});
const aram=detectGameMode({champSelect:{queueId:450}});
const select=(id,a,b)=>({localPlayerCellId:0,myTeam:[
  {cellId:2,championId:89,spell1Id:7,spell2Id:21},
  {cellId:0,championId:id,spell1Id:a,spell2Id:b},
]});
test("tank spells accept both orders and identify missing spells",()=>{
  for(const mode of [mayhem,aram]){
    for(const id of [54,89,111,412,44,106]){
      assert.equal(tankReminder(select(id,4,32),mode),null);
      assert.equal(tankReminder(select(id,32,4),mode),null);
      assert.deepEqual(tankReminder(select(id,7,4),mode).missing,["Mark (Snowball)"]);
      assert.deepEqual(tankReminder(select(id,32,7),mode).missing,["Flash"]);
      assert.deepEqual(tankReminder(select(id,7,21),mode).missing,["Flash","Mark (Snowball)"]);
    }
  }
});
test("no alerts for another player, incomplete data, non-tanks, or Rift",()=>{
  for(const session of [null,select(21,4,7),select(54,0,4),select(0,7,21),
    {...select(54,7,21),localPlayerCellId:6}]) assert.equal(tankReminder(session,mayhem),null);
  assert.equal(tankReminder(select(54,7,21),{isSr:true}),null);
});
test("the reminder follows swaps and clears on fixes or lobby exit without repeating",()=>{
  const events=[];
  const check=trackSpells(r=>events.push(r.champion),()=>events.push("hide"));
  for(const s of [select(54,4,7),select(54,7,4),select(54,4,32),select(89,7,4),
    select(21,7,4),select(54,4,7),null,null]) check(s,mayhem);
  assert.deepEqual(events,["Malphite","hide","Leona","hide","Malphite","hide"]);
});
