"use strict";

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { app, desktopCapturer, screen, nativeImage } = require("electron");
const { resolveScan } = require("../shared/offerScan");
const { titleRegions, scaleRegion } = require("../shared/layout");
const { cardFrames } = require("../shared/cardFrames");
const { stableFrame, titleHashes, changedSlots, fingerprintsMatch, emptyOffer } = require("../shared/offerDetect");

const WORKER_POOL_SIZE = 3;
const TITLE_HASH_CACHE_LIMIT = 96;

let workerPromise = null;
const workerPromises = [];
let workerFailed = "";
let lastFingerprint = "";
let lastResult = null;
let missedFrame = false;
const titleHashCache = new Map();

function nodeModules(...parts) {
  const unpacked = path.join(process.resourcesPath || "", "app.asar.unpacked", "node_modules", ...parts);
  if (fs.existsSync(unpacked)) return unpacked;
  return path.join(__dirname, "..", "..", "node_modules", ...parts);
}

function langPath() {
  const packaged = path.join(process.resourcesPath || "", "tessdata");
  if (fs.existsSync(path.join(packaged, "eng.traineddata.gz"))) return packaged;
  const bundled = path.join(__dirname, "..", "..", "bundled", "tessdata");
  if (fs.existsSync(path.join(bundled, "eng.traineddata.gz"))) return bundled;
  return undefined;
}

function ensureLanguage(cachePath) {
  const dest = path.join(cachePath, "eng.traineddata");
  if (fs.existsSync(dest) && fs.statSync(dest).size > 1000000) return;
  const gzip = path.join(langPath() || "", "eng.traineddata.gz");
  if (!fs.existsSync(gzip)) return;
  fs.mkdirSync(cachePath, { recursive: true });
  fs.writeFileSync(dest, zlib.gunzipSync(fs.readFileSync(gzip)));
}

function createOneWorker(index) {
  if (index === 0 && workerPromise) return workerPromise;
  if (workerFailed) return Promise.reject(new Error(workerFailed));
  if (!workerPromises[index]) {
    workerPromises[index] = (async () => {
      const { createWorker } = require("tesseract.js");
      const cachePath = path.join(app.getPath("userData"), "tesscache");
      fs.mkdirSync(cachePath, { recursive: true });
      ensureLanguage(cachePath);
      const options = { cachePath, errorHandler: (error) => console.warn("OCR worker:", error) };
      // langPath hangs inside Electron. The language file is unpacked into cachePath instead.
      // A packaged app has to point the worker at the unpacked copy, outside app.asar.
      if (app.isPackaged) {
        options.workerPath = nodeModules("tesseract.js", "src", "worker-script", "node", "index.js");
        // Verify the actual unpacked dependency tree before spawning a worker.
        const workerRequire = require("module").createRequire(options.workerPath);
        workerRequire.resolve("node-fetch");
        const core = nodeModules("tesseract.js-core", "tesseract-core.wasm.js");
        if (fs.existsSync(core)) options.corePath = core;
      }
      const worker = await createWorker("eng", 1, options);
      // Augment card titles are always a single line of text; PSM 7 avoids full-page layout analysis.
      if (typeof worker.setParameters === "function") {
        await worker.setParameters({ tessedit_pageseg_mode: "7" }).catch(() => {});
      }
      return worker;
    })().catch((error) => {
      workerPromises[index] = null;
      if (index === 0) workerFailed = error.message || String(error);
      throw error;
    });
  }
  return workerPromises[index];
}

async function getWorker() {
  return createOneWorker(0);
}

async function getWorkerPool(count = WORKER_POOL_SIZE) {
  const target = Math.max(1, Math.min(WORKER_POOL_SIZE, Number(count) || 1));
  const primary = await createOneWorker(0);
  if (target === 1 || workerPromise) return [primary];
  const extras = await Promise.all(
    Array.from({ length: target - 1 }, (_, i) => createOneWorker(i + 1).catch(() => null)),
  );
  return [primary, ...extras.filter(Boolean)];
}

function warmWorker() {
  // Warm primary worker immediately, then warm extra pool workers in background.
  return createOneWorker(0)
    .then((primary) => {
      for (let i = 1; i < WORKER_POOL_SIZE; i++) {
        createOneWorker(i).catch(() => null);
      }
      return primary;
    })
    .catch(() => null);
}

function captureSize(display) {
  const scale = display.scaleFactor || 1;
  const width = Math.round((display.size.width || display.bounds.width) * scale);
  const height = Math.round((display.size.height || display.bounds.height) * scale);
  const cap = 1920;
  if (width <= cap) return { width, height };
  const ratio = cap / width;
  return { width: cap, height: Math.max(1, Math.round(height * ratio)) };
}

async function captureGame(bounds, options = {}) {
  const display = bounds ? screen.getDisplayMatching(bounds) : screen.getPrimaryDisplay();
  const size = options.thumbnailSize || captureSize(display);
  const sources = await desktopCapturer.getSources({
    types: ["screen"],
    thumbnailSize: size,
  });
  const source = sources.find((item) => String(item.display_id) === String(display.id)) || (sources.length === 1 ? sources[0] : null);
  if (!source) throw new Error("No screen to read");
  if (!bounds) return source.thumbnail;
  const thumb = source.thumbnail.getSize();
  const sx = thumb.width / display.bounds.width;
  const sy = thumb.height / display.bounds.height;
  const crop = {
    x: Math.round((bounds.x - display.bounds.x) * sx),
    y: Math.round((bounds.y - display.bounds.y) * sy),
    width: Math.round(bounds.width * sx),
    height: Math.round(bounds.height * sy),
  };
  if (crop.x < 0 || crop.y < 0 || crop.x + crop.width > thumb.width || crop.y + crop.height > thumb.height) {
    throw new Error("Game must fit on one display");
  }
  return source.thumbnail.crop(crop);
}

function rememberTitleHash(hashKey, reading) {
  if (!hashKey || !reading || !reading.text) return;
  if (titleHashCache.size >= TITLE_HASH_CACHE_LIMIT) {
    const oldest = titleHashCache.keys().next().value;
    if (oldest !== undefined) titleHashCache.delete(oldest);
  }
  titleHashCache.set(hashKey, reading);
}

async function recognizeOne(worker, image, region) {
  const cropped = image.crop(region);
  const input = cropped.resize({ height: 65, quality: "good" });
  const recognized = await worker.recognize(input.toPNG());
  const text = (recognized.data.text || "").replace(/\s+/g, " ").trim();
  return { text, confidence: recognized.data.confidence };
}

async function scanRegions(workersOrWorker, image, regions, hashKeys = []) {
  const workers = Array.isArray(workersOrWorker) ? workersOrWorker : [workersOrWorker];
  if (!regions.length) return [];
  const results = new Array(regions.length);
  const pending = [];

  for (let i = 0; i < regions.length; i++) {
    const key = hashKeys[i];
    if (key && titleHashCache.has(key)) {
      results[i] = titleHashCache.get(key);
    } else {
      pending.push({ idx: i, region: regions[i], key });
    }
  }

  if (pending.length === 0) return results;

  if (workers.length <= 1 || pending.length === 1) {
    const worker = workers[0];
    for (const item of pending) {
      const reading = await recognizeOne(worker, image, item.region);
      if (item.key && reading.confidence >= 60) rememberTitleHash(item.key, reading);
      results[item.idx] = reading;
    }
    return results;
  }

  // Run up to workers.length crops in parallel across the Tesseract worker pool.
  const workerQueues = workers.map(() => []);
  pending.forEach((item, i) => {
    workerQueues[i % workers.length].push(item);
  });

  await Promise.all(
    workerQueues.map(async (queue, workerIndex) => {
      const worker = workers[workerIndex];
      for (const item of queue) {
        const reading = await recognizeOne(worker, image, item.region);
        if (item.key && reading.confidence >= 60) rememberTitleHash(item.key, reading);
        results[item.idx] = reading;
      }
    }),
  );

  return results;
}

function resetOfferCache() {
  lastFingerprint = "";
  lastResult = null;
  missedFrame = false;
}

function resetTitleHashCache() {
  titleHashCache.clear();
}

async function readOfferFromImage(image, catalog, nudge, options = {}) {
  const frameStart = Date.now();
  const size = image.getSize();
  const bitmap = image.toBitmap();
  const dimensions = size.width + "x" + size.height;
  const previous = !options.force && lastResult?.dimensions === dimensions ? lastResult : null;
  const detectedFrame = cardFrames(bitmap, size.width, size.height, previous?.frame);
  const frame = stableFrame(previous?.frame, detectedFrame);
  const frameMs = Date.now() - frameStart;
  if (!frame) {
    // Hover may temporarily break the rim detector. The native watcher
    // can still dismiss the entire offer during this short grace period.
    if (options.watching && previous && !missedFrame) {
      missedFrame = true;
      return { ...previous, retryFrame: true, timing: { frameMs, ocrMs: 0 } };
    }
    resetOfferCache();
    return { ...emptyOffer(null), timing: { frameMs, ocrMs: 0 } };
  }
  missedFrame = false;
  const reuse = previous && frame === previous.frame ? previous : null;
  // Hash and reread the same crops that produced the cached names.
  let regions = reuse?.regions || frame.regions;
  let hashes = titleHashes(bitmap, size.width, regions);
  const changed = changedSlots(hashes, reuse?.hashes, reuse?.slots, options.mask);
  if (!changed.length && fingerprintsMatch(lastFingerprint, hashes.join(":"))) {
    return { ...reuse, unchanged: true, retryTitles: false, timing: { frameMs, ocrMs: 0 } };
  }
  const ocrStart = Date.now();
  const workers = await getWorkerPool(changed.length);
  const readings = reuse ? reuse.readings.slice() : [];
  const changedRegions = changed.map((i) => regions[i]);
  const EMPTY_TITLE_HASH = 2166136261;
  const changedKeys = options.force ? [] : changed.map((i) => (hashes[i] && hashes[i] !== EMPTY_TITLE_HASH && !(options.mask & (1 << i)) ? `${dimensions}:${hashes[i]}` : ""));
  const fresh = await scanRegions(workers, image, changedRegions, changedKeys);
  changed.forEach((index, i) => {
    readings[index] = fresh[i];
  });
  let detected = resolveScan(readings, catalog);
  if (!detected.confident && !reuse) {
    const compactRegions = titleRegions(nudge, regions.length).map((r) =>
      scaleRegion({ ...r, y: r.y - 87, height: 36 }, size.width, size.height),
    );
    const fallbackWorkers = workers.length >= compactRegions.length ? workers : await getWorkerPool(compactRegions.length);
    const fallback = await scanRegions(fallbackWorkers, image, compactRegions);
    const compact = resolveScan(fallback, catalog);
    if (compact.confident) {
      regions = compactRegions;
      hashes = titleHashes(bitmap, size.width, regions);
      detected = compact;
      readings.splice(0, readings.length, ...fallback);
    }
  }
  const ocrMs = Date.now() - ocrStart;
  const fingerprint = hashes.join(":");
  // Both layouts have equal title crops on one row. The helper works
  // in client pixels, while the capture may have been downscaled.
  const watchRegions = regions.map((r) => ({
    x: r.x / size.width,
    y: r.y / size.height,
    width: r.width / size.width,
    height: r.height / size.height,
  }));
  // A native change can arrive before desktop capture sees the new title.
  const retryTitles = slotsStillMatchMask(detected.slots, reuse?.slots, options.mask);
  const result = {
    dimensions,
    regions,
    hashes,
    readings,
    watchRegions,
    retryTitles,
    timing: { frameMs, ocrMs },
    ...detected,
    frame,
    fingerprint,
    present: true,
    unchanged: false,
  };
  lastFingerprint = fingerprint;
  lastResult = detected.confident ? result : null;
  return result;
}

function slotsStillMatchMask(slots, previous, mask) {
  return slots.some(
    (slot, i) =>
      (mask & (1 << i)) &&
      slot.augmentId &&
      slot.augmentId === previous?.[i]?.augmentId,
  );
}

async function readOfferFromScreen(catalog, nudge, bounds, mask = 0, watching = false) {
  const captureStart = Date.now();
  const image = await captureGame(bounds);
  const captureMs = Date.now() - captureStart;
  const result = await readOfferFromImage(image, catalog, nudge, { mask, watching });
  if (result && result.timing) result.timing.captureMs = captureMs;
  return result;
}

async function readOfferFromPng(file, catalog, nudge) {
  const image = nativeImage.createFromPath(file);
  if (image.isEmpty()) throw new Error(`Could not read ${file}`);
  return readOfferFromImage(image, catalog, nudge, { force: true });
}

module.exports = {
  captureGame,
  captureSize,
  readOfferFromScreen,
  readOfferFromPng,
  readOfferFromImage,
  scanRegions,
  getWorker,
  getWorkerPool,
  warmWorker,
  resetOfferCache,
  resetTitleHashCache,
};
