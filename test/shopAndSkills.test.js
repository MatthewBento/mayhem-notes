"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { buildChoices } = require("../src/main/mayhemShop");
const { itemSetFromChoice } = require("../src/main/shopSync");
const { nextSkillToLevel, canRank } = require("../src/shared/skillLevel");
const { liveGuideModel } = require("../src/shared/liveGuide");
const { recipes } = require("../bundled/shop.json");

const published = { skills: ["Q", "W", "E"], skillOrder: "Q > W > E", skillPath: [] };
const builds = buildChoices("Miss Fortune", []).map((choice) => ({ ...choice, ...published }));
test("all four MF variants, all levels, including a forced mistake at every basic rank", () => {
  assert.deepEqual(builds.map(b => b.slug), ["mf-ap","mf-lethality","mf-crit","mf-ad"]);
  for (const choice of builds) {
    assert.equal(choice.skillOrder, "Q > W > E");
    const priority = "Q";
    for (let mistake = 0; mistake <= 18; mistake++) {
      const abilities = {Q:0,W:0,E:0,R:0};
      for (let level = 1; level <= 18; level++) {
        const next = nextSkillToLevel({...choice, level, abilities});
        assert.ok(canRank(next,abilities,level));
        if ([6,11,16].includes(level)) assert.equal(next,"R");
        if (!mistake && [1,4,5,7,9].includes(level)) assert.equal(next,priority);
        const wrong = ["E","W","Q"].find(k => k !== next && canRank(k,abilities,level));
        abilities[level === mistake && wrong ? wrong : next]++;
        assert.equal(nextSkillToLevel({...choice, level, abilities}),null);
      }
      assert.deepEqual(abilities,{Q:5,W:5,E:5,R:3});
    }
  }
});

test("live guide follows the selected build after switching and repairs missed ranks", () => {
  function next(slug, level, abilities) {
    const model = liveGuideModel({build:{mode:"mayhem",championId:"MissFortune",builds,selectedBuildSlug:slug},
      live:{inGame:true,level,abilities}});
    const skill = model.skills;
    assert.equal(skill.path[skill.nextColumn-1],skill.nextAbility);
    return skill.nextAbility;
  }
  const ranks = {Q:2,W:1,E:1,R:0};
  assert.equal(next("mf-ap",5,ranks),"Q");
  assert.equal(next("mf-crit",5,ranks),"Q");
  assert.equal(next("mf-ap",7,{...ranks,W:2,E:2}),"R");
  assert.equal(next("mf-ap",8,{...ranks,W:2,E:2,R:1}),"Q");
});

test("Orianna prioritizes R before skipped E even with a stale skill path", () => {
  const input = {championId:"Orianna",level:6,abilities:{Q:3,W:2,E:0,R:0},skillPath:["Q","W","E"]};
  assert.equal(nextSkillToLevel(input),"R");
  assert.equal(nextSkillToLevel({...input,level:7,abilities:{...input.abilities,R:1}}),"E");
});

test("Mayhem openers stay affordable, with correct recipes and alternative rows", () => {
  const standard = {name:"Standard",slug:"standard",items:{final:[4645,3020,3089,6653,3135,3157]}};
  const shop = (choice,id) => itemSetFromChoice(choice,id,"HA","mayhem").blocks;
  const rows = shop(standard,61);
  assert.deepEqual(rows[0].items,[{id:"3802",count:1},{id:"2003",count:4}]);
  assert.deepEqual(rows[1].items.map(i=>i.id),["1058","3145","4645"]);
  assert.equal(shop(standard,55)[0].items[0].id,"1058");
  assert.ok(rows.some(r=>r.type.includes("magic resist")));
  assert.ok(rows.some(r=>r.type.includes("tanks")));
  assert.equal(rows.find(r=>r.type==="Core final build").items.length,6);
  for (const choice of [...builds,standard]) {
    const [start] = shop(choice,21);
    assert.ok(start.items.reduce((n,i)=>n+recipes[i.id][0]*i.count,0) <= 1400);
  }
  assert.equal(itemSetFromChoice(standard,61,"HA","aram").blocks[0].type,"Final Build");
});
