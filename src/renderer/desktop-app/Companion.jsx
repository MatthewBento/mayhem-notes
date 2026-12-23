import React,{useState} from "react";
import hud from "../../shared/hud.js";

const button={background:"#1d354a",border:"1px solid #47627c",borderRadius:7,padding:"3px 10px",cursor:"pointer",color:"#fcd786"};
const box={background:"#101e2d",border:"1px solid #294058",padding:16,borderRadius:12,margin:"12px 0",fontSize:13,lineHeight:1.7,color:"#c6d9ee"};
export default function Companion({state,mode,settings={},persist}){
  const [step,setStep]=useState(0);
  const [status,setStatus]=useState("");
  const coach=state?.coach;
  if(!coach)return null;
  const m=coach.metrics;
  if(mode==="history")return <details style={box} open><summary>Personal results · last 40 matches</summary>
    <div style={{maxHeight:180,overflow:"auto"}}>{coach.rates.length?coach.rates.map(r=><div key={r.label}>{r.label} · {Math.round(r.wins/r.games*100)}% · {r.wins}/{r.games} wins</div>):"Waiting for completed games with known results."}</div>
    <small>Sorted by win rate adjusted for small samples. Results show associations, not cause.</small></details>;
  if(mode==="live"){
    const lines=[...coach.team,...coach.quests,...coach.counters,...coach.shop,
      ...(state.visible?state.notes.filter(n=>n.context).map(n=>n.name+" · "+n.base+" → "+n.grade+" · "+n.context):[])];
    if(coach.reroll&&state.visible)lines.push("All three grades are C or lower. A reroll may help if you have one left.");
    return lines.length?<details style={{...box,margin:"8px 24px"}} open><summary>Match notes · {m.patch}{m.stale?" · older patch":m.offline?" · offline":""}</summary>
      <div style={{maxHeight:114,overflow:"auto"}}>{lines.map((s,i)=><div key={i}>{s}</div>)}</div></details>:null;
  }
  const a=settings.appearance||state.appearance||{};
  const key=step?"hudNudge":"nudge";
  const n=settings[key]||{x:0,y:0};
  const change=patch=>persist({appearance:{...a,...patch}});
  return <section style={box}>
    <div style={{display:"flex",justifyContent:"space-between",flexWrap:"wrap"}}>
      <b>Calibration · {step?"2 / 2   Skill highlight":"1 / 2   Augment notes"}</b>
      <button style={button} onClick={()=>setStep(1-step)}>{step?"Back to augments":"Next · skills"}</button>
    </div>
    <svg viewBox={step?"700 895 520 185":"390 0 1140 330"} style={{width:"100%",height:185,background:"#081422",margin:"10px 0"}}>
      {step?Array.from("QWER",k=>{
        const slot=hud.hudSlot(k,{...state.hud,nudge:{x:0,y:0}});
        return <g key={k} transform={"translate("+slot.x+" "+slot.y+")"}>
          <rect width={slot.size} height={slot.size} fill="#214464"/><text x="9" y="23" fill="white">{k}</text>
          {k==="Q"&&<rect width={slot.size} height={slot.size} x={n.x} y={n.y} stroke="#ffda75" strokeWidth="3" fill="none"/>}
        </g>
      }):["Infernal Conduit","Deft","Ice Cold"].map((s,i)=><g key={s} transform={"translate("+(490+i*330)+" 135)"}>
        <rect width="280" height="185" rx="15" fill="#09292b" stroke="#a59673" strokeWidth="5"/>
        <text x="140" y="105" textAnchor="middle" fill="white" fontSize="22">{s}</text>
        <g transform={"translate("+n.x+" "+(n.y-70)+")"} opacity={(a.opacity||100)/100}>
          <rect width="280" height={a.compact?45:56} fill="#172435" stroke={a.accent||"#ffda75"} strokeWidth="3" rx="6"/>
          <text x="14" y="29" fontSize={a.size||14} fill="white">{["S+","B","C"][i]} · {s}</text>
        </g></g>)}
    </svg>
    <div style={{display:"flex",gap:16,flexWrap:"wrap"}}>
      {["x","y"].map(axis=><label key={axis}>{axis.toUpperCase()} {n[axis]} <input type="range" min="-100" max="100" value={n[axis]} onChange={e=>persist({[key]:{...n,[axis]:+e.target.value}})}/></label>)}
      <button style={button} onClick={()=>persist({[key]:{x:0,y:0}})}>Center</button>
    </div>
    {!step&&<div style={{display:"flex",gap:14,flexWrap:"wrap",marginTop:12}}>
      <label>Title size <input type="range" min="11" max="18" value={a.size||14} onChange={e=>change({size:+e.target.value})}/></label>
      <label>Opacity <input type="range" min="45" max="100" value={a.opacity||100} onChange={e=>change({opacity:+e.target.value})}/></label>
      <label>Accent <input type="color" value={a.accent||"#ffda75"} onChange={e=>change({accent:e.target.value})}/></label>
      <label><input type="checkbox" checked={!!a.compact} onChange={e=>change({compact:e.target.checked})}/> Compact</label>
    </div>}
    <hr style={{margin:"14px 0",borderColor:"#294058"}}/>
    Patch {m.patch} · {m.source} {m.stale?" · Older patch":""} {m.offline?" · Offline fallback":""}
    <div>App CPU {m.cpu}% · {m.memory} MB · OCR {m.latency??"—"} ms · {m.scans} scans · {m.partial} incomplete · {m.errors} errors</div>
    <button style={button} onClick={async()=>setStatus(await window.mayhem.report())}>Save local report · Ctrl + Shift + F9</button> {status}
  </section>
}