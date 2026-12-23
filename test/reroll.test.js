"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {stableFrame,titleHashes,changedSlots} = require("../src/shared/offerDetect");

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
