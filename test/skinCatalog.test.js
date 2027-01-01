const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const api = import("../src/renderer/desktop-app/catalog.mjs");
const css = readFileSync(require.resolve("../src/renderer/desktop-app/skins.css"), "utf8");

test("skin preview height stays independent of model and portrait dimensions", () => {
  assert.match(css, /\.art-stage \.art-splash\s*\{[^}]*width: 100%;[^}]*aspect-ratio: 16\/9/);
  assert.match(css, /\.art-model\s*\{[^}]*contain: size/);
  assert.match(css, /@container workspace[^{}]*\{[^@]*\.art-model\s*\{[^}]*height: 190px/);
});

test("the full portrait fits in the grid row above the caption", () => {
  assert.match(css, /\.art-model\s*\{[^}]*grid-template-rows: minmax\(0,1fr\) auto/);
  assert.match(css, /\.art-preview\s*\{[^}]*position: relative/);
  const image = css.match(/\.art-preview img[^{]*\{([^}]*)\}/)[1];
  assert.match(image, /position: absolute/);
  assert.match(image, /width: 100%;\s*height: 100%/);
  assert.match(image, /object-fit: contain/);
});

test("Ashen Lord uses its loading screen first and keeps the model as backup", async () => {
  const { collection, previewOptions } = await api;
  const dir = "/lol-game-data/assets/ASSETS/Characters/AurelionSol/Skins/Skin01/Images/";
  const [skin] = collection({ skins: [{
    id: 136001, name: "Ashen Lord Aurelion Sol", splashPath: dir + "Splash.jpg",
    loadScreenPath: dir + "Loading.jpg", tilePath: dir + "Tile.jpg"
  }] });
  assert.ok(skin.portrait.endsWith("/skin01/images/loading.jpg"));
  assert.ok(skin.model);
  const portrait = { src: skin.portrait, caption: "Loading screen art" };
  const model = { src: skin.model, caption: "Original model" };
  assert.deepEqual(previewOptions(skin), [portrait, model]);
  const variant = { image: "ruby.png", name: "Ruby" };
  const withChromas = { ...skin, chromas: [variant] };
  assert.deepEqual(previewOptions(withChromas), [model, portrait]);
  assert.deepEqual(previewOptions(withChromas, variant), [{ src: "ruby.png", caption: "Ruby" }]);
});

test("empty and overflowing chroma rows reserve the same space above skin cards", () => {
  const row = css.match(/\.art-page \.art-swatches\s*\{([^}]*)\}/)[1];
  assert.match(row, /height: 42px/);
  assert.match(row, /overflow-x: auto/);
  assert.doesNotMatch(row, /flex-wrap: wrap/);
  assert.match(css, /\.art-swatches button\s*\{[^}]*flex: none/);
});

test("skins roster excludes placeholder and alternate-mode copies", async () => {
  const { roster } = await api;
  const rows = roster([{ id: 60001, name: "Annie" }, { id: -1, name: "None" },
    { id: 103, name: "Ahri" }, { id: 266, name: "Aatrox" }]);
  assert.deepEqual(rows.map(c => c.name), ["Aatrox", "Ahri"]);
});

test("skins preserve splash and chroma artwork without using arbitrary URLs", async () => {
  const { collection, asset } = await api;
  const dir = "/lol-game-data/assets/ASSETS/Characters/Ahri/Skins/";
  const [base, skin] = collection({ name: "Ahri", skins: [
    { id: 103000, isBase: true, loadScreenPath: dir+"Base/Portrait.jpg" },
    { id: 103001, splashPath: dir+"Skin01/Images/center.jpg",
      uncenteredSplashPath: dir+"Skin01/Images/full.jpg",
      chromas: [{ id: 103052, chromaPath: dir+"Skin52/Preview.png", colors: ["#2040ff","bad"] }] }
  ] });
  assert.equal(base.name,"Classic Ahri");
  assert.deepEqual(base.chromas,[]);
  assert.ok(base.portrait.endsWith("/base/portrait.jpg"));
  assert.ok(skin.splash.endsWith("/images/full.jpg"));
  assert.ok(skin.model.endsWith("/skin01/chromapreview.chromaassetmigration.png"));
  assert.ok(skin.chromas[0].image.endsWith("/skin52/preview.png"));
  assert.deepEqual(skin.chromas[0].colors,["#2040ff"]);
  assert.equal(asset("https://example.org/img"),"");
  assert.equal(asset(dir+"../other"),"");
});

test("skin catalog fetches only requested metadata and caches successful results",async t=>{
  const { catalog } = await api;
  const get = t.mock.method(globalThis,"fetch",async () => ({
    ok: true, json: async () => ({ skins: [{ id: 1000, name: "Annie" }] })
  }));
  const signal = new AbortController().signal;
  const first = await catalog(1,signal);
  assert.equal(await catalog(1,signal),first);
  assert.equal(get.mock.callCount(),1);
  assert.match(get.mock.calls[0].arguments[0],/champions\/1.json$/);
});
