"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {rosterChoices} = require("../src/main/roster");
const {itemSetFromChoice} = require("../src/main/shopSync");
const {nextSkillToLevel, skillPathFor} = require("../src/shared/skillLevel");
const {parseWays} = require("../src/shared/ways");
const champions = require("../bundled/arammayhem/champions.json").rows;

test("every roster champion has multiple complete shop builds and an executable 18-point plan",()=>{
  for(const {championId} of champions) {
    const builds = rosterChoices(championId);
    assert.ok(builds.length>=2,championId);
    assert.equal(new Set(builds.map(b=>b.name)).size,builds.length,championId);
    for(const choice of builds) {
      const label = championId+" "+choice.name;
      const set = itemSetFromChoice(choice,1,"HA","mayhem");
      assert.ok(set.blocks[0].type.match(/start/i),label);
      assert.equal(set.blocks.find(b=>b.type==="Core final build").items.length,6,label);
      const input = {...choice,championId};
      const path = skillPathFor(input);
      const abilities = {Q:0,W:0,E:0,R:["Elise","Nidalee","Karma","Jayce"].includes(championId)?1:0};
      for(let level=1;level<=18;level++) {
        const next = nextSkillToLevel({...input,abilities,level});
        assert.ok(next,label+" "+level);
        assert.equal(next,path[level-1],label+" "+level);
        abilities[next]++;
        assert.equal(nextSkillToLevel({...input,abilities,level}),null,label);
      }
    }
  }
});

test("online rows keep their rates, core ordering, and distinct skill priorities",()=>{
  const row = ids=>ids.map(i=>'<a href="/items/'+i+'/"></a>').join("")+
    'Pick Rate <span>4.5%</span> Win Rate <span>52%</span>';
  const ap = ["shadowflame","blackfire_torch","liandrys_torment","void_staff","sorcerers_shoes","rabadons_deathcap"];
  const ad = ["the_collector","infinity_edge","bloodthirster","rapid_firecannon","berserkers_greaves","phantom_dancer"];
  const ways = parseWays('data-build-way="ap">'+row(ap)+'data-build-way="ad">'+row(ad)+
    'Starting Items<div>Core Builds</div>'+row([ap[1],ap[2],ap[0]]));
  assert.equal(ways.length,2);
  const builds = rosterChoices("MissFortune",{ways,patch:"test"});
  assert.equal(builds[0].items.final[0].id,2503);
  assert.equal(builds[0].winRate,"52%");
  assert.deepEqual(builds.map(b=>b.skills[0]),["E","Q"]);
});
