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
 * @returns {{ promise: Promise<object>, cancel: () => void }}
 */
function beginMainFrameLoad(webContents, expectedUrl, options = {}) {
  const isActive = typeof options.isActive === "function" ? options.isActive : () => true;
  const emitState = options.emitState;

  let settled = false;
  let resolvePromise;
  let mainFrameHttpStatus = null;
  let sawFinishLoad = false;

  const promise = new Promise((resolve) => {
    resolvePromise = resolve;
  });

  if (!webContents || webContents.isDestroyed()) {
    return {
      promise: Promise.resolve({ ok: false, message: "Recap view isn't available." }),
      cancel: () => {},
    };
  }

  const cleanup = () => {
    clearTimeout(timer);
    webContents.removeListener("did-finish-load", onFinish);
    webContents.removeListener("did-fail-load", onFail);
    webContents.removeListener("did-get-response-details", onResponse);
  };

  const finish = (result) => {
    if (settled) return;
    if (!isActive()) {
      settled = true;
      cleanup();
      resolvePromise({ ok: false, message: "Load cancelled.", url: expectedUrl, cancelled: true });
      return;
    }
    settled = true;
    cleanup();
    resolvePromise(result);
  };

  const trySettleAfterFinish = () => {
    if (!sawFinishLoad || settled || !isActive()) return;
    if (mainFrameHttpStatus !== null && mainFrameHttpStatus >= 400) {
      const message = `Couldn't load recap (HTTP ${mainFrameHttpStatus}).`;
      emitState?.({ phase: "error", message, url: expectedUrl });
      finish({ ok: false, message, url: expectedUrl, httpStatus: mainFrameHttpStatus });
      return;
    }
    if (mainFrameHttpStatus !== null) {
      emitState?.({ phase: "ready", url: expectedUrl });
      finish({ ok: true, url: expectedUrl });
    }
  };

  const onFail = (event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || settled) return;
    if (!isActive()) {
      cleanup();
      settled = true;
      resolvePromise({ ok: false, message: "Load cancelled.", url: expectedUrl, cancelled: true });
      return;
    }
    if (isSupersededLoadError(errorCode)) return;
    const message = loadFailureMessage(errorCode, errorDescription);
    emitState?.({ phase: "error", message, url: validatedURL || expectedUrl });
    finish({ ok: false, message, url: validatedURL || expectedUrl, errorCode });
  };

  const onResponse = (details) => {
    if (!details || !details.isMainFrame || settled) return;
    if (!isActive()) return;
    const code = Number(details.httpResponseCode) || 0;
    mainFrameHttpStatus = code;
    if (code >= 400) {
      const message = `Couldn't load recap (HTTP ${code}).`;
      emitState?.({ phase: "error", message, url: details.url || expectedUrl });
      finish({ ok: false, message, url: details.url || expectedUrl, httpStatus: code });
      return;
    }
    trySettleAfterFinish();
  };

  const onFinish = () => {
    if (settled) return;
    if (!isActive()) {
      cleanup();
      settled = true;
      resolvePromise({ ok: false, message: "Load cancelled.", url: expectedUrl, cancelled: true });
      return;
    }
    sawFinishLoad = true;
    trySettleAfterFinish();
    if (!settled) {
      setImmediate(() => {
        trySettleAfterFinish();
        if (!settled && sawFinishLoad && mainFrameHttpStatus === null && isActive()) {
          emitState?.({ phase: "ready", url: expectedUrl });
          finish({ ok: true, url: expectedUrl });
        }
      });
    }
  };

  const timer = setTimeout(() => {
    if (!isActive()) return;
    const message = "Recap took too long to load.";
    emitState?.({ phase: "error", message, url: expectedUrl });
    finish({ ok: false, message, url: expectedUrl, timedOut: true });
  }, LOAD_TIMEOUT_MS);

  webContents.on("did-finish-load", onFinish);
  webContents.on("did-fail-load", onFail);
  webContents.on("did-get-response-details", onResponse);

  const cancel = () => {
    if (settled) return;
    settled = true;
    cleanup();
    resolvePromise({ ok: false, message: "Load cancelled.", url: expectedUrl, cancelled: true });
  };

  return { promise, cancel };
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