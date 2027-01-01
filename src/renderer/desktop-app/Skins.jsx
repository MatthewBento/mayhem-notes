import { useEffect, useState, useRef } from "react";
import { ArrowLeft, Images, Maximize2, Search, X } from "lucide-react";
import { catalog, filterOwned, previewOptions } from "./catalog.mjs";

function Photo({ src, fallback, label = "", lazy = false, previews }) {
  const [failed, setFailed] = useState([]);
  const options = previews || [{ src }, { src: fallback }];
  const current = options.find(option => option.src && !failed.includes(option.src));
  const url = current?.src;
  const image = url ? <img src={url} alt={label} loading={lazy ? "lazy" : "eager"} decoding="async"
    onError={() => setFailed(list => [...list, url])} />
    : <span className="art-missing">{label ? "Preview unavailable" : "◇"}</span>;
  if (!previews) return image;
  return <div className="art-model">
    <div className="art-preview">{image}</div>
    <small>{current?.caption || label}</small>
  </div>;
}

function Showcase({ skins }) {
  const [expanded, setExpanded] = useState(false);
  const [index, select] = useState(0);
  const [variant, setVariant] = useState(null);
  const dialog = useRef(null);
  const top = useRef(null);
  const closeTimer = useRef(null);
  const [closing, setClosing] = useState(false);
  useEffect(() => () => clearTimeout(closeTimer.current), []);
  const openDialog = () => {
    clearTimeout(closeTimer.current);
    setClosing(false);
    setExpanded(true);
    dialog.current.showModal();
  };
  // Play the close animation first, then actually close the dialog.
  const closeDialog = () => {
    const el = dialog.current;
    if (!el || !el.open || closing) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) { el.close(); return; }
    setClosing(true);
    closeTimer.current = setTimeout(() => {
      el.close();
      setClosing(false);
    }, 200);
  };
  const skin = skins[index];
  const variants = [null, ...skin.chromas];

  return <>
    <div className="art-stage" ref={top}>
      <button className="art-splash" aria-label={"Enlarge " + skin.name} onClick={openDialog}>
        <Photo key={skin.id} src={skin.splash} fallback={skin.centered || skin.tile} label={skin.name} />
        <Maximize2 size={18} />
        <span><small>{skin.legacy ? "Legacy · " : ""}Splash art</small>{skin.name}</span>
      </button>
      <Photo key={variant?.id || skin.id} previews={previewOptions(skin, variant)} label={variant?.name || skin.name} />
    </div>
    <dialog
      ref={dialog}
      aria-label={skin.name}
      className={closing ? "art-dialog is-closing" : "art-dialog"}
      onClose={() => { setExpanded(false); setClosing(false); }}
      onCancel={(event) => { event.preventDefault(); closeDialog(); }}
      onClick={closeDialog}
    >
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

const notices = {
  disconnected: "Connect to League and sign in to see owned skins.",
  loading: "Checking your League account and skins…",
  unverified: "Couldn’t verify your account. Sign in to League and retry.",
  unavailable: "Couldn’t read your skin collection from League.",
};

export default function Skins({ connected }) {
  const [champion, setChampion] = useState(null);
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState(null);
  const [retry, setRetry] = useState(0);
  const id = champion?.id || 0;
  const heading = useRef(null);
  const scroll = useRef(0);
  const [ownedOnly, setOwnedOnly] = useState(false);
  const [inventory, setInventory] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!connected || !ownedOnly) {
      setInventory(null);
      return;
    }
    let cancelled = false;
    let timer;
    async function refresh() {
      try {
        const result = await window.mayhem.fetchOwnedSkins();
        if (cancelled) return;
        setInventory(result);
        if (result.status === "ready") timer = setTimeout(refresh, 15000);
      } catch {
        if (!cancelled) setInventory({ status: "unavailable" });
      }
    }
    refresh();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [connected, ownedOnly, attempt]);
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

  const status = !connected ? "disconnected" : ownedOnly ? inventory?.status || "loading" : null;
  const visible = ownedOnly && status !== "ready" ? [] : filterOwned(rows, id, ownedOnly ? inventory?.ids : null);
  const matches = visible?.filter(c => normalize(c.name).includes(normalize(query)));
  return <section className="art-page">
    <header ref={heading}>
      <div className="page-heading">
        {champion ? <button className="art-back" onClick={() => navigate(null)} aria-label="All champions"><ArrowLeft size={19} /></button> : <Images />}
        <div>
          <h1>{champion?.name || "Skins"}</h1>
          <small>{rows?.length && (!ownedOnly || status === "ready") ? champion ? visible.length + " skins · " + visible.reduce((sum,s) => sum + s.chromas.length,0) + " chromas"
            : matches.length + " champions" : "Champion collection"}</small>
        </div>
      </div>
      <label className="art-owned">
        <input type="checkbox" checked={ownedOnly} disabled={!connected && !ownedOnly}
          onChange={e => { scroll.current = 0; setOwnedOnly(e.target.checked); }} />
        Show owned skins
      </label>
      {!champion && <label><Search size={17} />
        <input type="search" aria-label="Search champions" placeholder="Search champions" value={query}
          onChange={e => {scroll.current = 0;setQuery(e.target.value);}} />
      </label>}
    </header>
    {notices[status] && <p role="status">{notices[status]}{" "}
      {connected && ownedOnly && status !== "loading" && <button className="btn-ghost"
        onClick={() => {setInventory(null); setAttempt(v => v + 1);}}>Retry</button>}
    </p>}
    {ownedOnly && status !== "ready" ? null :
      !rows ? <p role="status">Loading {champion ? "skins" : "champions"}…</p> :
      !rows.length ? <p role="alert">Couldn’t load the collection. <button className="btn-ghost"
        onClick={() => {setRows(null);setRetry(v => v+1);}}>Retry</button></p> :
      !visible.length ? <p role="status">{champion ? "No owned skins for " + champion.name + "." : "No owned skins found in this catalog."}</p> :
      champion ? <Showcase key={ownedOnly ? visible.map(s => s.id).join(",") : "all"} skins={visible} /> :
      matches.length ? <div className="art-grid">
        {matches.map(c => <button key={c.id} onClick={() => navigate(c)}>
          <Photo src={c.icon} lazy /><strong>{c.name}</strong>
        </button>)}
      </div> : <p>No champions match that search.</p>}
    <footer>Artwork © Riot Games · Data via CommunityDragon</footer>
  </section>;
}
