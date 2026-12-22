const test = require("node:test");
const assert = require("node:assert/strict");
const { findSkillAnchor } = require("../src/shared/skillAnchor");
const { hudSlot, stageLayout } = require("../src/shared/hud");
test("gold level-up chevrons align all four skill slots from a cropped HUD", () => {
  const width = 1277, height = 701, top = 560;
  const pixels = Buffer.alloc(width * (height-top) * 4);
  for (const x of [537,571,606]) {
    for(let dx=-8; dx<=8; dx++) for(let dy=-1; dy<=1; dy++) {
      const i = ((629 + Math.abs(dx) + dy - top)*width + x + dx)*4;
      pixels.set([35,145,175,255],i);
    }
  }
  const anchor = findSkillAnchor(pixels,width,height,top);
  assert.ok(anchor);
  const stage = stageLayout(width,height);
  for (const [i,key] of Array.from("QWER").entries()) {
    const slot = hudSlot(key,{anchor});
    assert.ok(Math.abs(stage.x + (slot.x+slot.size/2)*stage.scale - (537+i*34.5)) < 3);
    assert.ok(Math.abs(stage.y + (slot.y+slot.size/2)*stage.scale - 663) < 3);
  }
});

test("no false anchor on a blank HUD, manual offsets still work", () => {
  assert.equal(findSkillAnchor(Buffer.alloc(720*144*4),720,720,576),null);
  const anchor = {q:-150,bottom:70,stride:50};
  assert.equal(hudSlot("W",{anchor,nudge:{x:4}}).x - hudSlot("W",{anchor}).x,4);
});
