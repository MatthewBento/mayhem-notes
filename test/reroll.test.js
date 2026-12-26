"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {stableFrame,titleHashes,changedSlots} = require("../src/shared/offerDetect");
const {createRequire} = require("node:module");
const {readFileSync} = require("node:fs");
const {runInNewContext} = require("node:vm");
const {cardFrames} = require("../src/shared/cardFrames");
const {titleRegions} = require("../src/shared/layout");

function offerFixture(compact = false) {
  const file = require.resolve("../src/main/ocr");
  const localRequire = createRequire(file);
  const context = {
    module: {},
    require: id => id === "electron" ? {} : localRequire(id),
    worker: { recognize: async text => ({data:{text, confidence:99}}) },
  };
  runInNewContext(readFileSync(file, "utf8") + "\nworkerPromise = Promise.resolve(worker);", context);
  const width = 1920, height = 1080;
  const pixels = Buffer.alloc(width * height * 4);
  function rims(count, shift = 0) {
    pixels.fill(0, 101*width*4, 102*width*4);
    for (const [i,x] of [570,846,1122].entries()) {
      const start = (101*width+x+shift)*4;
      if (i < count) pixels.fill(255, start, start+230*4);
    }
  }
  rims(3);
  const regions = compact ? titleRegions().map(r=>({...r,y:r.y-87,height:36}))
    : cardFrames(pixels,width,height).regions;
  const names = ["Earthwake","Tap Dancer","Mystic Punch","Firebrand"];
  const catalog = names.map(name=>({name,nameKey:name.toLowerCase().replace(" ",""),augmentId:name}));
  const titles = names.slice(0,3);
  const image = {
    getSize: () => ({width,height}),
    toBitmap: () => pixels,
    crop(rect) {
      const slot = regions.findIndex(r=>r.x===rect.x && r.y===rect.y);
      return {resize:()=>({toPNG:()=>titles[slot] || ""})};
    },
  };
  function replace(index, name) {
    titles[index] = name;
    const {x,y} = regions[index];
    const start = ((y+1)*width+x+2)*4;
    pixels.fill(name ? 255 : 0,start,start+4);
  }
  const read = (mask=0)=>context.module.exports.readOfferFromImage(image,catalog,{}, {mask,watching:true});
  return {read,rims,replace};
}

test("compact titles refresh on a reroll even without a native change event",async()=>{
  const {read,replace} = offerFixture(true);
  assert.equal((await read()).slots[1].name,"Tap Dancer");
  replace(1,"Firebrand");
  assert.equal((await read()).slots[1].name,"Firebrand");
  assert.equal((await read()).unchanged,true);
  assert.equal((await read(7)).slots[1].name,"Firebrand");
});

test("unrelated bright borders cannot retain a dismissed offer",async()=>{
  const {read,rims} = offerFixture();
  assert.equal((await read()).confident,true);
  rims(2,100);
  assert.equal((await read()).retryFrame,true);
  assert.equal((await read()).present,false);
});

test("two matching rims sustain an existing offer through a reroll but cannot start one",async()=>{
  const {read,rims,replace} = offerFixture();
  rims(2);
  assert.equal((await read()).present,false);
  rims(3);
  assert.equal((await read()).confident,true);
  rims(2);
  replace(2,"");
  assert.equal((await read(4)).slots[2].name,"");
  replace(2,"Firebrand");
  assert.equal((await read()).slots[2].name,"Firebrand");
  rims(0);
  assert.equal((await read()).retryFrame,true);
  assert.equal((await read()).present,false);
});

test("hover motion keeps the offer layout until dismissal or a layout change",()=>{
  const original = {center:.5,pitch:.2,top:.16};
  for(const offset of [.002,-.005,.01,-.014]){
    assert.equal(stableFrame(original,{center:.5+offset,pitch:.2-offset,top:.16+offset}),original);
  }
  assert.equal(stableFrame(original,null),null);
  const resized = {...original,pitch:.13};
  assert.equal(stableFrame(original,resized),resized);
});

test("only changed or unresolved titles need OCR, even between old sample points",()=>{
  const regions=[0,1,2].map(i=>({x:i*90,y:0,width:90,height:20}));
  const pixels=Buffer.alloc(270*20*4,20);
  const slots=[1,2,3].map(augmentId=>({augmentId}));
  const first=titleHashes(pixels,270,regions);
  pixels.fill(70);
  assert.deepEqual(changedSlots(titleHashes(pixels,270,regions),first,slots),[]);
  pixels.fill(249,(270+93)*4,(270+96)*4);
  const second=titleHashes(pixels,270,regions);
  assert.deepEqual(changedSlots(second,first,slots),[1]);
  assert.deepEqual(changedSlots(second,first,slots,5),[0,1,2]);
  slots[1].augmentId="";
  assert.deepEqual(changedSlots(second,second,slots),[1]);
});
