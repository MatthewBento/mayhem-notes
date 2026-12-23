"use strict";
const {BrowserWindow} = require("electron");
const path = require("path");
const {panelModel} = require("../shared/scoutPanel");
const {scoutBounds} = require("./gameWindow");

let win, last, revision=0, ready;
function close() {
  revision++;
  if (win && !win.isDestroyed()) win.destroy();
  win=null;
  last="";
}

async function update(snapshot, enabled) {
  const model = enabled && panelModel(snapshot);
  if (!model) return close();
  const token = ++revision;
  const bounds = await scoutBounds().catch(()=>null);
  if (revision !== token) return;
  if (!bounds) {
    if (win && !win.isDestroyed()) win.hide();
    return;
  }
  if (!win || win.isDestroyed()) {
    last="";
    win=new BrowserWindow({show:false,frame:false,focusable:false,skipTaskbar:true,
      alwaysOnTop:true,resizable:false,backgroundColor:"#0b1624",
      webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,
        preload:path.join(__dirname,"scoutPreload.js")}});
    win.setIgnoreMouseEvents(true);
    ready=win.loadFile(path.join(__dirname,"../renderer/scout.html"));
  }
  await ready;
  if (revision !== token || win.isDestroyed()) return;
  const width=Math.min(560,bounds.width-10);
  const height=Math.min(bounds.height,142+38*(model.allies.length+model.enemies.length)+(model.enemies.length?0:34));
  const rect={width,height,x:bounds.x+bounds.width-width-10,y:bounds.y+Math.max(0,Math.floor((bounds.height-height)/2))};
  const key=JSON.stringify([rect,model]);
  if (key!==last) {
    win.setBounds(rect);
    win.webContents.send("scout",model);
    last=key;
  }
  if (!win.isVisible()) win.showInactive();
}
module.exports={update,close};
