"use strict";

const { WebContentsView, shell } = require("electron");
const { yearInLolRecapUrl, isYearInLolUrl } = require("../shared/yearInLol");

const PARTITION = "persist:yearinlol";
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function createYearInLolView(getHostWindow) {
  let view = null;
  let attached = false;
  let visible = false;
  let lastBounds = { x: 0, y: 0, width: 0, height: 0 };

  function host() {
    const win = typeof getHostWindow === "function" ? getHostWindow() : null;
    if (!win || win.isDestroyed()) return null;
    return win;
  }

  function ensureView() {
    if (view && !view.webContents.isDestroyed()) return view;
    view = new WebContentsView({
      webPreferences: {
        partition: PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    const wc = view.webContents;
    wc.setUserAgent(USER_AGENT);
    wc.setWindowOpenHandler(({ url }) => {
      if (isYearInLolUrl(url)) {
        wc.loadURL(url).catch(() => {});
        return { action: "deny" };
      }
      shell.openExternal(url).catch(() => {});
      return { action: "deny" };
    });
    wc.on("will-navigate", (event, url) => {
      if (!isYearInLolUrl(url)) {
        event.preventDefault();
        shell.openExternal(url).catch(() => {});
      }
    });
    wc.on("did-finish-load", () => {
      wc.insertCSS(
        "html,body{overflow:hidden!important;height:100%!important;margin:0}::-webkit-scrollbar{display:none!important;width:0!important;height:0!important}",
      ).catch(() => {});
    });
    return view;
  }

  function attach() {
    const win = host();
    if (!win) return;
    const child = ensureView();
    if (!attached) {
      win.contentView.addChildView(child);
      attached = true;
    }
  }

  function detach() {
    const win = host();
    if (!view || !attached || !win) return;
    try {
      win.contentView.removeChildView(view);
    } catch (_error) {
      /* already removed */
    }
    attached = false;
  }

  function applyBounds() {
    if (!view || view.webContents.isDestroyed()) return;
    if (visible && lastBounds.width > 0 && lastBounds.height > 0) {
      view.setBounds(lastBounds);
    } else {
      view.setBounds({ x: 0, y: 0, width: 0, height: 0 });
    }
  }

  function setVisible(on) {
    visible = Boolean(on);
    if (!visible) {
      applyBounds();
      return;
    }
    attach();
    applyBounds();
  }

  function setBounds(bounds) {
    const next = bounds && typeof bounds === "object" ? bounds : {};
    lastBounds = {
      x: Math.max(0, Math.round(Number(next.x) || 0)),
      y: Math.max(0, Math.round(Number(next.y) || 0)),
      width: Math.max(0, Math.round(Number(next.width) || 0)),
      height: Math.max(0, Math.round(Number(next.height) || 0)),
    };
    applyBounds();
  }

  function loadRecap(account, year) {
    const url = yearInLolRecapUrl({ ...account, year });
    if (!url) return { ok: false, message: "Add your Riot ID to load a recap." };
    attach();
    ensureView().webContents.loadURL(url).catch(() => {});
    return { ok: true, url };
  }

  function reload() {
    if (view && !view.webContents.isDestroyed()) view.webContents.reload();
  }

  function currentUrl() {
    if (!view || view.webContents.isDestroyed()) return "";
    try {
      return view.webContents.getURL() || "";
    } catch (_error) {
      return "";
    }
  }

  function destroy() {
    detach();
    if (view && !view.webContents.isDestroyed()) {
      view.webContents.close();
    }
    view = null;
  }

  return {
    setVisible,
    setBounds,
    loadRecap,
    reload,
    currentUrl,
    destroy,
  };
}

module.exports = {
  createYearInLolView,
  YEARIN_PARTITION: PARTITION,
};