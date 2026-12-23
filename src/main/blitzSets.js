"use strict";

const fs = require("fs");
const path = require("path");

function isBlitzSet(set) {
  return typeof set?.title === "string" && /\bblitz\b/i.test(set.title);
}

// Third-party Recommended files are independent of League's account item sets.
// Never follow directory junctions or take a filename from JSON or the renderer.
function collectBlitzFiles(clientDir) {
  if (!clientDir || !path.isAbsolute(clientDir)) throw Error("Open League to locate its item sets.");
  const config = path.join(clientDir,"Config");
  const directory = dir => fs.existsSync(dir) && fs.lstatSync(dir).isDirectory();
  if (!directory(config)) throw Error("League Config folder unavailable.");
  const roots = [path.join(config,"Global")];
  const champions = path.join(config,"Champions");
  if (directory(champions)) {
    for (const entry of fs.readdirSync(champions,{withFileTypes:true})) {
      if (entry.isDirectory()) roots.push(path.join(champions,entry.name));
    }
  }
  const matches = [];
  for (const root of roots) {
    const dir = path.join(root,"Recommended");
    if (!directory(root) || !directory(dir)) continue;
    for (const entry of fs.readdirSync(dir,{withFileTypes:true})) {
      if (!entry.isFile() || !/\.json$/i.test(entry.name)) continue;
      const file = path.join(dir,entry.name);
      const data = fs.readFileSync(file);
      let set;
      try { set = JSON.parse(data.toString("utf8").replace(/^\uFEFF/,"")); }
      catch { continue; }
      if (isBlitzSet(set)) matches.push({file,data,relative:path.relative(config,file)});
    }
  }
  return matches;
}

async function cleanBlitz(request, {clientDir,userDataDir,readSets,putSets}) {
  const files = collectBlitzFiles(clientDir);
  const current = await readSets(request);
  const kept = current.itemSets.filter(set=>!isBlitzSet(set));
  const removed = current.itemSets.length-kept.length + files.length;
  if (!removed) return {ok:true,removed,message:"No Blitz item sets found."};
  const root = path.join(userDataDir,"Blitz backups");
  fs.mkdirSync(root,{recursive:true});
  const backup = fs.mkdtempSync(path.join(root,Date.now()+"-"));
  if (current.itemSets.length!==kept.length)
    fs.writeFileSync(path.join(backup,"ItemSets.json"),JSON.stringify(current.raw));
  for (const entry of files) {
    const copy = path.join(backup,entry.relative);
    fs.mkdirSync(path.dirname(copy),{recursive:true});
    fs.writeFileSync(copy,entry.data,{flag:"wx"});
    if (!fs.readFileSync(copy).equals(entry.data)) throw Error("Backup verification failed.");
  }
  if (current.itemSets.length!==kept.length) {
    await putSets(request,current,kept);
    const saved = await readSets(request);
    if (saved.itemSets.some(isBlitzSet) || saved.itemSets.length!==kept.length ||
        kept.some(s=>!saved.itemSets.some(t=>s.uid===t.uid && s.title===t.title)))
      throw Error("League did not confirm item set cleanup. Backup: "+backup);
  }
  for (const entry of files) {
    if (!fs.lstatSync(entry.file).isFile() || !fs.readFileSync(entry.file).equals(entry.data))
      throw Error("An item set changed. Retry cleanup. Backup: "+backup);
    fs.unlinkSync(entry.file);
  }
  return {ok:true,removed,backup,message:"Removed "+removed+" Blitz set(s). Backup: "+backup};
}
module.exports = {collectBlitzFiles,cleanBlitz,isBlitzSet};
