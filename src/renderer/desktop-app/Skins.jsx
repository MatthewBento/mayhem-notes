import { useEffect, useState, useRef } from "react";
import { ArrowLeft, Images, Maximize2, Search, X } from "lucide-react";
import { catalog } from "./catalog.mjs";

function Photo({ src, fallback, label = "", lazy = false, onFallback }) {
  const [failed, setFailed] = useState([]);
  const url = [src, fallback].find(path => path && !failed.includes(path));
  if (!url) return <span className="art-missing">{label ? "Preview unavailable" : "◇"}</span>;
  return <img src={url} alt={label} loading={lazy ? "lazy" : "eager"} decoding="async"
    onError={() => { setFailed(list => [...list, url]); onFallback?.(); }} />;
}

function Showcase({ skins }) {
  const [expanded, setExpanded] = useState(false);
  const [index, select] = useState(0);
  const [variant, setVariant] = useState(null);
  const [portrait, setPortrait] = useState(false);
  const dialog = useRef(null);
  const top = useRef(null);
  const skin = skins[index];
  const variants = [null, ...skin.chromas];

  return <>
    <div className="art-stage" ref={top}>
      <button className="art-splash" aria-label={"Enlarge " + skin.name} onClick={() => { setExpanded(true); dialog.current.showModal(); }}>
        <Photo key={skin.id} src={skin.splash} fallback={skin.centered || skin.tile} label={skin.name} />
        <Maximize2 size={18} />
        <span><small>{skin.legacy ? "Legacy · " : ""}Splash art</small>{skin.name}</span>
      </button>
      <div className="art-model">
        <Photo key={variant?.id || skin.id} src={variant ? variant.image : skin.model} fallback={variant ? "" : skin.portrait}
          onFallback={() => { if (!variant) setPortrait(true); }} label={variant?.name || skin.name} />
        <small>{variant?.name || (portrait || !skin.model ? "Loading screen art" : "Original model")}</small>
      </div>
    </div>
    <dialog ref={dialog} aria-label={skin.name} className="art-dialog" onClose={() => setExpanded(false)} onClick={() => dialog.current.close()}>
      {expanded && <Photo key={skin.id} src={skin.splash} fallback={skin.centered || skin.tile} label={skin.name} />}
      <button aria-label="Close splash art"><X /></button>
    </dialog>
    <section key={skin.id} className="art-swatches" aria-label="Chromas">
      <strong>{skin.chromas.length ? "Chromas · " + skin.chromas.length : "No chromas listed"}</strong>
      {skin.chromas.length > 0 && variants.map(c => {
        const label = c?.name || "Original model";
        const [a,b] = c?.colors || [];
        return <button key={c?.id || "original"} title={label} aria-label={label}
          aria-pressed={variant === c} onClick={() => setVariant(c)}
          style={{background: b ? "linear-gradient(135deg,"+a+" 50%,"+b+" 50%)" : a || "var(--raised)"}}>
          {!c && "↺"}
        </button>;
      })}
    </section>
    <div className="art-grid skin-grid">
      {skins.map((s,i) => <button key={s.id} aria-pressed={index === i} onClick={() => {
        select(i);
        setVariant(null);
        if (index !== i) setPortrait(false);
        top.current.scrollIntoView({block:"nearest"});
      }}>
        <Photo src={s.tile} fallback={s.centered} lazy />
        <strong>{s.name}</strong>
        <small>{s.chromas.length ? s.chromas.length + (s.chromas.length === 1 ? " chroma" : " chromas") : "Original only"}</small>
      </button>)}
    </div>
  </>;
}

const normalize = value => value.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");

export default function Skins() {
  const [champion, setChampion] = useState(null);
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState(null);
  const [retry, setRetry] = useState(0);
  const id = champion?.id || 0;
  const heading = useRef(null);
  const scroll = useRef(0);
  useEffect(() => {
    const controller = new AbortController();
    catalog(id, controller.signal).then(data => {
      if (!controller.signal.aborted) setRows(data);
    }).catch(() => {
      if (!controller.signal.aborted) setRows([]);
    });
    return () => controller.abort();
  }, [id, retry]);

  useEffect(() => {
    if (rows && !id) heading.current.closest("main").scrollTop = scroll.current;
  }, [rows, id]);

  function navigate(next) {
    const main = heading.current.closest("main");
    if (next) scroll.current = main.scrollTop;
    main.scrollTop = 0;
    setRows(null);
    setChampion(next);
  }

  const matches = rows?.filter(c => normalize(c.name).includes(normalize(query)));
  return <section className="art-page">
    <header ref={heading}>
      <div className="page-heading">
        {champion ? <button className="art-back" onClick={() => navigate(null)} aria-label="All champions"><ArrowLeft size={19} /></button> : <Images />}
        <div>
          <h1>{champion?.name || "Skins"}</h1>
          <small>{rows?.length ? champion ? rows.length + " skins · " + rows.reduce((sum,s) => sum + s.chromas.length,0) + " chromas"
            : matches.length + " champions" : "Champion collection"}</small>
        </div>
      </div>
      {!champion && <label><Search size={17} />
        <input type="search" aria-label="Search champions" placeholder="Search champions" value={query}
          onChange={e => {scroll.current = 0;setQuery(e.target.value);}} />
      </label>}
    </header>
    {!rows ? <p role="status">Loading {champion ? "skins" : "champions"}…</p> :
      !rows.length ? <p role="alert">Couldn’t load the collection. <button className="btn-ghost"
        onClick={() => {setRows(null);setRetry(v => v+1);}}>Retry</button></p> :
      champion ? <Showcase skins={rows} /> :
      matches.length ? <div className="art-grid">
        {matches.map(c => <button key={c.id} onClick={() => navigate(c)}>
          <Photo src={c.icon} lazy /><strong>{c.name}</strong>
        </button>)}
      </div> : <p>No champions match that search.</p>}
    <footer>Artwork © Riot Games · Data via CommunityDragon</footer>
  </section>;
}
