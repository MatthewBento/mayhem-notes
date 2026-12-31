const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const {EventEmitter} = require("node:events");
const {panelModel} = require("../src/shared/scoutPanel");

function load(file, electron, globals) {
  const filename = require.resolve("../src/main/"+file);
  const context = {
    module:{}, __dirname:path.dirname(filename),
    require:id=>({
      electron, path, "../shared/scoutPanel":{panelModel},
      "./gameWindow":{scoutBounds:async()=>null},
    })[id],
    ...globals,
  };
  vm.runInNewContext(fs.readFileSync(filename,"utf8"), context, {filename});
  return context.module.exports;
}

const team = side=>Array.from({length:5},()=>({
  team:side, championName:"Vel'Koz", riotId:"Long player name#1234",
  solo:"Emerald II 31 LP", flex:"Unranked",
  scout:{form:{shortText:"6W–4L",scope:"Mayhem",kda:5.97},
    assessment:{label:"Carry potential",tone:"good"}, tags:[{id:"win-streak",proof:"3W streak"}]},
}));
const select = {phase:"ChampSelect",roster:{blue:team("blue"),champSelect:true,enemiesKnown:false}};

test("scout uses eight aligned cells with compact details for a partial roster",()=>{
  const ipcRenderer = new EventEmitter();
  const element = ()=>({
    children:[], append(...nodes){this.children.push(...nodes);}, replaceChildren(){this.children=[];},
  });
  const lists = {allies:element(), enemies:element()};
  lists.enemies.previousElementSibling=element();
  const progress=element();
  load("scoutPreload",{ipcRenderer},{document:{
    createElement:element, querySelector:selector=>selector==="footer b"?progress:element(), getElementById:id=>lists[id],
  }});
  const blue=team("blue");
  blue[0].scout={status:"pending"};
  blue[1].scout={status:"pending"};
  blue[1].hidden=true;
  ipcRenderer.emit("scout",null,panelModel({...select,roster:{...select.roster,blue}}));
  assert.match(progress.textContent,/1 remaining/);
  assert.equal(lists.allies.children[0].children[7].textContent,"Checking…");
  assert.equal(lists.allies.children[1].children[7].textContent,"Hidden");
  assert.equal(lists.enemies.previousElementSibling.hidden,true);
  ipcRenderer.emit("scout",null,panelModel(select));
  assert.doesNotMatch(progress.textContent,/remaining/);
  assert.equal(lists.allies.children.length,5);
  assert.equal(lists.enemies.children[0].className,"waiting");
  const content = node=>node.textContent+node.children.map(content).join("");
  assert.deepEqual(lists.allies.children[0].children.map(content),[
    "Vel'Koz","Long player name#1234","—","Emerald II 31 LP","Unranked","6W–4L Mayhem","5.97","Carry potential 3W streak",
  ]);
  const html = fs.readFileSync(path.join(__dirname,"../src/renderer/scout.html"),"utf8");
  for (const line of html.split("\n").filter(line=>line.includes('class="row head"'))) {
    assert.equal(line.match(/<b\b/g).length,8);
  }
  assert.match(html,/app-region:\s*drag/);
  assert.match(html,/white-space:\s*nowrap/);
  assert.doesNotMatch(html,/max-height:|small\s*\{[^}]*display:\s*block/);
});

test("last-game champion and relation render in the LAST column without touching champion name", () => {
  const ipcRenderer = new EventEmitter();
  const element = () => ({
    children: [],
    append(...nodes) {
      this.children.push(...nodes);
    },
    replaceChildren() {
      this.children = [];
    },
  });
  const lists = { allies: element(), enemies: element() };
  load("scoutPreload", { ipcRenderer }, {
    document: {
      createElement: element,
      querySelector: element,
      getElementById: (id) => lists[id],
    },
  });
  const row = {
    selecting: true,
    neutral: false,
    allies: [
      {
        champion: "Vel'Koz",
        name: "Repeat#NA1",
        rank: "Gold II 10 LP",
        flex: "Unranked",
        record: "6W–4L",
        scope: "Mayhem",
        kda: "4.20",
        label: "Even",
        tone: "",
        streak: "",
        lastGameChamp: "Jinx",
        lastGameRelation: "enemy",
      },
    ],
    enemies: [],
  };
  ipcRenderer.emit("scout", null, row);
  const content = (node) => node.textContent + node.children.map(content).join("");
  const cells = lists.allies.children[0].children.map(content);
  assert.equal(cells[0], "Vel'Koz");
  assert.equal(cells[2], "Jinxenemy");
  const lastCell = lists.allies.children[0].children[2];
  assert.equal(lastCell.className, "last-game-cell");
  assert.equal(lastCell.children[0].className, "last-game-champ");
  assert.equal(lastCell.children[1].className, "last-game-rel enemy");
  assert.match(fs.readFileSync(path.join(__dirname, "../src/renderer/scout.html"), "utf8"), /LAST/);
});

test("long last-game names stack champion over relation in the LAST cell", () => {
  const ipcRenderer = new EventEmitter();
  const element = () => ({
    children: [],
    append(...nodes) {
      this.children.push(...nodes);
    },
    replaceChildren() {
      this.children = [];
    },
  });
  const lists = { allies: element(), enemies: element() };
  load("scoutPreload", { ipcRenderer }, {
    document: {
      createElement: element,
      querySelector: element,
      getElementById: (id) => lists[id],
    },
  });
  ipcRenderer.emit("scout", null, {
    selecting: true,
    allies: [
      {
        champion: "Lux",
        name: "Rival#NA1",
        rank: "—",
        flex: "—",
        record: "—",
        kda: "—",
        label: "—",
        lastGameChamp: "Aurelion Sol",
        lastGameRelation: "enemy",
      },
    ],
    enemies: [],
  });
  const lastCell = lists.allies.children[0].children[2];
  assert.equal(lastCell.children[0].textContent, "Aurelion Sol");
  assert.equal(lastCell.children[1].textContent, "enemy");
  assert.match(fs.readFileSync(path.join(__dirname, "../src/renderer/scout.html"), "utf8"), /last-game-champ/);
});

test("scout works without client focus and retains a desktop drag through refresh, loading and reopening",async()=>{
  let panel, tick, cursor={x:10,y:10};
  class BrowserWindow extends EventEmitter {
    constructor({x,y,width,height}) {
      super();
      panel=this;
      this.bounds={x,y,width,height};
      this.webContents={send:(_,model)=>this.model=model};
    }
    loadFile(){}
    isDestroyed(){return this.destroyed;}
    destroy(){this.destroyed=true;this.emit("closed");}
    getBounds(){return {...this.bounds};}
    setBounds(rect){this.bounds={...rect};}
    isVisible(){return this.visible;}
    showInactive(){this.visible=true;}
    setIgnoreMouseEvents(ignore){this.ignore=ignore;}
  }
  const display = ({x})=>({workArea:{x:x<0?-1920:0,y:0,width:1920,height:1080}});
  const screen = {getCursorScreenPoint:()=>cursor,getDisplayNearestPoint:display,getDisplayMatching:display};
  const scout = load("scoutWindow",{BrowserWindow,screen},{
    setInterval:fn=>{tick=fn;}, clearInterval:()=>{tick=null;},
  });
  await Promise.all([scout.update(select,true),scout.update(select,true)]);
  assert.ok(panel.visible);
  assert.equal(panel.bounds.height,232);
  cursor={x:panel.bounds.x+20,y:panel.bounds.y+15};
  tick();
  assert.equal(panel.ignore,false);
  panel.setBounds({...panel.bounds,x:-1500,y:230});
  cursor={x:-1400,y:300};
  tick();
  assert.equal(panel.ignore,true);
  await scout.update({...select,roster:{...select.roster,blue:team("blue").map(p=>({...p,solo:"Gold I"}))}},true);
  assert.equal(panel.model.allies[0].rank,"Gold I");
  assert.equal(panel.bounds.x,-1500);
  const loading={phase:"GameStart",roster:{blue:team("blue"),red:team("red")}};
  await scout.update(loading,true);
  assert.deepEqual(panel.bounds,{x:-1500,y:230,width:750,height:360});
  scout.close();
  assert.equal(tick,null);
  await scout.update(loading,true);
  assert.equal(panel.bounds.x,-1500);
  await scout.update({...loading,live:{inGame:true,gameTime:1}},true);
  assert.ok(panel.destroyed);
  assert.equal(tick,null);
});

test("scout follows the saved desktop appearance without enabling page scripts", () => {
  const dataset = {};
  const events = new EventEmitter();
  let saved = "rift/light";
  const addEventListener = events.on.bind(events);
  load("scoutPreload", { ipcRenderer: new EventEmitter() }, {
    window: { addEventListener },
    document: { documentElement: { dataset }, addEventListener },
    localStorage: { getItem: key => key === "mayhem.appearance" ? saved : null },
  });
  events.emit("DOMContentLoaded");
  assert.deepEqual(dataset, { theme: "rift", mode: "light" });
  saved = null;
  events.emit("storage");
  assert.deepEqual(dataset, { theme: "classic", mode: "system" });
});
