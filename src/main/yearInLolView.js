"use strict";

const { WebContentsView, shell } = require("electron");
const { yearInLolRecapUrl, isYearInLolUrl } = require("../shared/yearInLol");
const { beginMainFrameLoad, loadFailureMessage } = require("../shared/yearInLolLoad");

const PARTITION = "persist:yearinlol";
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function createYearInLolView(getHostWindow, options = {}) {
  const emitState =
    typeof options.onLoadState === "function"
      ? options.onLoadState
      : () => {};

  let view = null;
  let attached = false;
  let tabVisible = false;
  let contentVisible = false;
  let lastBounds = { x: 0, y: 0, width: 0, height: 0 };
  let loadGeneration = 0;
  let cancelActiveLoad = null;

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
      if (contentVisible) {
        wc.insertCSS("html,body{margin:0;min-height:100%}").catch(() => {});
      }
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

  function nativeShouldDisplay() {
    return tabVisible && contentVisible && lastBounds.width > 0 && lastBounds.height > 0;
  }

  function applyBounds() {
    if (!view || view.webContents.isDestroyed()) return;
    if (nativeShouldDisplay()) {
      attach();
      view.setBounds(lastBounds);
    } else {
      view.setBounds({ x: 0, y: 0, width: 0, height: 0 });
    }
  }

  function setVisible(on) {
    tabVisible = Boolean(on);
    applyBounds();
    if (!tabVisible) {
      contentVisible = false;
    }
  }

  function setContentVisible(on) {
    contentVisible = Boolean(on);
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

  function startLoadWait(wc, url, generation) {
    if (cancelActiveLoad) {
      cancelActiveLoad();
      cancelActiveLoad = null;
    }
    const { promise, cancel } = beginMainFrameLoad(wc, url, {
      isActive: () => generation === loadGeneration,
      emitState: (state) => {
        if (generation === loadGeneration) emitState(state);
      },
    });
    cancelActiveLoad = cancel;
    return promise;
  }

  async function loadRecap(account, year) {
    const url = yearInLolRecapUrl({ ...account, year });
    if (!url) {
      const message = "Add your Riot ID to load a recap.";
      emitState({ phase: "error", message });
      return { ok: false, message };
    }

    const generation = ++loadGeneration;
    contentVisible = false;
    applyBounds();
    attach();
    const wc = ensureView().webContents;
    emitState({ phase: "loading", url });

    const wait = startLoadWait(wc, url, generation);

    try {
      await wc.loadURL(url);
    } catch (error) {
      const message = loadFailureMessage(0, error && error.message);
      if (generation === loadGeneration) emitState({ phase: "error", message, url });
      return { ok: false, message, url };
    }

    const result = await wait;
    if (generation !== loadGeneration) {
      return { ok: false, message: "Load cancelled.", url, cancelled: true };
    }
    if (result.ok) {
      contentVisible = true;
      applyBounds();
    }
    return result;
  }

  async function reload() {
    if (!view || view.webContents.isDestroyed()) {
      return { ok: false, message: "Nothing to reload yet." };
    }
    const wc = view.webContents;
    const url = wc.getURL() || "";
    if (!url) {
      return { ok: false, message: "Nothing to reload yet." };
    }

    const generation = ++loadGeneration;
    contentVisible = false;
    applyBounds();
    emitState({ phase: "loading", url });
    const wait = startLoadWait(wc, url, generation);
    try {
      wc.reload();
    } catch (error) {
      const message = loadFailureMessage(0, error && error.message);
      if (generation === loadGeneration) emitState({ phase: "error", message, url });
      return { ok: false, message, url };
    }
    const result = await wait;
    if (generation !== loadGeneration) {
      return { ok: false, message: "Load cancelled.", url, cancelled: true };
    }
    if (result.ok) {
      contentVisible = true;
      applyBounds();
    }
    return result;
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
    loadGeneration += 1;
    if (cancelActiveLoad) {
      cancelActiveLoad();
      cancelActiveLoad = null;
    }
    detach();
    if (view && !view.webContents.isDestroyed()) {
      view.webContents.close();
    }
    view = null;
  }

  return {
    setVisible,
    setContentVisible,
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