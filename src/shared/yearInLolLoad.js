"use strict";

const LOAD_TIMEOUT_MS = 45000;
/** Chromium net error when navigation is aborted by a newer load. */
const ERR_ABORTED = -3;

function loadFailureMessage(errorCode, errorDescription) {
  const desc = String(errorDescription || "").trim();
  if (desc) return `Couldn't load recap (${desc}).`;
  if (errorCode) return `Couldn't load recap (error ${errorCode}).`;
  return "Couldn't load recap. Check your connection and try again.";
}

function isSupersededLoadError(errorCode) {
  return Number(errorCode) === ERR_ABORTED;
}

/**
 * Wait for a main-frame navigation to finish or fail.
 * @param {object} webContents - Electron WebContents-like event emitter
 * @param {string} expectedUrl
 * @param {object} options
 * @param {() => boolean} options.isActive - false when a newer load supersedes this one
 * @param {(state: object) => void} [options.emitState]
 * @returns {{ promise: Promise<object>, cancel: () => void, fail: (error: Error) => void }}
 */
function beginMainFrameLoad(webContents, expectedUrl, options = {}) {
  const isActive = typeof options.isActive === "function" ? options.isActive : () => true;
  const emitState = options.emitState;

  let settled = false;
  let status;
  let resolvePromise;
  const promise = new Promise((resolve) => { resolvePromise = resolve; });

  function finish(result) {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    for (const [event, handler] of listeners) webContents?.removeListener(event, handler);
    if (result.cancelled || !isActive()) {
      resolvePromise({ ok: false, cancelled: true, url: expectedUrl });
      return;
    }
    resolvePromise({ url: expectedUrl, ...result });
    emitState?.({ phase: result.ok ? "ready" : "error", url: expectedUrl, message: result.message });
  }

  function fail(error) {
    finish({ ok: false, message: loadFailureMessage(error?.errno, error?.message) });
  }

  // Electron 33 supplies the committed main-frame status before did-finish-load.
  function onNavigate(event, url, httpResponseCode) {
    status = httpResponseCode;
    if (status >= 400) {
      finish({ ok: false, httpStatus: status, message: "Couldn't load recap (HTTP " + status + ")." });
    }
  }

  function onFinish() {
    if (Number.isInteger(status) && status >= 200 && status < 400) {
      finish({ ok: true });
    } else {
      finish({ ok: false, message: "Couldn't verify the recap response. Try again." });
    }
  }

  function onFail(event, errorCode, description, url, isMainFrame) {
    if (!isMainFrame || isSupersededLoadError(errorCode)) return;
    finish({ ok: false, errorCode, message: loadFailureMessage(errorCode, description) });
  }

  const listeners = [
    ["did-navigate", onNavigate],
    ["did-finish-load", onFinish],
    ["did-fail-load", onFail],
    ["destroyed", () => fail(new Error("Recap view closed"))],
    ["render-process-gone", () => fail(new Error("Recap renderer stopped"))],
  ];
  const timer = setTimeout(() => {
    finish({ ok: false, timedOut: true, message: "Recap took too long to load." });
  }, LOAD_TIMEOUT_MS);

  if (!webContents || webContents.isDestroyed()) {
    fail(new Error("Recap view unavailable"));
  } else {
    for (const [event, handler] of listeners) webContents.on(event, handler);
  }
  return { promise, cancel: () => finish({ cancelled: true }), fail };
}

/** @deprecated Use beginMainFrameLoad — kept for older tests that pass a bare emitState callback. */
function waitForMainFrameLoad(webContents, expectedUrl, emitState) {
  const { promise } = beginMainFrameLoad(webContents, expectedUrl, { emitState });
  return promise;
}

module.exports = {
  LOAD_TIMEOUT_MS,
  ERR_ABORTED,
  loadFailureMessage,
  isSupersededLoadError,
  beginMainFrameLoad,
  waitForMainFrameLoad,
};