"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { loadStats } = require("../src/main/dataSync");
const { interpretRoster } = require("../src/shared/roster");
const { interpretLiveData } = require("../src/shared/liveClient");
const { addItemSet, buildItemSet } = require("../src/main/lcuWriter");
const { gradeOffer } = require("../src/shared/augmentGrades");
const { nextSkillToLevel } = require("../src/shared/skillLevel");
const { statsAreBehindGame } = require("../src/shared/patch");

async function offline(setup, check) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),"mayhem-test-"));
  const cache = path.join(dir,"cache");
  fs.mkdirSync(cache);
  const original = global.fetch;
  try {
    setup(cache);
    global.fetch = async () => { throw Error("offline"); };
    const stats = await loadStats(dir);
    assert.ok(stats.offline && stats.catalog.list.length);
    if (check) check(stats);
  } finally {
    global.fetch = original;
    fs.rmSync(dir,{recursive:true,force:true});
  }
}
test("Offline first start loads bundled data", () => offline(()=>{}));
test("Interrupted first download recovers with bundled stats", () => offline(cache => {
  for (const name of ["augments","champions"]) fs.copyFileSync(path.join(__dirname,"../bundled/arammayhem", name+".json"),path.join(cache,name+".json"));
}));
test("Truncated JSON cache recovers with bundled stats", () => offline(cache => {
  fs.writeFileSync(path.join(cache,"augments.json"),'{"rows":');
}));
test("Malformed cached combos cannot crash startup", () => offline(cache => {
  for (const name of ["augments","champions"]) fs.copyFileSync(path.join(__dirname,"../bundled/arammayhem", name+".json"),path.join(cache,name+".json"));
  fs.writeFileSync(path.join(cache,"combos.json"),'{"rows":[null]}');
}));
test("Roster ignores a missing player in a partial response", () => {
  const roster = interpretRoster({allPlayers:[null,{championName:"Brand",team:"ORDER"}]});
  assert.equal(roster.blue.length,1);
});
test("Empty live payload stays in waiting mode", () => assert.equal(interpretLiveData({}).inGame,false));
test("Missing ability ranks suppress skill advice", () => assert.equal(nextSkillToLevel({level:3,abilities:{Q:1},skills:["Q","W","E"]}),null));
test("Season rollover invalidates old patch data", () => assert.equal(statsAreBehindGame("26.24","17.1.1"),true));
test("No grade for an unknown augment", () => assert.ok(!gradeOffer([{found:false}],"Brand",null)[0].grade));
test("Two known cards cannot win a three-way comparison", () => {
  const rows = gradeOffer([{found:true,name:"Infernal Conduit"},{found:false},{found:true,name:"Magic Missile",tier:"S"}],"Brand",{});
  assert.ok(rows.every(r=>!r.best));
});
const set = buildItemSet({champId:63,items:{final:[3031]},map:"HA"});
test("A malformed shop response never causes a PUT", async () => {
  let writes = 0;
  await assert.rejects(addItemSet(async (method,url) => {
    if(method==="PUT") writes++;
    return url.endsWith("current-summoner") ? {summonerId:1} : {};
  }, {itemSet:set}), /safely/);
  assert.equal(writes,0);
});
test("Missing shop entries do not throw during comparison", async () => {
  const response = await addItemSet(async (method,url) =>
    url.endsWith("current-summoner") ? {summonerId:1} : {itemSets:[null,set]}, {itemSet:set});
  assert.equal(response.ok,true);
});
test("Invalid item IDs cannot save an empty block", async () => {
  let writes=0;
  let saved=[];
  const result=await addItemSet(async (method,url,body)=>{
    if(method==="PUT"){writes++;saved=body.itemSets;}
    return url.endsWith("current-summoner") ? {summonerId:1} : {itemSets:saved};
  },{champId:63,items:{final:[0,-1,"unknown"]}});
  assert.equal(writes,0);
  assert.equal(result.ok,false);
});

test("An interrupted refresh preserves the last complete release including items", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),"mayhem-snapshot-"));
  const original = global.fetch;
  let releaseId = "first";
  let fail = false;
  const urls = Object.fromEntries(["champions","items","augments","combos"].map(key => [key,{json:key}]));
  global.fetch = async url => {
    if (url === "items" && fail) throw Error("interrupted");
    return { ok:true, json:async () => {
      if (url.endsWith("index.json")) return { releaseId, latest:{files:urls} };
      if (url.endsWith("versions.json")) return ["16.24.1"];
      const file = JSON.parse(fs.readFileSync(path.join(__dirname,"../bundled/arammayhem",url+".json"),"utf8"));
      file.meta.releaseId = releaseId;
      return file;
    }};
  };
  try {
    assert.equal((await loadStats(dir)).source,"download");
    const snapshot = path.join(dir,"mayhem-data","stats.json");
    const good = fs.readFileSync(snapshot,"utf8");
    fail = true;
    releaseId = "second";
    const recovered = await loadStats(dir);
    assert.equal(recovered.source,"cache");
    assert.equal(recovered.releaseId,"first");
    assert.equal(recovered.itemsFile.meta.releaseId,"first");
    assert.equal(fs.readFileSync(snapshot,"utf8"),good);
    fs.writeFileSync(snapshot,"{");
    assert.equal((await loadStats(dir)).source,"bundled");
    fail = false;
    assert.equal((await loadStats(dir)).releaseId,"second");
    assert.equal(JSON.parse(fs.readFileSync(snapshot,"utf8")).items.meta.releaseId,"second");
  } finally {
    global.fetch = original;
    fs.rmSync(dir,{recursive:true,force:true});
  }
});

test("A partial shop list cannot overwrite existing sets", async () => {
  let writes = 0;
  await assert.rejects(addItemSet(async (method,url) => {
    if (method==="PUT") writes++;
    return url.endsWith("current-summoner") ? {summonerId:1} : {itemSets:[null]};
  }, {itemSet:set}), /incomplete item sets/);
  assert.equal(writes,0);
});

test("Invalid blocks are removed while valid items survive", async () => {
  let saved=[];
  const result=await addItemSet(async (method,url,body)=>{
    if(method==="PUT") saved=body.itemSets;
    return url.endsWith("current-summoner") ? {summonerId:1} : {itemSets:saved};
  },{champId:63,items:{starter:[-4],final:[3031,0,3.5]}});
  assert.equal(result.ok,true);
  assert.deepEqual(saved[0].blocks,[{type:"Final Build",items:[{id:"3031",count:1}]}]);
});

test("A late patch in the previous season does not invalidate next season's stats", () => {
  assert.equal(statsAreBehindGame("27.1","16.24.1"),false);
  assert.equal(statsAreBehindGame("27.1","17.1.1"),false);
  assert.equal(statsAreBehindGame("26.24","27.1"),true);
});
