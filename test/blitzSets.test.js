"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("fs"),path=require("path"),os=require("os");
const {removeBlitzSets}=require("../src/main/lcuWriter");
test("Blitz cleanup backs up file and account sets, preserving Blitzcrank and unrelated sets",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"mn-sets-"));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const dir=path.join(root,"Config","Global","Recommended");
  fs.mkdirSync(dir,{recursive:true});
  const saved={title:"Blitz: AD Corki",uid:"a"};
  const keep={title:"AP Blitzcrank",uid:"b"};
  fs.writeFileSync(path.join(dir,"one.json"),JSON.stringify(saved));
  fs.writeFileSync(path.join(dir,"blitz.json"),JSON.stringify(keep));
  fs.writeFileSync(path.join(dir,"broken.json"),"{");
  let sets=[keep,{title:"my BLITZ build",uid:"c"}],writes=0;
  const request=async(method,url,body)=>{
    if(url.includes("current-summoner")) return {summonerId:1,accountId:2};
    if(method==="PUT"){writes++;sets=body.itemSets;}
    return {itemSets:sets};
  };
  const opts={clientDir:root,userDataDir:root};
  const result=await removeBlitzSets(request,opts);
  assert.equal(result.removed,2);
  assert.deepEqual(sets,[keep]);
  assert.deepEqual(fs.readdirSync(dir).sort(),["blitz.json","broken.json"]);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(result.backup,"Global","Recommended","one.json"))),saved);
  assert.equal(JSON.parse(fs.readFileSync(path.join(result.backup,"ItemSets.json"))).itemSets.length,2);
  assert.equal((await removeBlitzSets(request,opts)).removed,0);
  assert.equal(writes,1);
});
