"use strict";

const { EventEmitter } = require("events");

const FOCUS_MS = 200;

function createGameFocusLoop(options = {}) {
  const tickMs = options.tickMs || FOCUS_MS;
  const readSample = options.readSample || (async () => ({ active: true, bounds: null, detected: false }));
  const startWatch = options.startWatch || null;
  const stopWatch = options.stopWatch || null;
  const onActiveChange = options.onActiveChange || (() => {});
  const onOverlayShown = options.onOverlayShown || null;
  const logTiming = options.logTiming || (() => {});
  const isEnabled = options.isEnabled || (() => true);

  const emitter = new EventEmitter();
  let timer = null;
  let checkRunning = false;
  let generation = 0;
  let appliedGeneration = 0;
  let lastActive = null;
  let watchBound = false;

  function applySample(sample, gen) {
    if (gen < appliedGeneration) return false;
    appliedGeneration = gen;
    const active = Boolean(sample && sample.active);
    if (sample && sample.bounds) emitter.emit("bounds", sample.bounds);
    if (lastActive === active) return true;
    const prev = lastActive;
    lastActive = active;
    onActiveChange(active, prev);
    if (active && prev === false && typeof onOverlayShown === "function") {
      onOverlayShown();
    }
    return true;
  }

  async function tickOneShot() {
    if (!isEnabled() || checkRunning) return;
    checkRunning = true;
    const gen = ++generation;
    const started = Date.now();
    try {
      const sample = await readSample();
      logTiming("focusCheckMs", Date.now() - started);
      applySample(sample, gen);
    } catch (_error) {
      /* keep last focus state */
    } finally {
      checkRunning = false;
    }
  }

  function onWatchLine(sample) {
    if (!isEnabled() || checkRunning) return;
    const gen = ++generation;
    const started = Date.now();
    checkRunning = true;
    try {
      logTiming("focusCheckMs", Date.now() - started);
      applySample(sample, gen);
    } finally {
      checkRunning = false;
    }
  }

  function start() {
    stop();
    lastActive = null;
    appliedGeneration = 0;
    generation = 0;
    if (!isEnabled()) return;
    if (typeof startWatch === "function") {
      watchBound = startWatch(onWatchLine, () => {
        if (!isEnabled()) return;
        if (!timer) timer = setInterval(() => tickOneShot(), tickMs);
      });
    }
    if (!watchBound) timer = setInterval(() => tickOneShot(), tickMs);
    tickOneShot();
  }

  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    if (typeof stopWatch === "function") stopWatch();
    watchBound = false;
    checkRunning = false;
    lastActive = null;
    appliedGeneration = 0;
    generation = 0;
  }

  function pollMayApplyActive(active) {
    if (appliedGeneration > 0) return false;
    lastActive = Boolean(active);
    return true;
  }

  function activeState() {
    return lastActive;
  }

  function focusApplied() {
    return appliedGeneration > 0;
  }

  return {
    FOCUS_MS: tickMs,
    start,
    stop,
    tickOneShot,
    applySample,
    pollMayApplyActive,
    activeState,
    focusApplied,
    get appliedGeneration() {
      return appliedGeneration;
    },
    emitter,
  };
}

module.exports = {
  createGameFocusLoop,
  FOCUS_MS,
};