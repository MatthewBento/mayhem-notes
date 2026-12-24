"use strict";

const LOAD_TIMEOUT_MS = 45000;

function loadFailureMessage(errorCode, errorDescription) {
  const desc = String(errorDescription || "").trim();
  if (desc) return `Couldn't load recap (${desc}).`;
  if (errorCode) return `Couldn't load recap (error ${errorCode}).`;
  return "Couldn't load recap. Check your connection and try again.";
}

/**
 * Wait for a main-frame navigation to finish or fail.
 */
function waitForMainFrameLoad(webContents, expectedUrl, emitState) {
  return new Promise((resolve) => {
    if (!webContents || webContents.isDestroyed()) {
      resolve({ ok: false, message: "Recap view isn't available." });
      return;
    }

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      webContents.removeListener("did-finish-load", onFinish);
      webContents.removeListener("did-fail-load", onFail);
      webContents.removeListener("did-get-response-details", onResponse);
      resolve(result);
    };

    const onFail = (event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame) return;
      const message = loadFailureMessage(errorCode, errorDescription);
      emitState?.({ phase: "error", message, url: validatedURL || expectedUrl });
      finish({ ok: false, message, url: validatedURL || expectedUrl, errorCode });
    };

    const onResponse = (details) => {
      if (!details || !details.isMainFrame) return;
      const code = Number(details.httpResponseCode) || 0;
      if (code >= 400) {
        const message = `Couldn't load recap (HTTP ${code}).`;
        emitState?.({ phase: "error", message, url: details.url || expectedUrl });
        finish({ ok: false, message, url: details.url || expectedUrl, httpStatus: code });
      }
    };

    const onFinish = () => {
      emitState?.({ phase: "ready", url: expectedUrl });
      finish({ ok: true, url: expectedUrl });
    };

    const timer = setTimeout(() => {
      const message = "Recap took too long to load.";
      emitState?.({ phase: "error", message, url: expectedUrl });
      finish({ ok: false, message, url: expectedUrl, timedOut: true });
    }, LOAD_TIMEOUT_MS);

    webContents.on("did-fail-load", onFail);
    webContents.on("did-finish-load", onFinish);
    webContents.on("did-get-response-details", onResponse);
  });
}

module.exports = {
  LOAD_TIMEOUT_MS,
  loadFailureMessage,
  waitForMainFrameLoad,
};