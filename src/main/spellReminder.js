"use strict";

const {BrowserWindow,screen} = require("electron");
const {trackSpells} = require("../shared/tankSpells");

let popup;
function hide() {
  if (popup && !popup.isDestroyed()) popup.destroy();
  popup = null;
}

function show({champion,missing}) {
  hide();
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const width = Math.min(440,area.width);
  const win = new BrowserWindow({
    width,height:92,x:area.x+Math.round((area.width-width)/2),y:area.y+24,
    show:false,frame:false,focusable:false,alwaysOnTop:true,skipTaskbar:true,
    resizable:false,backgroundColor:"#101d2a",
    webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false},
  });
  popup = win;
  win.setIgnoreMouseEvents(true);
  win.once("ready-to-show",()=>{
    if (popup !== win || win.isDestroyed()) return;
    win.showInactive();
    setTimeout(()=>{ if (popup===win) hide(); },10000).unref();
  });
  const safe = champion.replace(/&/g,"&amp;").replace(/</g,"&lt;");
  const html = `<!DOCTYPE html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
    <style>body{margin:0;padding:12px 18px;border-left:5px solid #ffd18a;color:white;font:14px "Segoe UI";height:68px}
    b{color:#61ebd7;font-size:12px;letter-spacing:1px}strong{display:block;font-size:19px;margin:2px 0}span{color:#c5d6e4}</style>
    <b>MAYHEM NOTES · ${safe}</b><strong>Equip ${missing.join(" and ")}</strong>
    <span>Tank spells: Flash + Mark before champion select ends</span>`;
  win.loadURL("data:text/html;charset=utf-8,"+encodeURIComponent(html)).catch(()=>{if(popup===win)hide();});
}

module.exports = {check:trackSpells(show,hide),hide};
