"use strict";
const {BrowserWindow,screen} = require("electron");
const path = require("path");
const {panelModel} = require("../shared/scoutPanel");
const {scoutBounds} = require("./gameWindow");

let win, last, revision=0, ready, saved;
const headerHeight=38;

function panelBounds(model, previous, client) {
  const display = previous || client ? screen.getDisplayMatching(previous || client)
    : screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const area=display.workArea;
  const width=Math.min(860,area.width);
  // Match scout.html: borders, title, two team headings, footer and roster rows.
  const teamHeight=rows=>rows.length ? rows.length*32 : 34;
  const height=Math.min(area.height,2+headerHeight+2*31+34+teamHeight(model.allies)+teamHeight(model.enemies));
  const right=area.x+area.width-width;
  const bottom=area.y+area.height-height;
  return {width,height,
    x:Math.max(area.x,Math.min(previous?.x ?? right-10,right)),
    y:Math.max(area.y,Math.min(previous?.y ?? area.y+10,bottom))};
}

// A click-through window cannot receive a native drag. Enable input only over the title.
function watchHeader(panel) {
  let ignoring=false;
  const check=()=>{
    if (panel.isDestroyed()) return;
    const cursor=screen.getCursorScreenPoint();
    const {x,y,width}=panel.getBounds();
    const outside=cursor.x<x || cursor.x>=x+width || cursor.y<y || cursor.y>=y+headerHeight;
    if (outside!==ignoring) {
      ignoring=outside;
      panel.setIgnoreMouseEvents(ignoring);
    }
  };
  check();
  const timer=setInterval(check,40);
  panel.once("closed",()=>clearInterval(timer));
}

function close() {
  revision++;
  if (win && !win.isDestroyed()) {
    saved=win.getBounds();
    win.destroy();
  }
  win=null;
  last="";
}

async function update(snapshot, enabled) {
  const model = enabled && panelModel(snapshot);
  if (!model) return close();
  const token = ++revision;
  if (!win || win.isDestroyed()) {
    // League is only a hint for the initial monitor, even if it loses focus.
    const client=saved ? null : await scoutBounds().catch(()=>null);
    if (revision !== token) return;
    last="";
    win=new BrowserWindow({...panelBounds(model,saved,client),show:false,frame:false,focusable:false,skipTaskbar:true,
      alwaysOnTop:true,resizable:false,backgroundColor:"#0b1624",
      webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,
        preload:path.join(__dirname,"scoutPreload.js")}});
    watchHeader(win);
    ready=win.loadFile(path.join(__dirname,"../renderer/scout.html"));
  }
  await ready;
  if (revision !== token || win.isDestroyed()) return;
  const key=JSON.stringify(model);
  if (key!==last) {
    const current=win.getBounds();
    const rect=panelBounds(model,current);
    if (current.height!==rect.height || current.width!==rect.width) win.setBounds(rect);
    win.webContents.send("scout",model);
    last=key;
  }
  if (!win.isVisible()) win.showInactive();
}
module.exports={update,close};
