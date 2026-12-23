import Companion from "./Companion.jsx";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Binoculars,
  Box,
  ChevronRight,
  Compass,
  History,
  Layers,
  Search,
  Settings,
} from "lucide-react";
import desktopStateApi from "../../shared/desktopState.js";
import liveGuideApi from "../../shared/liveGuide.js";
import searchBuilds from "../../shared/buildSearch.js";
import updatesApi from "../../shared/updates.js";
import localHistoryApi from "../../shared/localHistory.js";
import personalNotesApi from "../../shared/personalNotes.js";

const {
  MAX_NOTE_LENGTH,
  isKnownBuildMode,
  createPersonalNoteSession,
} = personalNotesApi;

const DDRAGON = "16.24.1";
const { createUiState, applyDesktopPayload } = desktopStateApi;
const { liveGuideModel, livePanels, playerCount, modePatchTimer, normalizeLiveView } = liveGuideApi;
const { updateBannerCopy } = updatesApi;
const { kdaLabel, resultLabel, winningAugmentSummary } = localHistoryApi;

function portraitUrl(championId) {
  if (!championId) return "";
  return `https://ddragon.leagueoflegends.com/cdn/${DDRAGON}/img/champion/${encodeURIComponent(championId)}.png`;
}

function splashUrl(championId) {
  if (!championId) return "";
  return `https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${encodeURIComponent(championId)}_0.jpg`;
}

function itemUrl(gameItemId) {
  if (!gameItemId) return "";
  return `https://ddragon.leagueoflegends.com/cdn/${DDRAGON}/img/item/${encodeURIComponent(gameItemId)}.png`;
}

function itemIcon(item) {
  if (item && item.icon) return item.icon;
  return itemUrl(item && (item.gameItemId || item.id));
}

function Icon({ src, name, className }) {
  const [failed, setFailed] = useState(!src);
  useEffect(() => setFailed(!src), [src]);
  if (failed) {
    return <div className={`portrait-fallback ${className || ""}`}>{(name || "?").slice(0, 1)}</div>;
  }
  return <img className={className} alt="" src={src} onError={() => setFailed(true)} />;
}

function Switch({ on, onToggle, label }) {
  return (
    <button
      type="button"
      className={`switch${on ? " on" : ""}`}
      role="switch"
      aria-checked={on ? "true" : "false"}
      aria-label={label}
      onClick={onToggle}
    >
      <span className="switch-knob" />
    </button>
  );
}

function youPlayer(roster) {
  const players = [...((roster && roster.blue) || []), ...((roster && roster.red) || [])];
  return players.find((player) => player.you) || null;
}

function teamBlocks(roster) {
  const you = youPlayer(roster);
  const yourSide = you && you.team === "red" ? "red" : "blue";
  const enemySide = yourSide === "blue" ? "red" : "blue";
  const blocks = [{ title: "Your Team", side: yourSide, players: roster[yourSide] || [] }];
  const enemies = roster[enemySide] || [];
  const champSelect = Boolean(roster && roster.champSelect);
  if (enemies.length && !(champSelect && roster.enemiesKnown === false)) {
    blocks.push({ title: "Enemy Team", side: enemySide, players: enemies });
  }
  return blocks;
}

function displayChampionName(build, you) {
  const fromBuild = (build && build.championName) || "";
  const fromYou = (you && you.championName) || "";
  if (fromBuild.includes(" ")) return fromBuild;
  if (fromYou.includes(" ")) return fromYou;
  return fromBuild || fromYou || "Live Game";
}

export default function App() {
  const [ui, setUi] = useState(() => createUiState());
  const [overlay, setOverlay] = useState(null);
  const [tab, setTab] = useState("live");
  const [query, setQuery] = useState("");
  const [shopStatus, setShopStatus] = useState("");
  const [importStatus, setImportStatus] = useState("");
  const [itemSetStatus, setItemSetStatus] = useState("");
  const [updateStatus, setUpdateStatus] = useState("");
  const [cards, setCards] = useState(["", "", ""]);
  const searchRef = useRef(null);
  const readyRef = useRef(false);

  useEffect(() => {
    const mayhem = window.mayhem;
    if (!mayhem) return undefined;
    const offDesktop = mayhem.onDesktop((payload) => {
      setUi((current) => {
        const next = applyDesktopPayload(current, payload);
        if (next.tabChanged || (!current.booted && next.tab)) setTab(next.tab);
        return next;
      });
    });
    const offState = mayhem.onState((state) => setOverlay(state));
    mayhem.desktopBoot();
    return () => {
      offDesktop?.();
      offState?.();
    };
  }, []);

  useEffect(() => {
    if (readyRef.current || !ui.booted) return;
    readyRef.current = true;
    const timer = setTimeout(() => window.mayhem?.desktopReady(), 400);
    return () => clearTimeout(timer);
  }, [ui.booted]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.ctrlKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setTab("builds");
        window.mayhem?.setDesktopTab("builds");
        setTimeout(() => searchRef.current?.focus(), 0);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const roster = ui.roster || { waiting: true };
  const build = ui.championBuild;
  const you = youPlayer(roster);
  const champName = displayChampionName(build, you);
  const champId = (build && build.championId) || (you && you.championId) || "";
  const model = useMemo(
    () => liveGuideModel({ build, roster, live: ui.liveGuide, liveFunBuilds: ui.liveFunBuilds }),
    [build, roster, ui.liveGuide, ui.liveFunBuilds],
  );
  const liveView = ui.liveView || "guide";

  function chooseLiveView(next) {
    const view = normalizeLiveView(next);
    setUi((current) => ({ ...current, liveView: view }));
  }

  const panels = livePanels(liveView);
  const count = playerCount(roster);
  const patch = ui.patch || roster.patch || "26.24";

  function openTab(next) {
    setTab(next);
    window.mayhem?.setDesktopTab(next);
  }

  async function persist(patchSettings) {
    await window.mayhem?.saveSettings(patchSettings);
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
            <path fill="currentColor" d="M3 27 7 5l9 11 9-11 4 22-6-4-1-8-6 7-6-7-1 8Z" />
          </svg>
          <div className="brand-name">
            MAYHEM
            <br />
            NOTES
          </div>
        </div>
        <nav className="nav">
          {[
            ["live", "Live Game", Binoculars],
            ["builds", "Fun Builds", Compass],
            ["history", "History", History],
            ["overlay", "Overlay", Layers],
            ["settings", "Settings", Settings],
          ].map(([id, label, IconCmp]) => (
            <button
              key={id}
              type="button"
              className={`nav-btn${tab === id ? " active" : ""}`}
              data-tab={id}
              onClick={() => openTab(id)}
            >
              <IconCmp size={16} strokeWidth={1.8} />
              {label}
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          <button
            type="button"
            className="credit"
            id="credit"
            onClick={() => window.mayhem?.openCredit("https://arammayhem.com/data/")}
          >
            arammayhem.com · Patch {patch}
          </button>
        </div>
      </aside>

      <main className={`main${tab === "builds" ? " main-fill" : ""}`}>
        <UpdateBanner
          update={ui.update}
          onInstall={async () => {
            const result = await window.mayhem?.installUpdate();
            setUpdateStatus(result?.message || "");
          }}
        />
        {tab === "live" && (
          <section>
            <header className="live-hero">
              {champId ? (
                <div className="live-hero-splash" style={{ backgroundImage: `url("${splashUrl(champId)}")` }} />
              ) : null}
              <div className="live-hero-fade" />
              <Icon src={portraitUrl(champId)} name={champName} className="portrait" />
              <div className="hero-copy">
                <h1 className="champ-title" id="live-champ-name">
                  {champName}
                </h1>
                <div className="champ-meta">
                  {roster.waiting
                    ? `Patch ${patch}`
                    : modePatchTimer(roster, patch) || `Patch ${patch}`}
                </div>
              </div>
              <div className="hero-actions">
                {roster.regionBadge ? <span className="champ-meta">{roster.regionBadge}</span> : null}
                <div className="seg" id="live-view-toggle">
                  <button
                    type="button"
                    className={`seg-btn${liveView === "guide" ? " active" : ""}`}
                    data-live-view="guide"
                    onClick={() => chooseLiveView("guide")}
                  >
                    Build Guide
                  </button>
                  <button
                    type="button"
                    className={`seg-btn${liveView === "players" ? " active" : ""}`}
                    data-live-view="players"
                    onClick={() => chooseLiveView("players")}
                  >
                    Players ({count})
                  </button>
                </div>
                {ui.importPlan?.canImport ? (
                  <button
                    type="button"
                    className="btn-gold"
                    onClick={async () => {
                      const result = await window.mayhem.importLoadout();
                      setImportStatus(result?.message || "");
                    }}
                  >
                    Import runes & spells
                  </button>
                ) : null}
                {build?.ok ? (
                  <button
                    type="button"
                    className="btn-gold"
                    onClick={async () => {
                      const result = await window.mayhem.addItemSet({
                        from: "live",
                        championId: build.championId,
                        buildSlug: build.selectedBuildSlug,
                      });
                      setShopStatus(result?.message || "");
                    }}
                  >
                    <Box size={15} />
                    Add Item Set
                  </button>
                ) : null}
              </div>
            </header>

            {shopStatus ? <p className="champ-meta" style={{ padding: "10px 24px 0" }}>{shopStatus}</p> : null}
            {importStatus ? <p className="champ-meta" style={{ padding: "10px 24px 0" }}>{importStatus}</p> : null}
            {roster.champSelect && ui.importPlan && !ui.importPlan.canImport && ui.importPlan.message ? (
              <p className="champ-meta" style={{ padding: "10px 24px 0" }}>{ui.importPlan.message}</p>
            ) : null}

            <Companion state={overlay} mode="live"/>
            <BenchStrip
              roster={roster}
              mode={ui.mode}
              options={ui.benchOptions || []}
            />

            {panels.showGuide && (
              <div id="live-guide">
                {roster.waiting && !build?.ok ? (
                  <div className="waiting">
                    Waiting for a League game — start a match or custom game and players will appear here
                  </div>
                ) : (
                  <GuideView
                    key={champId || champName || "guide"}
                    build={build}
                    model={model}
                    live={ui.liveGuide}
                    roster={roster}
                    synergy={ui.synergy}
                    takenAugments={ui.takenAugments}
                    counterTips={ui.counterTips}
                    mode={ui.mode}
                    championNumericId={Number(ui.champSelect?.championNumericId) || 0}
                  />
                )}
              </div>
            )}

            {panels.showPlayers && (
              <div id="live-players">
                {!roster.inGame || roster.waiting ? (
                  <div className="waiting">
                    {roster.message ||
                      "Waiting for a League game — start a match or custom game and players will appear here"}
                  </div>
                ) : (
                  <PlayersView roster={roster} />
                )}
              </div>
            )}
          </section>
        )}

        {tab === "history" && <><Companion state={overlay} mode="history"/><HistoryView matches={ui.matchHistory || []} /></>}

        {tab === "builds" && (
          <BuildsView
            funBuilds={ui.funBuilds}
            buildMode={ui.buildMode}
            selectedChampion={ui.selectedChampion}
            selectedAugment={ui.selectedAugment}
            query={query}
            setQuery={setQuery}
            searchRef={searchRef}
            patch={patch}
            onMode={(mode) => setUi((current) => ({ ...current, buildMode: mode }))}
            onChampion={(name) => setUi((current) => ({ ...current, selectedChampion: name }))}
            onAugment={(name) => setUi((current) => ({ ...current, selectedAugment: name }))}
          />
        )}

        {tab === "overlay" && (
          <OverlayView overlay={overlay} cards={cards} setCards={setCards} settings={ui.settings} persist={persist} />
        )}

        {tab === "settings" && (
          <SettingsView
            settings={ui.settings}
            connected={ui.clientConnected}
            persist={persist}
            itemSetStatus={itemSetStatus}
            setItemSetStatus={setItemSetStatus}
            update={ui.update}
            appVersion={ui.appVersion}
            updateStatus={updateStatus}
            setUpdateStatus={setUpdateStatus}
          />
        )}
      </main>
    </div>
  );
}

function UpdateBanner({ update, onInstall }) {
  const copy = updateBannerCopy(update);
  if (!copy) return null;
  return (
    <div className="update-banner">
      <div>
        <div className="update-title">{copy.title}</div>
        <div className="champ-meta">{copy.detail}</div>
      </div>
      {copy.action ? (
        <button type="button" className="btn-gold" onClick={onInstall}>
          {copy.action}
        </button>
      ) : null}
    </div>
  );
}

function shouldShowPersonalNote(roster, mode, championNumericId) {
  if (!roster || !roster.champSelect) return false;
  const id = Number(championNumericId) || 0;
  const buildMode = String((mode && mode.buildMode) || "").toLowerCase();
  return id > 0 && isKnownBuildMode(buildMode);
}

function PersonalChampionNote({ championNumericId, buildMode }) {
  const sessionRef = useRef(createPersonalNoteSession());
  const saveTimerRef = useRef(null);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const session = sessionRef.current;
    session.setContext(championNumericId, buildMode);
    const loadContext = session.snapshot();
    setLoading(true);
    setDraft("");
    let cancelled = false;
    window.mayhem
      ?.loadPersonalNote({ championId: championNumericId, buildMode })
      .then((result) => {
        if (cancelled || !session.matchesSnapshot(loadContext)) return;
        setDraft(typeof result?.text === "string" ? result.text : "");
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled && session.matchesSnapshot(loadContext)) {
          setDraft("");
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [championNumericId, buildMode]);

  function queueSave(nextText) {
    const session = sessionRef.current;
    const saveContext = session.snapshot();
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      window.mayhem
        ?.savePersonalNote({
          championId: saveContext.championId,
          buildMode: saveContext.buildMode,
          text: nextText,
        })
        .then((result) => {
          if (!session.matchesSnapshot(saveContext)) return;
          const saved = typeof result?.text === "string" ? result.text : "";
          setDraft(saved);
        })
        .catch(() => {});
    }, 350);
  }

  function flushSave(nextText) {
    const session = sessionRef.current;
    const saveContext = session.snapshot();
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    window.mayhem
      ?.savePersonalNote({
        championId: saveContext.championId,
        buildMode: saveContext.buildMode,
        text: nextText,
      })
      .then((result) => {
        if (!session.matchesSnapshot(saveContext)) return;
        const saved = typeof result?.text === "string" ? result.text : "";
        setDraft(saved);
      })
      .catch(() => {});
  }

  return (
    <article className="panel personal-note-panel">
      <div className="kicker">Your note</div>
      <p className="champ-meta" style={{ marginTop: 6 }}>
        One short reminder for this champion in this mode. Saved on this PC only.
      </p>
      <textarea
        className="personal-note-input"
        value={draft}
        maxLength={MAX_NOTE_LENGTH}
        placeholder={loading ? "Loading…" : "Add a short note for this champion and mode…"}
        aria-label="Personal champion note"
        onChange={(event) => {
          const next = event.target.value;
          setDraft(next);
          queueSave(next);
        }}
        onBlur={(event) => flushSave(event.target.value)}
      />
    </article>
  );
}

function GuideView({
  build,
  model,
  live,
  roster,
  synergy,
  takenAugments,
  counterTips,
  mode,
  championNumericId,
}) {
  const showPersonalNote = shouldShowPersonalNote(roster, mode, championNumericId);
  const personalNote = showPersonalNote ? (
    <PersonalChampionNote
      championNumericId={championNumericId}
      buildMode={String((mode && mode.buildMode) || "").toLowerCase()}
    />
  ) : null;

  if (!build || !build.ok) {
    if (!showPersonalNote) {
      return <div className="waiting">{build?.message || "No verified build is listed for this champion yet."}</div>;
    }
    return (
      <div className="guide-layout">
        <div className="waiting">{build?.message || "No verified build is listed for this champion yet."}</div>
        <aside className="guide-aside">{personalNote}</aside>
      </div>
    );
  }
  const tips = counterTips || [];
  const tipTitle = `${(build.buildName || build.title || "Build").toUpperCase()} ${build.championName || ""} TIP`.trim();
  return (
    <>
      <div className="build-pills">
        {(model.builds || []).map((choice) => (
          <button
            key={choice.slug}
            type="button"
            className={`build-pill${choice.slug === build.selectedBuildSlug ? " active" : ""}`}
            onClick={() => window.mayhem.selectBuild({ buildSlug: choice.slug, skillId: build.selectedSkillId })}
          >
            {choice.name}
          </button>
        ))}
      </div>
      <div className="guide-layout">
        <div>
          <article className="panel">
            {model.funActive ? (
              <>
                <div className="kicker">{tipTitle}</div>
                <p style={{ margin: "8px 0 0", color: "#d5dbe3", lineHeight: 1.5 }}>
                  {build.whyItWorks || model.choice?.whyItWorks || model.choice?.note || ""}
                </p>
                {(build.augments || model.choice?.augments || []).length ? (
                  <div className="augment-row" style={{ marginTop: 12 }}>
                    {(build.augments || model.choice?.augments || []).map((augment) => (
                      <span className="augment-pill" key={augment.name}>
                        <Icon src={augment.icon} name={augment.name} />
                        {augment.name}
                      </span>
                    ))}
                  </div>
                ) : null}
              </>
            ) : (
              <>
                <div className="kicker">Build Path</div>
                {model.starters?.length ? (
                  <>
                    <div className="section-label">Start</div>
                    <div className="item-row">
                      {model.starters.map((item) => (
                        <ItemTile key={item.id || item.name} item={item} />
                      ))}
                    </div>
                  </>
                ) : null}
              </>
            )}
            <div className="section-label">Final Build</div>
            <div className="item-row">
              {(model.finalItems || []).map((item) => (
                <ItemTile key={item.id || item.name} item={item} />
              ))}
            </div>
            {model.showRunes ? <RunesBlock model={model} /> : null}
          </article>
          {tips.length ? (
            <article className="panel" style={{ marginTop: 16 }}>
              <div className="kicker">Enemy team</div>
              {tips.map((tip) => (
                <p key={tip.id || tip.title} className="counter-tip">
                  <b>{tip.title}</b> · {tip.enemies.join(", ")}. {tip.detail}
                </p>
              ))}
            </article>
          ) : null}
          {model.mayhem ? (
            <SynergyPanel synergy={synergy} takenAugments={takenAugments} catalogHint={build.championName} />
          ) : null}
          <article className="panel" style={{ marginTop: 16 }}>
            <div className="kicker">Skill Order</div>
            {model.skills.maxOrder ? <p style={{ margin: "8px 0 12px", fontWeight: 600 }}>{model.skills.maxOrder}</p> : null}
            <SkillGrid skills={model.skills} />
          </article>
        </div>
        <aside className="guide-aside">
          {personalNote}
          <article className="panel">
          <div className="kicker">Other Fun Builds for {build.championName || "this champion"}</div>
          <div className="other-list" style={{ marginTop: 8 }}>
            {(model.otherFunBuilds || []).length ? (
              model.otherFunBuilds.map((choice) => (
                <button
                  key={choice.slug}
                  type="button"
                  className="other-row"
                  onClick={() => window.mayhem.selectBuild({ buildSlug: choice.slug, skillId: build.selectedSkillId })}
                >
                  <Icon
                    src={(choice.items?.final && choice.items.final[0] && itemIcon(choice.items.final[0])) || (choice.augments && choice.augments[0] && choice.augments[0].icon) || portraitUrl(build.championId)}
                    name={choice.name}
                    className="portrait"
                  />
                  <span>
                    <b>{choice.name || choice.title}</b>
                    <span>{choice.whyItWorks || choice.note || ""}</span>
                  </span>
                  <ChevronRight size={16} color="#6d7684" />
                </button>
              ))
            ) : (
              <p className="champ-meta">No other researched Fun Builds for this champion.</p>
            )}
          </div>
          </article>
        </aside>
      </div>
    </>
  );
}

function SynergyPanel({ synergy, takenAugments }) {
  const taken = takenAugments || [];
  const callouts = (synergy && synergy.callouts) || [];
  return (
    <article className="panel" style={{ marginTop: 16 }}>
      <div className="kicker">Augments this game</div>
      <p className="champ-meta">Tap an augment when you take it. Pairings come from published combos and Fun Builds.</p>
      <div className="augment-row" style={{ marginTop: 10 }}>
        {taken.length ? taken.map((augment) => (
          <button
            key={augment.augmentId}
            type="button"
            className="augment-pill taken"
            onClick={() => window.mayhem.toggleTaken(augment.name)}
          >
            {augment.name}
          </button>
        )) : (
          <span className="champ-meta">None marked yet.</span>
        )}
      </div>
      <div className="taken-add">
        <input
          className="search"
          placeholder="Add an augment you took"
          aria-label="Add an augment you took"
          onKeyDown={(event) => {
            if (event.key === "Enter" && event.currentTarget.value.trim()) {
              window.mayhem.toggleTaken(event.currentTarget.value.trim());
              event.currentTarget.value = "";
            }
          }}
        />
      </div>
      {callouts.length ? (
        <div className="synergy-list">
          {callouts.map((callout) => (
            <p key={`${callout.kind}-${callout.name}-${callout.withName}`} className="counter-tip">
              {callout.text}
            </p>
          ))}
        </div>
      ) : (
        <p className="champ-meta" style={{ marginTop: 10 }}>{synergy?.emptyText || "Mark the augments you already took to see published pairings."}</p>
      )}
    </article>
  );
}

function HistoryView({ matches }) {
  const summary = winningAugmentSummary(matches);
  return (
    <div className="page">
      <h1>Match history</h1>
      <p className="champ-meta">Games stay on this PC. Wins list the augments and Fun Builds you actually finished with.</p>
      {summary.wins ? (
        <section className="panel" style={{ marginTop: 16 }}>
          <div className="kicker">What won for you</div>
          {summary.topBuilds.length ? (
            <p className="champ-meta" style={{ marginTop: 8 }}>
              Fun Builds: {summary.topBuilds.map((row) => `${row.name} (${row.wins})`).join(" · ")}
            </p>
          ) : null}
          {summary.topAugments.length ? (
            <p className="champ-meta" style={{ marginTop: 6 }}>
              Augments: {summary.topAugments.map((row) => `${row.name} (${row.wins})`).join(" · ")}
            </p>
          ) : (
            <p className="champ-meta" style={{ marginTop: 8 }}>No augment wins recorded yet.</p>
          )}
        </section>
      ) : null}
      <section className="panel" style={{ marginTop: 12 }}>
        {(matches || []).length ? matches.map((match) => (
          <div className="history-row" key={match.id}>
            <Icon src={portraitUrl(match.championId || match.championName)} name={match.championName} className="portrait" />
            <div className="history-copy">
              <div className="history-title">
                {match.championName} · {match.gameMode}
                <span className={`history-result${match.win === true ? " win" : match.win === false ? " loss" : ""}`}>
                  {resultLabel(match)}
                </span>
              </div>
              <div className="champ-meta">
                {kdaLabel(match)}
                {match.damage!=null&&" · "+match.damage+" champion damage"}
                {match.review?.map(r=><div key={r.name}>{r.grade} · {r.name} {r.alternative?" · Passed on "+r.alternative:""} {r.reason}</div>)}
                {match.funBuildName ? ` · ${match.funBuildName}` : ""}
                {(match.augments || []).length ? ` · ${(match.augments || []).map((row) => row.name).join(", ")}` : ""}
              </div>
            </div>
            <div className="history-items">
              {(match.items || []).slice(0, 6).map((item) => (
                <Icon key={`${match.id}-${item.id || item.name}`} src={itemUrl(item.id)} name={item.name} />
              ))}
            </div>
          </div>
        )) : (
          <p className="champ-meta">No finished games yet. The next match you complete will land here.</p>
        )}
      </section>
    </div>
  );
}

function ItemTile({ item }) {
  return (
    <div className="item-tile" title={item.name || ""}>
      <Icon src={itemIcon(item)} name={item.name} />
      <div className="item-name">{item.name}</div>
    </div>
  );
}

function SkillGrid({ skills }) {
  return (
    <>
      <div className="skill-grid">
        <div />
        {Array.from({ length: 18 }, (_, index) => (
          <div className="skill-col" key={index}>
            {index + 1}
          </div>
        ))}
        {(skills.rows || []).map((row) => (
          <SkillRow key={row.ability} row={row} />
        ))}
      </div>
      {skills.footer ? <p className="champ-meta" style={{ marginTop: 10 }}>{skills.footer}</p> : null}
    </>
  );
}

function SkillRow({ row }) {
  return (
    <>
      <div className="skill-ability">{row.ability}</div>
      {row.cells.map((cell) => (
        <div
          key={cell.level}
          className={`skill-cell${cell.active ? " on" : ""}${cell.next ? " next" : ""}`}
        >
          {cell.active ? row.ability : ""}
        </div>
      ))}
    </>
  );
}

function RunesBlock({ model }) {
  const runes = model.runes;
  return (
    <>
      <div className="section-label">Runes & Spells</div>
      {runes ? (
        <div>
          <div className="champ-meta">{runes.primaryStyleName}</div>
          <div className="icon-row" style={{ marginTop: 8 }}>
            <Icon src={runes.keystone?.icon} name={runes.keystone?.name} className="portrait" />
            {(runes.primaryMinors || []).map((perk) => (
              <Icon key={perk.id} src={perk.icon} name={perk.name} />
            ))}
          </div>
          <div className="champ-meta" style={{ marginTop: 10 }}>{runes.subStyleName}</div>
          <div className="icon-row" style={{ marginTop: 8 }}>
            {(runes.secondaryMinors || []).map((perk) => (
              <Icon key={perk.id} src={perk.icon} name={perk.name} />
            ))}
          </div>
        </div>
      ) : null}
      <div className="icon-row" style={{ marginTop: 10 }}>
        {(model.spells || []).map((spell) => (
          <Icon key={spell.id || spell.name} src={spell.icon} name={spell.name} className="portrait" />
        ))}
      </div>
    </>
  );
}

function modeText(mode, roster) {
  const key = String((mode && (mode.buildMode || mode.modeKey)) || "").toLowerCase();
  if (key && key !== "unknown") return key;
  const label = String((mode && mode.label) || "").toLowerCase();
  if (label && label !== "league") return label;
  return String((roster && roster.gameMode) || "").toLowerCase();
}

function isAramChampSelect(roster, mode) {
  if (!roster || !roster.champSelect) return false;
  const key = modeText(mode, roster);
  return key.includes("aram") || key.includes("mayhem") || key === "kiwi";
}

function BenchStrip({ roster, mode, options }) {
  if (!isAramChampSelect(roster, mode) || !(options || []).length) return null;
  const mayhem = modeText(mode, roster).includes("mayhem");
  return (
    <div className="bench-strip" id="champ-select-bench">
      <div className="bench-strip-head">
        <div className="kicker">{mayhem ? "ARAM Mayhem champ select" : "ARAM champ select"}</div>
        <p className="champ-meta">Win rates for your current champion and every bench option.</p>
      </div>
      <div className="bench-row">
        {options.map((option) => (
          <div
            key={`${option.numericId}-${option.current ? "you" : "bench"}`}
            className={`bench-card${option.current ? " current" : ""}${option.best ? " best" : ""}`}
          >
            <Icon src={portraitUrl(option.championId)} name={option.championName} className="portrait" />
            <div className="bench-copy">
              <div className="bench-name">{option.championName || "Unknown"}</div>
              <div className="champ-meta">{option.current ? "Your pick" : "Bench"}</div>
            </div>
            <div className="bench-stats">
              <div className="bench-wr">{option.winRateLabel || option.winRate || "—"}</div>
              <div className={`bench-tier${option.tier ? "" : " missing"}`}>{option.tierLabel || option.tier || "—"}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function PlayersView({ roster }) {
  const blocks = teamBlocks(roster);
  const flags = roster.scout?.flags || [];
  return (
    <div style={{ padding: "16px 20px 24px" }}>
      <div className="panel" style={{ marginBottom: 16 }}>
        {flags.length ? (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
            <span className="kicker">Lobby flags</span>
            {flags.map((flag) => (
              <span key={flag.side+flag.text} className="augment-pill" style={{color:scoutColor(flag.tone)}}>
                {flag.side==="ally" ? "Ally" : "Enemy"} · {flag.label} · {flag.text}
              </span>
            ))}
          </div>
        ) : (
          <span className="champ-meta">{roster.scout?.emptyText || "No major threats detected"}</span>
        )}
      </div>
      <div className={`teams${blocks.length === 1 ? " single" : ""}`} style={{ padding: 0 }}>
        {blocks.map((block) => (
          <section className="panel" key={block.side}>
            <div className="kicker">
              {block.title} · {block.players.length} player{block.players.length === 1 ? "" : "s"}
            </div>
            {block.players.map((player) => (
              <PlayerRow key={`${player.puuid || player.riotId || player.championName}-${player.championName}`} player={player} />
            ))}
          </section>
        ))}
      </div>
      <p className="champ-meta" style={{ marginTop: 14 }}>
        Ranks and recent match history come from your League client. Remakes under 5 minutes are left out of streaks and
        win rates. Streamer Mode and anonymous champ-select names stay unavailable, so those rows never show guessed stats.
        LoG is League of Graphs.
      </p>
    </div>
  );
}

function scoutColor(tone) { return ({threat:"#ff9299",warn:"#ffcf80",rank:"#ffcf80",specialist:"#d7b2ff",good:"#60ead4"})[tone]; }

function PlayerRow({ player }) {
  const scout = player.scout || {};
  return (
    <div>
      <div className="player-row">
        <div style={{ display: "flex", gap: 10, alignItems: "center", minWidth: 0 }}>
          <Icon src={portraitUrl(player.championId)} name={player.championName} className="portrait" />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 600 }}>{player.championName || "Unknown champion"}</div>
            <div className="champ-meta">
              {player.hidden
                ? "Name hidden (Streamer Mode)"
                : player.anonymous
                  ? "Anonymous (champ select)"
                  : player.riotId || "Unknown player"}
              {player.you ? " · You" : ""}
            </div>
          </div>
        </div>
        <div className="player-rank">Solo · {player.solo || "—"}</div>
        <div className="player-rank">Flex · {player.flex || "—"}</div>
        <div className="player-links">
          {[
            ["OP.GG", player.links?.opgg],
            ["U.GG", player.links?.ugg],
            ["LoG", player.links?.log],
          ].map(([label, url]) => (
            <button
              key={label}
              type="button"
              className="seg-btn"
              disabled={!player.linksEnabled || !url}
              onClick={() => window.mayhem.openExternal(url)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="player-scout">
        {scout.form?.games
          ? `${scout.form.shortText} ${(scout.form.results || []).join(" ")}`
          : scout.reason || "—"}
        {scout.champion?.games>0&&<div>{scout.champion.wins}W–{scout.champion.losses}L on champion · {scout.confidence}{scout.champion.games>=6&&scout.champion.games>=scout.historyGames*.6?" · Frequent pick":""}</div>}
        {scout.shared?.map(s=><div key={s}>{s}</div>)}
        {scout.form && <span> · {scout.form.scope} · {scout.form.kda?.toFixed(2) ?? "—"} KDA</span>}
        {(scout.tags || []).map((tag) => (
          <span key={tag.id} className="augment-pill" style={{ marginLeft: 6 }} title={tag.proof}>
            {tag.label}
          </span>
        ))}
      </div>
    </div>
  );
}

function BuildsView({
  funBuilds,
  buildMode,
  selectedChampion,
  selectedAugment,
  query,
  setQuery,
  searchRef,
  patch,
  onMode,
  onChampion,
  onAugment,
}) {
  const listRef = useRef(null);
  const detailRef = useRef(null);
  const mode = buildMode || "champion";
  const selected = mode === "champion" ? selectedChampion : selectedAugment;
  const search = funBuilds ? searchBuilds(funBuilds, mode, query, selected) : { rows: [], selected };
  const nextSelected = search.selected;
  useEffect(() => {
    const root = listRef.current;
    const active = root && root.querySelector(".list-row.active");
    if (active) active.scrollIntoView({ block: "nearest" });
  }, [nextSelected, mode, query, funBuilds]);
  useEffect(() => {
    if (detailRef.current) detailRef.current.scrollTop = 0;
  }, [nextSelected, mode]);
  if (!funBuilds) return <div className="waiting">Loading Fun Builds…</div>;
  const rows = search.rows;
  const champ = [...(funBuilds.champions || []), ...(funBuilds.trapOnlyChampions || [])].find(
    (row) => row.name === (mode === "champion" ? nextSelected : selectedChampion),
  );
  const augment = (funBuilds.augments || []).find((row) => row.name === (mode === "augment" ? nextSelected : selectedAugment));
  const championBuilds = mode === "champion" && champ
    ? (champ.buildIds || []).map((id) => funBuilds.byId[id]).filter(Boolean)
    : [];
  const augmentBuilds = mode === "augment" && augment
    ? (augment.buildIds || []).map((id) => funBuilds.byId[id]).filter(Boolean)
    : [];
  const detailBuilds = mode === "champion" ? championBuilds : augmentBuilds;
  return (
    <div className="fun-builds-page">
      <header className="fun-builds-head">
        <div>
          <h1>Fun Builds</h1>
          <p className="champ-meta">Augment and item builds players share · Patch {patch}</p>
        </div>
        <div className="fun-builds-toolbar">
          <div className="fun-builds-search">
            <Search size={15} />
            <input
              ref={searchRef}
              className="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search champions, augments or items"
              aria-label="Search champions, augments or items"
            />
          </div>
          <div className="seg">
            <button type="button" className={`seg-btn${mode === "champion" ? " active" : ""}`} onClick={() => onMode("champion")}>
              By Champion
            </button>
            <button type="button" className={`seg-btn${mode === "augment" ? " active" : ""}`} onClick={() => onMode("augment")}>
              By Augment
            </button>
          </div>
        </div>
      </header>
      <div className="fun-builds-split">
        <div className="fun-builds-list" ref={listRef}>
          {rows.length ? rows.map((row) => (
            <button
              key={row.name}
              type="button"
              className={`fun-builds-row list-row${row.name === nextSelected ? " active" : ""}`}
              onClick={() => (mode === "champion" ? onChampion(row.name) : onAugment(row.name))}
            >
              <Icon
                src={mode === "champion" ? portraitUrl(row.portraitId || row.championId) : row.icon}
                name={row.name}
                className="portrait"
              />
              <span className="fun-builds-row-name">{row.name}</span>
              <span className="fun-builds-row-count">{row.buildCount}</span>
            </button>
          )) : (
            <p className="champ-meta fun-builds-empty">No matching champions or augments.</p>
          )}
        </div>
        <div className="fun-builds-detail" ref={detailRef}>
          {mode === "champion" && champ ? (
            <div className="fun-builds-detail-head">
              <Icon src={portraitUrl(champ.portraitId || champ.championId)} name={champ.name} className="portrait" />
              <div>
                <h2>{champ.name}</h2>
                <p className="champ-meta">{detailBuilds.length} {detailBuilds.length === 1 ? "build" : "builds"}</p>
              </div>
            </div>
          ) : null}
          {mode === "augment" && augment ? (
            <div className="fun-builds-detail-head">
              <Icon src={augment.icon} name={augment.name} className="portrait" />
              <div>
                <h2>{augment.name}</h2>
                <p className="champ-meta">{detailBuilds.length} {detailBuilds.length === 1 ? "build" : "builds"}</p>
              </div>
            </div>
          ) : null}
          {detailBuilds.length ? detailBuilds.map((build) => (
            <BuildCard key={build.id} build={build} />
          )) : (
            <p className="champ-meta fun-builds-empty">No researched Fun Builds for this selection.</p>
          )}
        </div>
      </div>
    </div>
  );
}

function BuildCard({ build }) {
  const [status, setStatus] = useState("");
  const items = build.plan?.items?.final || build.items || [];
  const augments = build.augments || [];
  const rating = String(build.sourceRating || "").trim();
  return (
    <article className="fun-build-card">
      <header className="fun-build-head">
        <div className="fun-build-heading">
          <h3>{build.title}</h3>
          {build.playstyleTag ? <span className="fun-build-tag">{build.playstyleTag}</span> : null}
          {rating ? <span className="fun-build-tier">{rating}</span> : null}
        </div>
        {items.length ? (
          <button
            type="button"
            className="btn-gold"
            onClick={async () => {
              const result = await window.mayhem.addItemSet({ from: "fun", buildId: build.id });
              setStatus(result?.message || "");
            }}
          >
            Add Item Set
          </button>
        ) : null}
      </header>
      {build.whyItWorks ? <p className="fun-build-why">{build.whyItWorks}</p> : null}
      {augments.length ? (
        <section className="fun-build-section">
          <div className="section-label">Augments</div>
          <div className="fun-augment-grid">
            {augments.map((augment) => (
              <div className="fun-augment-tile" key={augment.augmentId || augment.name} title={augment.name}>
                <Icon src={augment.icon} name={augment.name} />
                <span>{augment.name}</span>
              </div>
            ))}
          </div>
        </section>
      ) : null}
      {items.length ? (
        <section className="fun-build-section">
          <div className="section-label">{build.plan ? "Suggested final build" : "Core Items"}</div>
          {build.plan && <details className="champ-meta"><summary>View component order</summary>{build.plan.steps.map((step,i)=><div key={i}>{i || "Start"} · {step}</div>)}</details>}
          <div className="item-row">
            {items.map((item) => (
              <ItemTile key={item.gameItemId || item.name} item={item} />
            ))}
          </div>
        </section>
      ) : null}
      {status ? <p className="champ-meta fun-build-status">{status}</p> : null}
    </article>
  );
}

function OverlayView({ overlay, cards, setCards, settings, persist }) {
  const state = overlay || {};
  return (
    <div className="page">
      <h1>Overlay</h1>
      <Companion mode="tools" state={state} settings={settings} persist={persist}/>
      <p className="champ-meta">Notes above the three augment cards</p>
      <p className="champ-meta">{state.banner || ""}</p>
      <div className="guide-layout" style={{ padding: "16px 0 0" }}>
        <div>
          <section className="panel">
            <div className="kicker">Three cards</div>
            <p className="champ-meta">Type the three names if the cards aren't read. Ctrl+Shift+M opens this tab.</p>
            {cards.map((value, index) => (
              <input
                key={index}
                id={`card-${index}`}
                className="search"
                style={{ marginTop: 8 }}
                value={value}
                placeholder={["Left card", "Middle card", "Right card"][index]}
                onChange={(event) => {
                  const next = cards.slice();
                  next[index] = event.target.value;
                  setCards(next);
                }}
              />
            ))}
            <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
              <button type="button" className="btn-gold" id="show" onClick={() => window.mayhem.setOffer(cards)}>
                Show these notes
              </button>
              <button type="button" className="seg-btn" id="clear" onClick={() => window.mayhem.clearOffer()}>
                Hide notes
              </button>
            </div>
          </section>
          <section className="panel" style={{ marginTop: 12 }}>
            <div className="kicker">Mark what you took</div>
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              {[0, 1, 2].map((index) => (
                <button
                  key={index}
                  type="button"
                  className="seg-btn"
                  data-mark={index}
                  onClick={() => window.mayhem.markTaken(cards[index] || state.notes?.[index]?.name || "")}
                >
                  Took {["left", "middle", "right"][index]}
                </button>
              ))}
            </div>
            {(state.taken || []).map((card) => (
              <div key={card.augmentId} className="setting-row">
                <span>
                  {card.name} · {card.detail}
                </span>
                <button type="button" className="seg-btn" onClick={() => window.mayhem.removeTaken(card.augmentId)}>
                  Remove
                </button>
              </div>
            ))}
          </section>
          <section className="panel" style={{ marginTop: 12 }}>
            <div className="kicker">Position</div>
            <p className="champ-meta">Nudge the notes if they miss the cards. Use Borderless, not exclusive fullscreen.</p>
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              {[
                ["Up", "0,-8"],
                ["Down", "0,8"],
                ["Left", "-8,0"],
                ["Right", "8,0"],
              ].map(([label, value]) => (
                <button
                  key={label}
                  type="button"
                  className="seg-btn"
                  data-nudge={value}
                  onClick={() => {
                    const [dx, dy] = value.split(",").map(Number);
                    window.mayhem.nudge(dx, dy);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </section>
          <section className="panel" style={{ marginTop: 12 }}>
            <div className="kicker">HUD skill bar</div>
            <p className="champ-meta">Nudge the Q/W/E/R level-up highlight so it sits on League's ability bar.</p>
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              {[
                ["Up", "0,-4"],
                ["Down", "0,4"],
                ["Left", "-4,0"],
                ["Right", "4,0"],
              ].map(([label, value]) => (
                <button
                  key={label}
                  type="button"
                  className="seg-btn"
                  data-hud-nudge={value}
                  onClick={() => {
                    const [dx, dy] = value.split(",").map(Number);
                    window.mayhem.hudNudge(dx, dy);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="setting-row">
              <span>Detect League HUD size</span>
              <Switch
                on={settings?.autoHud !== false}
                label="Detect League HUD size"
                onToggle={() => persist({ autoHud: !(settings?.autoHud !== false) })}
              />
            </div>
            <div className="champ-meta" id="hud-source">
              {state.hud?.source || ""}
            </div>
          </section>
        </div>
        <div>
          <section className="panel" id="readout">
            {(state.notes || []).map((note, index) => (
              <div key={index} style={{ marginBottom: 12 }}>
                <b>{note.name || note.label}</b>
                <div className="champ-meta">
                  {[note.destiny?.label, note.destiny?.name, note.grade, note.gradeSource, note.label, note.badge]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
                <ul>
                  {(note.lines || []).map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
          <section className="panel" style={{ marginTop: 12 }}>
            <div className="kicker">This game</div>
            <p className="champ-meta" id="live">
              {state.abilities
                ? `Skilled so far: ${["Q", "W", "E", "R"]
                    .filter((key) => state.abilities[key] != null)
                    .map((key) => `${key}${state.abilities[key]}`)
                    .join(" ")}`
                : "Skill ranks and items show here once a game is running."}
            </p>
          </section>
          <section className="panel" style={{ marginTop: 12 }}>
            <div className="kicker">Stats</div>
            <p className="champ-meta">{state.descriptionsNote || ""}</p>
            <p className="champ-meta">{[state.status?.line1, state.status?.line2].filter(Boolean).join(" · ")}</p>
          </section>
        </div>
      </div>
    </div>
  );
}

function SettingsView({ settings, connected, persist, itemSetStatus, setItemSetStatus, update, appVersion, updateStatus, setUpdateStatus }) {
  const next = settings || {};
  return (
    <div className="page">
      <h1>Settings</h1>
      <p className="champ-meta">League client writes stay off until you turn them on</p>
      <section className="panel" style={{ marginTop: 16 }}>
        <div className="kicker">Updates</div>
        <div className="setting-row">
          <div>
            <div>Mayhem Notes {appVersion || update?.currentVersion || ""}</div>
            <div className="champ-meta">
              {update?.message || "Checks GitHub Releases when the app opens, and whenever you ask."}
            </div>
          </div>
          <button
            type="button"
            className="btn-gold"
            onClick={async () => {
              const result = await window.mayhem.checkUpdates();
              setUpdateStatus(result?.message || "");
            }}
          >
            Check for updates
          </button>
        </div>
        {update?.available ? (
          <div className="setting-row">
            <div>
              <div>Mayhem Notes {update.latestVersion} is ready</div>
              <div className="champ-meta">
                {update.kind === "portable"
                  ? "Download the new portable file and open it."
                  : "Download and install the Setup update."}
              </div>
            </div>
            <button
              type="button"
              className="btn-gold"
              onClick={async () => {
                const result = await window.mayhem.installUpdate();
                setUpdateStatus(result?.message || "");
              }}
            >
              {update.kind === "portable" ? "Download update" : "Download and install"}
            </button>
          </div>
        ) : null}
        {updateStatus ? <p className="champ-meta">{updateStatus}</p> : null}
      </section>
      <section className="panel" style={{ marginTop: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div className="kicker">League Client Writes</div>
          <span className="champ-meta" id="client-pill">
            {connected ? "League client connected" : "Waiting for League client"}
          </span>
        </div>
        <div className="setting-row">
          <div>
            <div>Auto-import runes and spells</div>
            <div className="champ-meta">Write the published rune page and summoner spells in champ select.</div>
          </div>
          <Switch
            on={next.autoImportLoadout === true}
            label="Auto-import runes and spells"
            onToggle={() => {
              const on = !(next.autoImportLoadout === true);
              persist({ autoImportLoadout: on, autoImportRunes: on, autoImportSpells: on });
            }}
          />
        </div>
        <div className="setting-row">
          <div>
            <div>Auto-import runes</div>
            <div className="champ-meta">Write the published rune page in champ select.</div>
          </div>
          <Switch
            on={next.autoImportRunes === true}
            label="Auto-import runes"
            onToggle={() => persist({ autoImportRunes: !(next.autoImportRunes === true) })}
          />
        </div>
        <div className="setting-row">
          <div>
            <div>Auto-import summoner spells</div>
            <div className="champ-meta">Set Flash and the second spell before lock-in.</div>
          </div>
          <Switch
            on={next.autoImportSpells === true}
            label="Auto-import summoner spells"
            onToggle={() => persist({ autoImportSpells: !(next.autoImportSpells === true) })}
          />
        </div>
        <div className="setting-row">
          <div>
            <div>Auto-add item sets</div>
            <div className="champ-meta">Add MN shop pages for the current build.</div>
          </div>
          <Switch
            on={next.autoAddItemSets === true}
            label="Auto-add item sets"
            onToggle={() => persist({ autoAddItemSets: !(next.autoAddItemSets === true) })}
          />
        </div>
      </section>
      <section className="panel" style={{ marginTop: 12 }}>
        <div className="kicker">In-game overlay</div>
        <div className="setting-row">
          <div>Lobby scouting<div className="champ-meta">Show ranks and recent form in champion select and loading. Ctrl + Shift + L toggles this lobby.</div></div>
          <Switch label="Lobby scouting" on={next.showScoutPanel !== false} onToggle={()=>persist({showScoutPanel:next.showScoutPanel===false})}/>
        </div>
        <div className="setting-row">
          <div>
            <div>Skill level-up highlight</div>
            <div className="champ-meta">Show the gold LEVEL UP badge on Q, W, E, or R.</div>
          </div>
          <Switch
            on={next.showSkillLevelUp !== false}
            label="Skill level-up highlight"
            onToggle={() => persist({ showSkillLevelUp: !(next.showSkillLevelUp !== false) })}
          />
        </div>
      </section>
      <section className="panel" style={{ marginTop: 12 }}>
        <div className="kicker">Data Management</div>
        <div className="setting-row">
          <div>
            <div>Remove Mayhem Notes item sets</div>
            <div className="champ-meta">Your own rune pages and item sets are never deleted.</div>
          </div>
          <button
            type="button"
            className="btn-gold"
            id="remove-item-sets"
            onClick={async () => {
              const result = await window.mayhem.removeItemSets();
              setItemSetStatus(result?.message || "");
            }}
          >
            Remove item sets
          </button>
        </div>
        <div className="setting-row">
          <div>Blitz item sets<div className="champ-meta">Back up and remove Blitz sets. Keeps Blitzcrank builds.</div></div>
          <button className="btn-gold" onClick={async()=>setItemSetStatus((await window.mayhem.removeBlitzSets()).message)}>Remove Blitz sets</button>
        </div>
        {itemSetStatus ? <p className="champ-meta">{itemSetStatus}</p> : null}
      </section>
    </div>
  );
}
