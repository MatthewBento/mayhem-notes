"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const {rosterChoices} = require("../src/main/roster");
const {itemSetFromChoice} = require("../src/main/shopSync");
const {nextSkillToLevel, skillPathFor} = require("../src/shared/skillLevel");
const {parseWays} = require("../src/shared/ways");
const {parseBuildPage} = require("../src/shared/buildPage");
const champions = require("../bundled/arammayhem/champions.json").rows;

const root = path.join(__dirname, "..");

test("every roster champion has multiple complete shop builds",()=>{
  for(const {championId} of champions) {
    const builds = rosterChoices(championId);
    assert.ok(builds.length>=2,championId);
    assert.equal(new Set(builds.map(b=>b.name)).size,builds.length,championId);
    for(const choice of builds) {
      const label = championId+" "+choice.name;
      const set = itemSetFromChoice(choice,1,"HA","mayhem");
      assert.ok(set.blocks[0].type.match(/start/i),label);
      assert.equal(set.blocks.find(b=>b.type==="Core final build").items.length,6,label);
      assert.equal(choice.skillOrder, "");
      assert.deepEqual(choice.skills, []);
    }
  }
});

test("Vel'Koz uses the published Q max order from arammayhem.com, not a hardcoded E max",()=>{
  const html = fs.readFileSync(path.join(root, "fixtures/arammayhem/velkoz-page.html"), "utf8");
  const parsed = parseBuildPage(html);
  assert.equal(parsed.skills.order, "Q > E > W");
  assert.equal(parsed.skills.path[0], "Q");
  const builds = rosterChoices("Velkoz", { championId: "Velkoz", skills: parsed.skills, ways: parsed.build ? [] : [], patch: "26.24" });
  assert.ok(builds.length >= 2);
  for (const choice of builds) {
    assert.equal(choice.skillOrder, "Q > E > W");
    assert.equal(choice.skills[0], "Q");
    const input = {...choice, championId:"Velkoz"};
    const path = skillPathFor(input);
    assert.equal(path[0], "Q");
    const abilities = {Q:0,W:0,E:0,R:0};
    for(let level=1;level<=18;level++) {
      const next = nextSkillToLevel({...input,abilities,level});
      assert.ok(next, "Velkoz "+level);
      abilities[next]++;
    }
    assert.equal(abilities.Q, 5);
    assert.ok(abilities.Q >= abilities.E);
  }
  assert.equal(nextSkillToLevel({
    championId:"Velkoz",
    level:4,
    abilities:{Q:1,W:1,E:1,R:0},
    skillOrder: builds[0].skillOrder,
    skills: builds[0].skills,
    skillPath: builds[0].skillPath,
  }), "Q");
});

test("online rows keep their rates and core ordering without inventing skill priorities",()=>{
  const row = ids=>ids.map(i=>'<a href="/items/'+i+'/"></a>').join("")+
    'Pick Rate <span>4.5%</span> Win Rate <span>52%</span>';
  const ap = ["shadowflame","blackfire_torch","liandrys_torment","void_staff","sorcerers_shoes","rabadons_deathcap"];
  const ad = ["the_collector","infinity_edge","bloodthirster","rapid_firecannon","berserkers_greaves","phantom_dancer"];
  const ways = parseWays('data-build-way="ap">'+row(ap)+'data-build-way="ad">'+row(ad)+
    'Starting Items<div>Core Builds</div>'+row([ap[1],ap[2],ap[0]]));
  assert.equal(ways.length,2);
  const unpublished = rosterChoices("MissFortune",{ways,patch:"test"});
  assert.equal(unpublished[0].items.final[0].id,2503);
  assert.equal(unpublished[0].winRate,"52%");
  assert.deepEqual(unpublished.map(b=>b.skillOrder),["", ""]);
  const published = rosterChoices("MissFortune",{ways,patch:"test",skills:{order:"Q > W > E", path:[]}});
  assert.deepEqual(published.map(b=>b.skills[0]),["Q","Q"]);
});
