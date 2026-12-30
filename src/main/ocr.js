"use strict";

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { app, desktopCapturer, screen, nativeImage } = require("electron");
const { resolveScan } = require("../shared/offerScan");
const { titleRegions, scaleRegion } = require("../shared/layout");
const { cardFrames } = require("../shared/cardFrames");
const { stableFrame, titleHashes, changedSlots, fingerprintsMatch, emptyOffer } = require("../shared/offerDetect");

let workerPromise = null;
let workerFailed = "";
let lastFingerprint = "";
let lastResult = null;
let missedFrame = false;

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

async function getWorker() {
  if (workerFailed) throw new Error(workerFailed);
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker } = require("tesseract.js");
      const cachePath = path.join(app.getPath("userData"), "tesscache");
      fs.mkdirSync(cachePath, { recursive: true });
      ensureLanguage(cachePath);
      const options = { cachePath, errorHandler: error => console.warn("OCR worker:", error) };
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
      return createWorker("eng", 1, options);
    })().catch((error) => {
      workerPromise = null;
      workerFailed = error.message || String(error);
      throw error;
    });
  }
  return workerPromise;
}

function warmWorker() {
  return getWorker().catch(() => null);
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

async function scanRegions(worker, image, regions) {
  const slots = [];
  for (const region of regions) {
    const cropped = image.crop(region);
    const input = cropped.resize({ height: 65, quality: "best" });
    const recognized = await worker.recognize(input.toPNG());
    const text = (recognized.data.text || "").replace(/\s+/g, " ").trim();
    slots.push({ text, confidence: recognized.data.confidence });
  }
  return slots;
}

function resetOfferCache() {
  lastFingerprint = "";
  lastResult = null;
  missedFrame = false;
}

async function readOfferFromImage(image, catalog, nudge, options = {}) {
  const size = image.getSize();
  const bitmap = image.toBitmap();
  const dimensions = size.width + "x" + size.height;
  const previous = !options.force && lastResult?.dimensions === dimensions ? lastResult : null;
  const detectedFrame = cardFrames(bitmap, size.width, size.height, previous?.frame);
  const frame = stableFrame(previous?.frame, detectedFrame);
  if (!frame) {
    // Hover may temporarily break the rim detector. The native watcher
    // can still dismiss the entire offer during this short grace period.
    if (options.watching && previous && !missedFrame) {
      missedFrame = true;
      return { ...previous, retryFrame: true };
    }
    resetOfferCache();
    return emptyOffer(null);
  }
  missedFrame = false;
  const reuse = previous && frame === previous.frame ? previous : null;
  // Hash and reread the same crops that produced the cached names.
  let regions = reuse?.regions || frame.regions;
  let hashes = titleHashes(bitmap, size.width, regions);
  const changed = changedSlots(hashes, reuse?.hashes, reuse?.slots, options.mask);
  if (!changed.length && fingerprintsMatch(lastFingerprint, hashes.join(":"))) {
    return { ...reuse, unchanged: true, retryTitles: false };
  }
  const worker = await getWorker();
  const readings = reuse ? reuse.readings.slice() : [];
  const fresh = await scanRegions(worker, image, changed.map(i=>regions[i]));
  changed.forEach((index,i)=>{ readings[index] = fresh[i]; });
  let detected = resolveScan(readings, catalog);
  if (!detected.confident && !reuse) {
    const compactRegions = titleRegions(nudge, regions.length).map(r =>
      scaleRegion({ ...r, y: r.y - 87, height: 36 }, size.width, size.height));
    const fallback = await scanRegions(worker, image, compactRegions);
    const compact = resolveScan(fallback, catalog);
    if (compact.confident) {
      regions = compactRegions;
      hashes = titleHashes(bitmap, size.width, regions);
      detected = compact;
      readings.splice(0, readings.length, ...fallback);
    }
  }
  const fingerprint = hashes.join(":");
  // Both layouts have equal title crops on one row. The helper works
  // in client pixels, while the capture may have been downscaled.
  const watchRegions = regions.map(r => ({
    x: r.x / size.width, y: r.y / size.height,
    width: r.width / size.width, height: r.height / size.height,
  }));
  // A native change can arrive before desktop capture sees the new title.
  const retryTitles = slotsStillMatchMask(detected.slots, reuse?.slots, options.mask);
  const result = {
    dimensions, regions, hashes, readings, watchRegions, retryTitles,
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
  return slots.some((slot, i) => (mask & (1 << i)) && slot.augmentId &&
    slot.augmentId === previous?.[i]?.augmentId);
}

async function readOfferFromScreen(catalog, nudge, bounds, mask = 0, watching = false) {
  const image = await captureGame(bounds);
  return readOfferFromImage(image, catalog, nudge, {mask, watching});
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
  getWorker,
  warmWorker,
  resetOfferCache,
};
