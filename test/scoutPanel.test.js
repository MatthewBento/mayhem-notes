const test=require("node:test"),assert=require("node:assert/strict");
const {attachLobbyScout}=require('../src/shared/lobbyScout');
const {panelModel}=require('../src/shared/scoutPanel');
const players="Orianna Braum Jhin Riven Lux Brand Amumu Jinx Karma LeeSin".split(" ").map((championName,i)=>({championName,you:i===0,team:i<5?"blue":"red",puuid:"id"+i,riotId:"Player "+i,solo:["Gold II","Silver I","Emerald III","Unranked","Platinum I","Diamond II"][i%6]}));
const history={};
players.forEach((p,i)=>{if(i!==9) history[p.puuid]=Array.from(["WLWLWLWLWL","LLLWLWLLWL","WWWWWWLLWW","WLWLWLWLWL","WWWLLWLWLL","WWWWWLWWLW","WLWLWLWLWL","WLWLWLWLWL","LLLWLWLWLL"][i],c=>({win:c==="W",championName:"Ahri",kills:[6,1,9,6,6,12,4,11,1][i],deaths:5,assists:[7,3,14,7,7,14,7,11,5][i],queueId:2400}))});
const roster=attachLobbyScout({blue:players.slice(0,5),red:players.slice(5),gameModeRaw:"KIWI"},history);
const snap={roster,phase:"GameStart"};
test("all ten loading ranks survive delayed local identity and red-side resolution",()=>{
 const rows=players.map((p,i)=>({...p,you:false,solo:"Gold II 43 LP",flex:"Diamond III "+i+" LP"}));
 const roster={blue:rows.slice(0,5),red:rows.slice(5)};
 for(const phase of ["GameStart","InProgress","Reconnect"]){
   const panel=panelModel({phase,roster,live:{inGame:true,gameTime:0}});
   assert.equal(panel.neutral,true);
   assert.equal(panel.allies.length,5);
   assert.equal(panel.enemies.length,5);
   assert.equal(panel.enemies[4].flex,"Diamond III 9 LP");
   assert.equal(panel.allies[0].rank,"Gold II 43 LP");
 }
 rows[8].you=true;
 rows[0].hidden=true;
 const panel=panelModel({phase:"GameStart",roster});
 assert.equal(panel.allies[3].name,"You");
 assert.equal(panel.enemies[0].flex,"—");
 assert.equal(panel.enemies[0].rank,"—");
});
test("loading shows team-relative form, streaks and missing data",()=>{
 const {allies,enemies}=panelModel(snap);
 assert.equal(allies[1].label,"At risk");
 assert.equal(allies[2].label,"Carry potential");
 assert.match(allies[4].streak,/3W/);
 assert.equal(enemies[2].label,"Major threat");
 assert.equal(enemies[3].label,"Struggling");
 assert.equal(enemies[4].label,"Unavailable");
 assert.equal(enemies[2].scope,"Mayhem");
});
test("no hidden identity, enemy roster or gameplay panel",()=>{
 const select={phase:"ChampSelect",roster:{...roster,champSelect:true,enemiesKnown:false,blue:[{...players[1],anonymous:true}]}};
 const model=panelModel(select);
 assert.deepEqual(model.enemies,[]);
 assert.equal(model.allies[0].name,"Hidden");
 assert.equal(model.allies[0].rank,"—");
 assert.equal(panelModel({...snap,phase:"InProgress",live:{inGame:true,gameTime:1}}),null);
});
test("missing scores do not count as zero KDA",()=>{
 const games=history.id7.map(({win})=>({win}));
 const result=attachLobbyScout({blue:[players[0],{...players[7],team:"blue"}]}, {id7:games});
 assert.equal(panelModel({...snap,roster:result}).allies[1].kda,"—");
});
test("last game fields populate dedicated LAST column data",()=>{
 const {buildLastGameLookup}=require('../src/shared/lastGameLobby');
 const lookup=buildLastGameLookup({gameId:1,gameCreation:1,gameDuration:1600,participantIdentities:[{participantId:1,player:{puuid:players[0].puuid}},{participantId:2,player:{puuid:players[1].puuid}}],participants:[{participantId:1,teamId:100,championId:99,championName:"Lux",stats:{win:true}},{participantId:2,teamId:100,championId:222,championName:"Jinx",stats:{win:true}}]},{localPuuid:players[0].puuid});
 const roster=attachLobbyScout({blue:players.slice(0,2),red:[]},{},{lastGameLookup:lookup,localPuuid:players[0].puuid});
 const panel=panelModel({phase:"ChampSelect",roster:{...roster,champSelect:true}});
 assert.equal(panel.allies[1].lastGameChamp,"Jinx");
 assert.equal(panel.allies[1].lastGameRelation,"ally");
});
