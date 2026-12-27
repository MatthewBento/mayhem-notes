"use strict";

const { WebContentsView, shell } = require("electron");
const { selectRecapYear } = require("./selectRecapYear");
const { yearInLolRecapUrl, isYearInLolUrl, normalizeRecapYear, YEARIN_CURRENT_YEAR } = require("../shared/yearInLol");
const { beginMainFrameLoad } = require("../shared/yearInLolLoad");

const PARTITION = "persist:yearinlol";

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
    wc.setWindowOpenHandler(({ url }) => {
      if (isYearInLolUrl(url)) {
        wc.loadURL(url).catch(() => {});
        return { action: "deny" };
      }
      if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
      return { action: "deny" };
    });
    wc.on("will-navigate", (event, url) => {
      if (!isYearInLolUrl(url)) {
        event.preventDefault();
        if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
      }
    });
    wc.on("did-finish-load", () => {
      if (!wc.isDestroyed()) {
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

  let requested;
  async function navigate(url, year) {
    requested = { url, year };
    // Electron navigation events have no request identifier. Retire a view
    // with outstanding work before installing listeners for a new request.
    if (cancelActiveLoad || view?.webContents.isLoadingMainFrame?.()) destroy();
    const generation = ++loadGeneration;
    contentVisible = false;
    applyBounds();
    attach();
    const wc = ensureView().webContents;
    emitState({ phase: "loading", url });
    let firstDocument = true;
    const wait = beginMainFrameLoad(wc, url, {
      verifyYear() {
        const args = [year, YEARIN_CURRENT_YEAR, firstDocument];
        firstDocument = false;
        return wc.executeJavaScriptInIsolatedWorld(1, [{
          code: `(${selectRecapYear})(...${JSON.stringify(args)})`,
        }]);
      },
      isActive: () => generation === loadGeneration,
      emitState,
    });
    cancelActiveLoad = wait.cancel;
    // The event waiter owns the timeout even if loadURL never settles.
    try {
      wc.loadURL(url, { extraHeaders: "Cache-Control: no-cache\n" }).catch(wait.fail);
    } catch (error) {
      wait.fail(error);
    }
    const result = await wait.promise;
    if (generation !== loadGeneration) return { ok: false, cancelled: true, url };
    cancelActiveLoad = null;
    if (result.timedOut && !wc.isDestroyed()) wc.stop();
    return result;
  }

  async function loadRecap(account, year) {
    const url = yearInLolRecapUrl({ ...account, year });
    if (!url) {
      const message = "Add your Riot ID to load a recap.";
      emitState({ phase: "error", message });
      return { ok: false, message };
    }

    return navigate(url, normalizeRecapYear(year));
  }

  async function reload() {
    if (requested) return navigate(requested.url, requested.year);
    return { ok: false, message: "Nothing to reload yet." };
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