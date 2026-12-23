"use strict";
const fs=require("fs");
const path=require("path");
const {execFile}=require("child_process");
const {promisify}=require("util");

// Keep the running build and profile untouched until the candidate renders.
async function probe(file,root,run=promisify(execFile)){
  const dir=fs.mkdtempSync(path.join(root,"preview-"));
  const image=path.join(dir,"ready.png");
  try {
  await run(file,["--sim-desktop","overlay","--screenshot",image],{
    env:{...process.env,MAYHEM_USER_DATA:dir},timeout:90000,windowsHide:true
  });
  if(!fs.existsSync(image)||fs.statSync(image).size<10000)throw Error("No usable preview");
  return true;
  } finally {
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:2});
  }
}

// Only the original executable can restart itself. No executable path
// comes from the candidate or the command line.
function marker(root,token){
  if(!/^[a-f0-9]{32}$/.test(token))throw Error("Invalid startup token");
  return path.join(root,"ready-"+token);
}
function confirm(root,token){
  fs.writeFileSync(marker(root,token),"ok");
}
async function watch(root,token,recover,delay=90000){
  const signal=marker(root,token);
  const deadline=Date.now()+delay;
  while(!fs.existsSync(signal)&&Date.now()<deadline)await new Promise(r=>setTimeout(r,1000));
  if(fs.existsSync(signal)){fs.unlinkSync(signal);return true}
  await recover();
  return false;
}
function launch(exe,args){
  return new Promise((resolve,reject)=>{
    const child=require("child_process").spawn(exe,args,{detached:true,windowsHide:true,stdio:"ignore"});
    child.once("error",reject);
    child.once("spawn",()=>{child.unref();resolve()});
  });
}
module.exports={probe,watch,confirm,launch};