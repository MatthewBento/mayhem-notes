"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {indexFunBuilds,indexItems,championMeta} = require("../src/shared/funBuilds");
const {attachPlans} = require("../src/main/funPlan");
const {rosterChoices} = require("../src/main/roster");
const {buildChoices} = require("../src/main/mayhemShop");
const {itemSetFromChoice} = require("../src/main/shopSync");
const {championIds,recipes} = require("../bundled/shop.json");
const champs = require("../bundled/arammayhem/champions.json");
const catalog = indexFunBuilds(require("../bundled/fun-builds.json"),{
  itemsByName:indexItems(require("../bundled/arammayhem/items.json")),
  champions:championMeta(champs),
});
attachPlans(catalog);

function check(choice,id) {
  const set = itemSetFromChoice(choice,id,"HA","mayhem");
  const rows = set.blocks;
  assert.match(rows[0].type,/start/i,set.title);
  assert.ok(rows[0].items.reduce((sum,i)=>sum+recipes[i.id][0]*i.count,0)<=1400);
  const final = rows.find(r=>r.type==="Core final build");
  assert.equal(new Set(final.items.map(i=>i.id)).size,6,set.title);
  for (const item of final.items) {
    if (item.id==="228002") {
      for (const id of ["3089","3157"]) assert.ok(rows.some(r=>r.type.startsWith("Quest") && r.items.at(-1).id===id));
      continue;
    }
    const path = rows.find(r=>r!==final && r.items.length>1 && r.items.at(-1).id===item.id);
    assert.ok(path,set.title+" missing recipe "+item.id);
    const components = path.items.slice(0,-1).flatMap(i=>Array(i.count).fill(Number(i.id)));
    assert.deepEqual(components.sort(),recipes[item.id][1].slice().sort(),set.title);
  }
  return set.uid;
}

test("every fun build exports six items, starters and all component counts with unique shop IDs",()=>{
  const seen = new Set();
  for (const build of Object.values(catalog.byId)) {
    assert.ok(build.plan,build.title);
    const uid = check(build.plan,championIds[build.championId] || 21);
    assert.ok(!seen.has(uid),uid);
    seen.add(uid);
  }
});

test("all roster and curated builds have full shop paths",()=>{
  for (const {championId} of champs.rows)
    for (const choice of rosterChoices(championId)) check(choice,championIds[championId]);
  for (const choice of buildChoices("Miss Fortune",[])) check(choice,21);
});

test("Q uses the adjacent W and E chevrons when the old badge covers Q",()=>{
  const {findSkillAnchor}=require("../src/shared/skillAnchor");
  const {hudSlot,stageLayout}=require("../src/shared/hud");
  const width=1545,height=863,top=690;
  const pixels=Buffer.alloc((height-top)*width*4);
  for (const x of [690,732]) for(let dx=-10;dx<=10;dx++) for(let dy=-1;dy<=1;dy++)
    pixels.set([35,145,175,255],((764+Math.abs(dx)+dy-top)*width+x+dx)*4);
  const anchor=findSkillAnchor(pixels,width,height,top);
  assert.ok(anchor);
  const slot=hudSlot("Q",{anchor}), stage=stageLayout(width,height);
  assert.ok(Math.abs(stage.x+(slot.x+slot.size/2)*stage.scale-648)<2);
  assert.ok(Math.abs(stage.y+(slot.y+slot.size/2)*stage.scale-806)<2);
});
