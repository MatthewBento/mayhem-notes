import { useEffect, useMemo, useRef, useState } from "react";
import {
  Images,
  Binoculars,
  Check,
  Monitor,
  Moon,
  Sun,
  Box,
  ChevronRight,
  Compass,
  History,
  ExternalLink,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCw,
  Search,
  Settings,
  Sparkles,
  UserX,
  TriangleAlert,
  X,
} from "lucide-react";
import Skins from "./Skins.jsx";
import { setAppearance } from "../appearance.mjs";
import desktopStateApi from "../../shared/desktopState.js";
import liveGuideApi from "../../shared/liveGuide.js";
import searchBuilds from "../../shared/buildSearch.js";
import updatesApi from "../../shared/updates.js";
import localHistoryApi from "../../shared/localHistory.js";
import { resolveChampionPortraitId, championPortraitUrl } from "../../shared/championPortrait.js";
import historyExpandFetchApi from "../../shared/historyExpandFetch.js";
import historyScoreboardApi from "../../shared/historyScoreboard.js";
import avoidListApi from "../../shared/avoidList.js";

const { findAvoided, entryKey } = avoidListApi;
import benchPersonalRecordApi from "../../shared/benchPersonalRecord.js";
import championOfferViewApi from "../../shared/championOfferView.js";
import personalNotesApi from "../../shared/personalNotes.js";
import teamCompApi from "../../shared/teamComp.js";
import {
  YEARIN_RECAP_YEARS,
  YEARIN_CURRENT_YEAR,
  parseRiotIdInput,
} from "../../shared/yearInLol.js";
import {
  draftFromSources,
  hasSavedYearInAccount,
  recapsCancelEditDraft,
  recapsEmbedReady,
  recapsLoadSignature,
  savedYearInAccount,
  shouldShowRecapsSetup,
  shouldSyncRecapsDraft,
  shouldTriggerRecapsLoad,
  runRecapRequest,
  recapsNativeContentVisible,
} from "../../shared/yearInRecapsUi.js";

const {
  MAX_NOTE_LENGTH,
  isKnownBuildMode,
  createNoteEditor,
} = personalNotesApi;

const DDRAGON = "16.24.1";
const { createUiState, applyDesktopPayload } = desktopStateApi;
const { liveGuideModel, livePanels, playerCount, modePatchTimer, normalizeLiveView } = liveGuideApi;
const { updateBannerCopy } = updatesApi;
const { kdaLabel, resultLabel } = localHistoryApi;
const { savedHistoryDetail, runHistoryExpandFetch } = historyExpandFetchApi;
const { benchPersonalRecord, championDescriptorFromBenchOption } = benchPersonalRecordApi;
const {
  analyzeTeamComp,
  suggestGapFillers,
  allyTeamPlayers,
} = teamCompApi;
const {
  benchWinRateClass: offerWinRateClass,
  formatOfferWinRateParts,
  formatOfferTier,
  offerGridCountClass,
} = championOfferViewApi;

const SIDEBAR_PREF_KEY = "mayhem-sidebar-collapsed";

const YEARIN_REGIONS = ["na", "euw", "eune", "kr", "oce", "br", "lan", "las", "tr", "ru", "jp", "ph", "sg", "th", "tw", "vn"];

function readSidebarCollapsed() {
  try {
    return localStorage.getItem(SIDEBAR_PREF_KEY) === "1";
  } catch {
    return false;
  }
}

function portraitUrl(championId, championName = "") {
  const portraitId = resolveChampionPortraitId({ championId, championName });
  return championPortraitUrl(DDRAGON, portraitId);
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

function Icon({ src, name, className, neutral }) {
  const [failed, setFailed] = useState(!src);
  useEffect(() => setFailed(!src), [src]);
  if (failed) {
    return (
      <div
        className={`portrait-fallback${neutral ? " portrait-fallback-neutral" : ""} ${className || ""}`}
        aria-hidden={neutral ? "true" : undefined}
      >
        {neutral ? null : (name || "?").slice(0, 1)}
      </div>
    );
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
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => readSidebarCollapsed());
  const [query, setQuery] = useState("");
  const [shopStatus, setShopStatus] = useState("");
  const [importStatus, setImportStatus] = useState("");
  const [itemSetStatus, setItemSetStatus] = useState("");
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

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_PREF_KEY, sidebarCollapsed ? "1" : "0");
    } catch {
      /* private browsing */
    }
    document.documentElement.dataset.sidebar = sidebarCollapsed ? "collapsed" : "expanded";
  }, [sidebarCollapsed]);

  function toggleSidebar() {
    setSidebarCollapsed((current) => !current);
  }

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
    window.mayhem?.setDesktopLiveView?.(view);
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
    <div className={`app-shell${sidebarCollapsed ? " sidebar-collapsed" : ""}`}>
      <aside className="sidebar" aria-label="Main navigation">
        <div className="brand" role="img" aria-label="Mayhem Notes">
          <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
            <path fill="currentColor" d="M3 27 7 5l9 11 9-11 4 22-6-4-1-8-6 7-6-7-1 8Z" />
          </svg>
          <div className="brand-name">
            Mayhem <span>Notes</span>
          </div>
        </div>
        <nav className="nav">
          {[
            ["live", "Live Game", Binoculars],
            ["builds", "Fun Builds", Compass],
            ["skins", "Skins", Images],
            ["history", "History", History],
            ["recaps", "Year in LoL", Sparkles],
            ["settings", "Settings", Settings],
          ].map(([id, label, IconCmp]) => (
            <button
              key={id}
              type="button"
              className={`nav-btn${tab === id ? " active" : ""}`}
              aria-current={tab === id ? "page" : undefined}
              data-tab={id}
              title={label}
              aria-label={label}
              onClick={() => openTab(id)}
            >
              <IconCmp size={18} strokeWidth={1.8} aria-hidden="true" />
              <span className="nav-label">{label}</span>
              {id === "builds" && !sidebarCollapsed && <kbd>Ctrl K</kbd>}
            </button>
          ))}
        </nav>
        <button
          type="button"
          className="sidebar-toggle"
          aria-expanded={!sidebarCollapsed}
          onClick={toggleSidebar}
          aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {sidebarCollapsed ? <PanelLeftOpen size={18} strokeWidth={1.8} aria-hidden="true" /> : <PanelLeftClose size={18} strokeWidth={1.8} aria-hidden="true" />}
        </button>
        <div className="sidebar-foot" hidden={sidebarCollapsed}>
          <div className="client-state" data-connected={!!ui.clientConnected}>
            {ui.clientConnected ? "League connected" : "Waiting for League"}
          </div>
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

      <main key={tab} className={`main view-${tab}${tab === "builds" || tab === "history" || tab === "recaps" ? " main-fill" : ""}`}>
        {tab !== "settings" && <UpdateBanner update={ui.update} />}
        {tab === "live" && <AvoidAlertBanner alert={ui.avoidAlert || []} />}
        {tab === "skins" && <Skins connected={!!ui.clientConnected} />}
        {tab === "live" && (
          <section className={panels.showPlayers && roster.champSelect ? "select-lobby" : undefined}>
            <header className="live-hero">
              {champId ? (
                <div className="live-hero-splash" style={{ backgroundImage: `url("${splashUrl(champId)}")` }} />
              ) : null}
              <div className="live-hero-fade" />
              {champId ? <Icon src={portraitUrl(champId)} name={champName} className="portrait" /> : null}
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
                    aria-pressed={liveView === "guide"}
                    data-live-view="guide"
                    onClick={() => chooseLiveView("guide")}
                  >
                    Build guide
                  </button>
                  <button
                    type="button"
                    className={`seg-btn${liveView === "players" ? " active" : ""}`}
                    aria-pressed={liveView === "players"}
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
                    Add item set
                  </button>
                ) : null}
              </div>
            </header>

            {shopStatus ? <p className="live-feedback" role="status">{shopStatus}</p> : null}
            {importStatus ? <p className="live-feedback" role="status">{importStatus}</p> : null}
            {panels.showGuide && roster.champSelect && ui.importPlan && !ui.importPlan.canImport && ui.importPlan.message ? (
              <p className="champ-meta" style={{ padding: "10px 24px 0" }}>{ui.importPlan.message}</p>
            ) : null}

            {roster.champSelect && ui.champSelect?.offer && (
              <ChampionOffer key={ui.champSelect.offer.key} offer={ui.champSelect.offer} />
            )}
            <BenchStrip
              roster={roster}
              compact={panels.showPlayers}
              mode={ui.mode}
              options={ui.benchOptions || []}
            />

            {panels.showGuide && (
              <div id="live-guide">
                <ChampSelectTeamComp roster={roster} offer={ui.champSelect?.offer} benchOptions={ui.benchOptions} />
                {roster.waiting && !build?.ok ? (
                  <LiveStart connected={ui.clientConnected} openTab={openTab} matches={ui.matchHistory}
                    findBuild={(name) => {
                      setQuery(name);
                      setUi(current => ({ ...current, buildMode: "champion", selectedChampion: name }));
                      openTab("builds");
                    }} />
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
                    browseBuilds={() => openTab("builds")}
                    championNumericId={Number(ui.champSelect?.championNumericId) || 0}
                  />
                )}
              </div>
            )}

            {panels.showPlayers && (
              <div id="live-players">
                {canScoutPlayers(roster) ? (
                  <PlayersView roster={roster} offer={ui.champSelect?.offer} benchOptions={ui.benchOptions} avoidList={ui.avoidList || []} />
                ) : (
                  <div className="waiting">
                    <p role="status">{roster.message || "Players appear when League reveals the lobby."}</p>
                    <button type="button" className="btn-gold" onClick={() => chooseLiveView("guide")}>Back to build guide</button>
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {tab === "history" && (
          <HistoryView matches={ui.matchHistory || []} openTab={openTab} />
        )}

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

        {tab === "recaps" && (
          <RecapsView
            account={ui.yearInAccount}
            year={ui.yearInLolYear || YEARIN_CURRENT_YEAR}
            settings={ui.settings}
            connected={ui.clientConnected}
            roster={roster}
            persist={persist}
            sidebarCollapsed={sidebarCollapsed}
          />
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
            avoidList={ui.avoidList || []}
          />
        )}
      </main>
    </div>
  );
}

function PageHeading({ icon: Icon, title, children }) {
  return (
    <div className="page-heading">
      <Icon size={22} aria-hidden="true" />
      <div>
        <h1>{title}</h1>
        {children && <p className="champ-meta">{children}</p>}
      </div>
    </div>
  );
}

function LiveStart({ connected, openTab, matches = [], findBuild }) {
  const recent = matches.filter(match => match.championName).slice(0, 3);
  return (
    <div className="between-games">
      <section className="live-start">
        <svg className="compass-art" viewBox="0 0 240 132" aria-hidden="true">
          <g fill="none" stroke="currentColor" strokeLinejoin="round">
            <path opacity=".3" d="M4 68h232M120 2v124M12 68l38-38 38 38-38 38zM152 68l38-38 38 38-38 38z" />
            <circle cx="120" cy="68" r="49" opacity=".45" />
            <path d="M60 68l60-60 60 60-60 60zM80 68l40-40 40 40-40 40z" />
            <path fill="var(--brand)" d="M140 48l-13 27-27 13 13-27z" />
            <circle cx="120" cy="68" r="4" fill="var(--surface)" />
            <path stroke="var(--companion)" strokeWidth="5" strokeLinecap="round" d="M50 68h.1M190 68h.1" />
          </g>
        </svg>
        <div className="start-copy">
          <h2 aria-live="polite">{connected ? "Ready for champ select" : "Open League to get started"}</h2>
          <p>When you pick a champion, your build and skill order appear here.</p>
          <div className="start-actions">
            <button type="button" className="btn-gold" onClick={() => openTab("builds")}>
              <Compass size={16} /> Browse builds
            </button>
            <button type="button" className="past-games" onClick={() => openTab("history")}>
              Match history <ChevronRight size={15} />
            </button>
          </div>
        </div>
      </section>
      {recent.length > 0 && (
        <section className="recent-picks">
          <h2 className="kicker">Find builds for recent picks</h2>
          {recent.map(match => (
            <button type="button" key={match.id} onClick={() => findBuild(match.championName)}>
              <Icon src={portraitUrl(match.championId || match.championName)} name={match.championName} className="portrait" />
              <strong>{match.championName}</strong>
              <span>{resultLabel(match)} · {kdaLabel(match)}</span>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          ))}
        </section>
      )}
    </div>
  );
}

function UpdateBanner({ update, className = "update-banner" }) {
  const copy = updateBannerCopy(update);
  if (!copy) return null;
  return (
    <div className={className}>
      <div>
        <div className="update-title">{copy.title}</div>
        <div className="champ-meta">{copy.detail}</div>
      </div>
      {copy.action ? (
        <button type="button" className="btn-gold" onClick={() => window.mayhem.installUpdate()}>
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
  const editorRef = useRef(null);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [saveError, setSaveError] = useState(false);

  useEffect(() => {
    const context = { championId: championNumericId, buildMode };
    let active = true;
    let revision = 0;
    const editor = createNoteEditor(context, async (payload) => {
      const current = ++revision;
      try {
        await window.mayhem.savePersonalNote(payload);
        if (active && current === revision) setSaveError(false);
      } catch {
        if (active && current === revision) setSaveError(true);
      }
    });
    editorRef.current = editor;
    setLoading(true);
    setDraft("");
    setSaveError(false);
    window.mayhem?.loadPersonalNote(context)
      .then((result) => {
        if (active && editor.canLoad()) setDraft(result?.text ?? "");
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      editor.flush();
      editorRef.current = null;
    };
  }, [championNumericId, buildMode]);

  return (
    <article className="panel personal-note-panel">
      <div className="kicker">Your note</div>
      <p className="champ-meta" style={{ marginTop: 6 }}>
        This note is saved only on this PC for this champion and game mode.
      </p>
      <textarea
        className="personal-note-input"
        value={draft}
        maxLength={MAX_NOTE_LENGTH}
        placeholder={loading ? "Loading…" : "What do you want to remember?"}
        aria-label="Personal champion note"
        onChange={(event) => {
          const next = event.target.value;
          setDraft(next);
          editorRef.current?.edit(next);
        }}
        onBlur={() => editorRef.current?.flush()}
      />
      {saveError && <p role="alert">Couldn’t save this note. Edit it to retry.</p>}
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
  browseBuilds,
  championNumericId,
}) {
  const showPersonalNote = shouldShowPersonalNote(roster, mode, championNumericId);
  const personalNote = showPersonalNote ? (
    <PersonalChampionNote
      championNumericId={championNumericId}
      buildMode={String((mode && mode.buildMode) || "").toLowerCase()}
    />
  ) : null;

  const compactEmpty = Boolean(roster && roster.champSelect);
  const emptyMessage = build?.message || "No verified build available for this champion.";
  const emptyNode = compactEmpty ? (
    <p className="guide-empty-muted">{emptyMessage}</p>
  ) : (
    <div className="waiting">
      <p role="status">{emptyMessage}</p>
      <button className="btn-gold" type="button" onClick={browseBuilds}>Browse builds</button>
    </div>
  );
  if (!build || !build.ok) {
    if (!showPersonalNote) return emptyNode;
    return (
      <div className="guide-layout">
        {emptyNode}
        <aside className="guide-aside">{personalNote}</aside>
      </div>
    );
  }
  const tips = counterTips || [];
  const tipTitle = build.buildName || build.title || "How to play";
  return (
    <>
      <div className="build-pills" role="group" aria-label="Choose a build">
        {(model.builds || []).map((choice) => (
          <button
            key={choice.slug}
            type="button"
            className={`build-pill${choice === model.choice ? " active" : ""}`}
            aria-pressed={choice === model.choice}
            onClick={() => window.mayhem.selectBuild({ buildSlug: choice.slug, skillId: build.selectedSkillId })}
          >
            {choice.name}
          </button>
        ))}
      </div>
      <div className="guide-layout">
        <div className="guide-main">
          <SkillPlan skills={model.skills} />
          <article className="panel purchase-plan">
            <h2 className="kicker">Item build</h2>
            {model.starters?.length ? (
              <div className="guide-starters">
                <span className="section-label">Starting items</span>
                {model.starters.map((item) => (
                  <ItemTile key={item.id || item.name} item={item} />
                ))}
              </div>
            ) : null}
            <div className="section-label">Full build</div>
            <div className="item-row final-items">
              {(model.finalItems || []).map((item, index) => (
                <ItemTile key={item.id || item.name} item={item} position={index + 1} />
              ))}
            </div>
            {!model.finalItems?.length && <p className="champ-meta">No final items listed for this build.</p>}
            {model.showRunes ? <RunesBlock model={model} /> : null}
          </article>
          {model.funActive && (
            <article className="panel build-strategy">
              <div className="kicker">{tipTitle}</div>
              <p style={{ margin: "8px 0 0", color: "var(--copy)", lineHeight: 1.5 }}>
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
            </article>
          )}
        </div>
        <aside className="guide-aside">
          {personalNote}
          {tips.length ? (
            <article className="panel enemy-advice">
              <div className="kicker">Enemy team</div>
              {tips.map((tip) => (
                <section key={tip.id || tip.title}>
                  <b>{tip.title}</b>
                  {tip.enemyChampions?.length ? (
                    <span className="enemy-advice-icons" role="list" aria-label={tip.enemies.join(", ")}>
                      {tip.enemyChampions.map((champ, i) => (
                        <span
                          className="enemy-advice-icon"
                          role="listitem"
                          key={(champ.championId || champ.championName) + "-" + i}
                          title={champ.championName || champ.championId}
                          aria-label={champ.championName || champ.championId}
                        >
                          <Icon src={portraitUrl(champ.championId, champ.championName)} name={champ.championName} />
                        </span>
                      ))}
                    </span>
                  ) : (
                    <span>{tip.enemies.join(", ")}</span>
                  )}
                  <p>{tip.detail}</p>
                </section>
              ))}
            </article>
          ) : null}
          {model.mayhem ? (
            <SynergyPanel synergy={synergy} takenAugments={takenAugments} />
          ) : null}
          {model.otherFunBuilds?.length ? (
            <article className="panel">
              <div className="kicker">More builds for {build.championName || "this champion"}</div>
              <div className="other-list" style={{ marginTop: 8 }}>
                {model.otherFunBuilds.map((choice) => (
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
                    <ChevronRight size={16} color="var(--subtle)" />
                  </button>
                ))}
              </div>
            </article>
          ) : null}
        </aside>
      </div>
    </>
  );
}

function SynergyPanel({ synergy, takenAugments }) {
  const taken = takenAugments || [];
  const callouts = (synergy && synergy.callouts) || [];
  return (
    <article className="panel guide-augments">
      <div className="kicker">Augments this game</div>
      <div className="augment-row">
        {taken.map((augment) => (
          <button
            key={augment.augmentId}
            type="button"
            className="augment-pill taken"
            onClick={() => window.mayhem.toggleTaken(augment.name)}
          >
            {augment.name}
          </button>
        ))}
      </div>
      <div className="taken-add">
        <input
          className="search"
          placeholder="Add an augment you picked"
          aria-label="Add an augment you picked"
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
      ) : taken.length && synergy?.emptyText ? (
        <p className="champ-meta">{synergy.emptyText}</p>
      ) : null}
      <p className="champ-meta">Press Enter to add a pick{taken.length ? " or click a pick to remove it" : " and see pairings"}.</p>
    </article>
  );
}

const matchDate = new Intl.DateTimeFormat(undefined, {
  month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit",
});

async function requestHistoryGameDetail(gameId, match) {
  if (typeof window === "undefined" || !window.mayhem?.fetchHistoryGame) return null;
  return window.mayhem.fetchHistoryGame({ gameId, match });
}

function HistoryAugmentIcon({ augment }) {
  const resolved = historyScoreboardApi.resolveAugment(augment);
  const label = resolved.name || "Unknown augment";
  return (
    <span className={`history-aug-icon${resolved.icon ? "" : " is-empty"}`} title={label} role="img" aria-label={label}>
      {resolved.icon ? <Icon src={resolved.icon} name={label} neutral className="history-aug-img" /> : null}
    </span>
  );
}

function HistoryItemSlot({ item, trinket }) {
  if (!item) {
    return <span className={`history-item-slot is-empty${trinket ? " is-trinket" : ""}`} aria-hidden="true" />;
  }
  const name = historyScoreboardApi.itemName(item) || "Unknown item";
  return (
    <span className={`history-item-slot${trinket ? " is-trinket" : ""}`} title={name} role="img" aria-label={name}>
      <Icon src={historyScoreboardApi.itemIconUrl(item)} name={name} neutral className="history-item-img" />
    </span>
  );
}

function HistoryBoardPlayerRow({ player, side, maxDamage }) {
  const kda = historyScoreboardApi.kdaParts(player);
  const pct = historyScoreboardApi.damagePercent(player.damage, maxDamage);
  const rank = historyScoreboardApi.historyRankLabel(player.rank);
  const slots = historyScoreboardApi.itemSlotsFor(player);
  const augments = Array.isArray(player.augments) ? player.augments.slice(0, 6) : [];
  return (
    <div className={`history-board-row ${side}${player.you ? " is-you" : ""}`}>
      <Icon
        src={championPortraitUrl(
          DDRAGON,
          player.championPortraitId ||
            resolveChampionPortraitId({
              championId: player.championId,
              championName: player.championName,
              championNumericId: player.championNumericId,
            }),
        )}
        name={player.championName}
        neutral
        className="portrait history-board-portrait"
      />
      <div className="history-board-main">
        <div className="history-board-names">
          <strong title={player.championName}>{player.championName}</strong>
          {player.you ? <span className="history-board-you">You</span> : null}
        </div>
        <div className="history-board-sub">
          {player.riotId ? <span className="history-board-riot" title={player.riotId}>{player.riotId}</span> : null}
          {player.riotId ? <span className="history-board-sub-sep" aria-hidden="true">·</span> : null}
          <span className={`history-board-rank tier-${rank.tier}${rank.missing ? " is-missing" : ""}`} title={rank.title}>
            {rank.label}
          </span>
        </div>
      </div>
      <div className="history-board-kda">
        {kda ? (
          <>
            <span className="history-kda-line">
              <span>{kda.kills}</span>
              <span className="history-kda-sep">/</span>
              <span className="history-kda-deaths">{kda.deaths}</span>
              <span className="history-kda-sep">/</span>
              <span>{kda.assists}</span>
            </span>
            <span className={`history-kda-ratio ${kda.tone}`}>{kda.ratioLabel}</span>
          </>
        ) : (
          <span className="history-kda-line">{"\u2014"}</span>
        )}
      </div>
      <div className="history-board-damage" title={player.damage != null ? `${player.damage.toLocaleString()} damage to champions` : undefined}>
        <span className="history-damage-bar" aria-hidden="true">
          <span style={{ width: `${pct}%` }} />
        </span>
        <span className="history-board-damage-value">{historyScoreboardApi.formatDamage(player.damage)}</span>
      </div>
      <div className="history-board-items" role="group" aria-label="Items">
        {slots.slice(0, 6).map((item, index) => (
          <HistoryItemSlot key={index} item={item} />
        ))}
        <HistoryItemSlot item={slots[6]} trinket />
      </div>
      <div className="history-board-augments" role="group" aria-label="Augments">
        {augments.map((augment, index) => (
          <HistoryAugmentIcon key={index} augment={augment} />
        ))}
      </div>
    </div>
  );
}

function HistoryBoardTeam({ side, team, maxDamage }) {
  if (!team?.players?.length) return null;
  const damage = team.players.every(player => Number.isFinite(player.damage))
    ? team.players.reduce((sum, player) => sum + player.damage, 0)
    : null;
  const winLabel = team.win === true ? "Victory" : team.win === false ? "Defeat" : "";
  return (
    <section className={`history-board-team ${side}`}>
      <header className="history-board-team-head">
        <h3>
          <span>{side === "ally" ? "Your team" : "Enemies"}</span>
          {winLabel ? (
            <>
              {" "}<span className="history-board-team-sep" aria-hidden="true">·</span>{" "}
              <span className={`history-board-result ${team.win ? "win" : "loss"}`}>{winLabel}</span>
            </>
          ) : null}
        </h3>
        {damage !== null && (
          <span className="team-damage" title={`${damage.toLocaleString()} damage to champions`}>
            {historyScoreboardApi.formatDamage(damage)} total damage
          </span>
        )}
      </header>
      <div className="history-board-columns" aria-hidden="true">
        <span className="history-board-col-icon" />
        <span className="history-board-col-player">Player</span>
        <span className="history-board-col-kda">KDA</span>
        <span className="history-board-col-damage">Damage</span>
        <span className="history-board-col-items">Items</span>
        <span className="history-board-col-augments">Augments</span>
      </div>
      {team.players.map((player, index) => (
        <HistoryBoardPlayerRow
          key={`${player.championName}-${player.riotId || index}`}
          player={player}
          side={side}
          maxDamage={maxDamage}
        />
      ))}
    </section>
  );
}

function HistoryScoreboard({ detail, note }) {
  if (!detail) return null;
  const players = [...(detail.ally?.players || []), ...(detail.enemy?.players || [])];
  const maxDamage = Math.max(1, Number(detail.maxDamage) || 0, ...players.map((player) => Number(player.damage) || 0));
  return (
    <div className="history-scoreboard">
      {note ? <p className="history-board-note">{note}</p> : null}
      <div className="history-board-grid">
        <HistoryBoardTeam side="ally" team={detail.ally} maxDamage={maxDamage} />
        <HistoryBoardTeam side="enemy" team={detail.enemy} maxDamage={maxDamage} />
      </div>
    </div>
  );
}

function HistoryMatch({ match }) {
  const result = match.win === true ? "win" : match.win === false ? "loss" : "";
  const kda = historyScoreboardApi.kdaParts(match);
  const date = new Date(match.endedAt);
  const seconds = Math.floor(match.duration);
  const expandable = Boolean(
    match.gameId || match.augments?.length || match.review?.length || match.scoreboard?.length,
  );
  const Card = expandable ? "details" : "article";
  const Row = expandable ? "summary" : "div";
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState(null);
  const [loadState, setLoadState] = useState("idle");
  const [retry, setRetry] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [source, setSource] = useState("");
  const attemptRef = useRef(0);
  const loadedRef = useRef(null);
  const matchRowId = match.id;
  const gameId = match.gameId ? String(match.gameId) : "";
  const savedDetail = useMemo(() => savedHistoryDetail(match), [matchRowId, gameId, match.scoreboard, match.damage, match.items, match.augments]);
  const matchRef = useRef(match);
  matchRef.current = match;

  useEffect(() => {
    runHistoryExpandFetch({
      open,
      gameId,
      match: matchRef.current,
      hasDetail: Boolean(loadedRef.current?.detail),
      partial: Boolean(
        loadedRef.current?.detail?.partial || loadedRef.current?.source === "fallback",
      ),
      fetchDetail: requestHistoryGameDetail,
      attemptRef,
      onLoading: () => {
        setLoadState("loading");
        setLoadError("");
      },
      onSuccess: (payload) => {
        loadedRef.current = payload;
        setDetail(payload.detail);
        setSource(payload.source || "");
        setLoadState("ready");
        setLoadError(payload.error || "");
      },
      onError: (message) => {
        setLoadState("error");
        setLoadError(message);
      },
    });
  }, [open, matchRowId, gameId, retry]);

  const partial = source === "fallback" || detail?.partial;
  const fallbackNote = loadState === "ready"
    ? loadError || (partial ? "Showing saved snapshot from this PC. Open League to refresh full stats." : "")
    : "";

  return (
    <Card
      className={`history-card ${result}`}
      onToggle={(event) => {
        const nextOpen = event.currentTarget.open;
        setOpen(nextOpen);
        if (!nextOpen) attemptRef.current += 1;
      }}
    >
      <Row className="history-row">
        <Icon src={portraitUrl(match.championId || match.championName)} name={match.championName} className="portrait" />
        <span className="history-copy">
          <span className="history-title">
            <span className="history-champion" title={match.championName}>{match.championName}</span>
            <span className={`history-result ${result}`}>{resultLabel(match)}</span>
          </span>
          <span className="history-meta">
            {match.gameMode && <span className="history-mode" title={match.gameMode}>{match.gameMode}</span>}
            {seconds > 0 && Number.isFinite(seconds) && (
              <>
                {match.gameMode && <span aria-hidden="true">·</span>}
                <span>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span>
              </>
            )}
          </span>
          {match.endedAt && Number.isFinite(date.getTime()) ? (
            <time className="history-date" dateTime={date.toISOString()} title={matchDate.format(date)}>{matchDate.format(date)}</time>
          ) : null}
        </span>
        <span className="history-stats">
          <span className="history-summary-kda" aria-label={kda ? "KDA " + kda.kills + " / " + kda.deaths + " / " + kda.assists : "KDA unavailable"}>
            {kda ? (
              <>
                <span>{kda.kills}</span>
                <span className="history-kda-sep" aria-hidden="true">/</span>
                <span className="history-kda-deaths">{kda.deaths}</span>
                <span className="history-kda-sep" aria-hidden="true">/</span>
                <span>{kda.assists}</span>
              </>
            ) : (
              <span aria-hidden="true">{kdaLabel(match)}</span>
            )}
          </span>
          <span className="history-summary-sub">
            {kda && <span className={`history-summary-ratio ${kda.tone}`}>{kda.perfect ? "Perfect" : kda.ratio.toFixed(2) + " ratio"}</span>}
            {kda && match.damage != null && <span className="history-summary-sep" aria-hidden="true">·</span>}
            {match.damage != null && <span className="history-summary-damage">Damage <strong>{match.damage.toLocaleString()}</strong></span>}
          </span>
        </span>
        {match.items?.length ? (
          <span className="history-items" role="group" aria-label="Items">
            <span className="history-items-inner">
              {match.items.slice(0, 6).map((item, i) => (
                <span className="history-summary-item" key={i} title={item.name} role="img" aria-label={item.name || String(item.id)}>
                  <Icon src={itemUrl(item.id)} name={item.name} />
                </span>
              ))}
            </span>
          </span>
        ) : null}
        {expandable && <ChevronRight className="history-arrow" size={16} aria-hidden="true" />}
      </Row>
      {expandable && (
        <div className="history-details">
          {gameId ? (
            <>
              {loadState === "loading" ? (
                <p className="history-board-status" role="status">Loading match from League client…</p>
              ) : null}
              {loadState === "error" ? (
                <p className="history-board-status error" role="alert">{loadError}</p>
              ) : null}
              {(loadState === "error" || (loadState === "ready" && partial)) &&
                <button type="button" className="btn-gold history-retry" onClick={() => setRetry(value => value + 1)}>
                  <RotateCw size={15} /> Retry full stats
                </button>}
              <HistoryScoreboard detail={detail || savedDetail} note={fallbackNote} />
            </>
          ) : savedDetail ? (
            <HistoryScoreboard
              detail={savedDetail}
              note="Showing saved snapshot from this PC. Open League to refresh full stats."
            />
          ) : null}
          {!gameId && match.augments?.length ? (
            <ul className="history-augments" aria-label="Augments">
              {match.augments.map((row, i) => <li key={i}><HistoryAugmentIcon augment={row} /></li>)}
            </ul>
          ) : null}
          {match.review?.length ? (
            <div className="history-reviews">
              <h3>Augment review</h3>
              {match.review.map((r, i) => (
                <div key={i} className="advice-row">
                  <strong className="note-grade">{r.grade}</strong>
                  <div>
                    <strong>{r.name}</strong>
                    {r.alternative && <span className="history-alternative">Passed on {r.alternative}</span>}
                    <p>{r.reason}</p>
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      )}
    </Card>
  );
}

function filterMatches(matches, query, outcome) {
  const term = query.trim().toLowerCase();
  return matches.filter(match =>
    (outcome === "All" || match.win === (outcome === "Wins")) &&
    [match.championName, match.gameMode, match.funBuildName].some(value => (value || "").toLowerCase().includes(term))
  );
}

function HistoryView({ matches = [], openTab }) {
  const [query, setQuery] = useState("");
  const [outcome, setOutcome] = useState("All");
  const visible = filterMatches(matches, query, outcome);
  const wins = matches.filter(match => match.win === true).length;
  const losses = matches.filter(match => match.win === false).length;
  return (
    <div className="history-page">
      <header className="history-head">
        <PageHeading icon={History} title="Match history">
          {matches?.length || 0} {matches?.length === 1 ? "game" : "games"} saved on this PC
        </PageHeading>
        {wins + losses > 0 && <div className="history-record">
          <strong>{Math.round(wins * 100 / (wins + losses))}% wins</strong>
          <span>{wins} W · {losses} L</span>
          <meter min="0" max={wins + losses} value={wins} aria-label="Saved wins" />
        </div>}
      </header>
      {matches.length > 0 && <div className="history-tools">
        <input type="search" className="search" aria-label="Filter matches" placeholder="Champion, mode or build"
          value={query} onChange={event => setQuery(event.target.value)} />
        <div className="seg" role="group" aria-label="Result">
          {["All", "Wins", "Losses"].map(label => (
            <button key={label} className="seg-btn" aria-pressed={outcome === label} onClick={() => setOutcome(label)}>{label}</button>
          ))}
        </div>
        <span role="status" className="champ-meta">{visible.length} of {matches.length}</span>
      </div>}
      <div className="history-list">
        {visible.length ? visible.map(match => <HistoryMatch key={match.id} match={match} />) : (
          <div className="waiting history-empty">
            <History size={36} aria-hidden="true" />
            <h2>{matches.length ? "No matching games" : "No games saved yet"}</h2>
            {matches.length ? (
              <button className="btn-gold" onClick={() => { setQuery(""); setOutcome("All"); }}>Clear filters</button>
            ) : <>
              <p>Finish a game with Mayhem Notes open to review your items, augments and team stats.</p>
              <button className="btn-gold" onClick={() => openTab("live")}>Go to Live Game</button>
            </>}
          </div>
        )}
      </div>
    </div>
  );
}

function ItemTile({ item, position }) {
  return (
    <div className="item-tile" title={item.name || ""}>
      {position && <span className="purchase-number">{position}</span>}
      <Icon src={itemIcon(item)} name={item.name} />
      <div className="item-name">{item.name}</div>
    </div>
  );
}

function SkillPlan({ skills }) {
  return (
    <article className="panel skill-plan">
      <header className="skill-heading">
        <h2 className="kicker">Skill order</h2>
        {skills.maxOrder && <strong>{skills.maxOrder}</strong>}
        {skills.footer && <span role="status">{skills.footer}</span>}
      </header>
      {skills.path.length ? (
        <ol className="skill-track" aria-label="Ability by level">
          {skills.path.map((ability, index) => (
            <li
              key={index}
              aria-current={skills.nextColumn === index + 1 ? "step" : undefined}
              title={index < skills.spent ? "Original plan" : undefined}
            >
              <span>{index + 1}</span>
              <b data-key={ability}>{ability}</b>
            </li>
          ))}
        </ol>
      ) : (
        <p className="champ-meta">No skill order available for this build.</p>
      )}
    </article>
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

function parseWinRatePercent(label) {
  const value = Number(String(label || "").replace("%", "").trim());
  return Number.isFinite(value) ? value : null;
}

function benchWinRateClass(label) {
  const value = parseWinRatePercent(label);
  if (value == null) return "";
  if (value >= 52) return "wr-strong";
  if (value < 48) return "wr-weak";
  return "wr-neutral";
}

function benchTierClass(tier) {
  const letter = String(tier || "").trim().charAt(0).toUpperCase();
  if (letter === "S") return "tier-s";
  if (letter === "A") return "tier-a";
  if (letter === "B") return "tier-b";
  if (letter === "C") return "tier-c";
  if (letter === "D") return "tier-d";
  return "tier-missing";
}

function rankTierClass(text, tier) {
  const value = String(text || "").trim().toLowerCase();
  if (!value || value === "—" || value === "hidden" || value === "anonymous") return "tier-unknown";
  if (value === "unranked") return "tier-unranked";
  const key = String(tier || value.split(" ")[0] || "").toLowerCase();
  if (key) return `tier-${key}`;
  return "tier-unknown";
}

function kdaStrengthClass(kda) {
  if (kda == null || !Number.isFinite(kda)) return "";
  if (kda >= 4) return "kda-high";
  if (kda >= 2.5) return "kda-mid";
  if (kda < 1.5) return "kda-low";
  return "kda-mid";
}

function scoutTagToneClass(tone) {
  const key = String(tone || "good").toLowerCase();
  if (key === "threat") return "tone-threat";
  if (key === "warn") return "tone-warn";
  if (key === "rank") return "tone-rank";
  if (key === "specialist") return "tone-specialist";
  return "tone-good";
}

function lobbyPhaseLabel(roster) {
  if (roster.loading) return "Loading";
  if (roster.champSelect) return "Champ select";
  return roster.inGame ? "In game" : roster.status || "Scouting";
}

function canScoutPlayers(roster) {
  if (!roster || roster.waiting) return false;
  if (!playerCount(roster)) return false;
  return Boolean(roster.inGame || roster.champSelect || roster.lobby);
}

function ChampionOffer({ offer }) {
  const [lockingId, setLockingId] = useState(0);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const defaultHint = "Click a champion to lock in through League";
  async function pick(champion) {
    if (lockingId) return;
    const id = champion.numericId;
    setLockingId(id);
    setIsError(false);
    setMessage("");
    try {
      const result = await window.mayhem.pickChampion(offer.key, id);
      setMessage(result.message);
      setIsError(!result.ok);
      if (!result.ok) setLockingId(0);
    } catch {
      setMessage("Check your pick in League.");
      setIsError(true);
      setLockingId(0);
    }
  }
  const gridClass = offerGridCountClass(offer.champions.length);
  return (
    <section className="mayhem-offer" aria-label="Champion choices">
      <header className="mayhem-offer-head">
        <div className="kicker">ARAM Mayhem champion choice</div>
        <p
          className={`mayhem-offer-status champ-meta${isError ? " is-error" : ""}${message ? " has-message" : ""}`}
          role="status"
        >
          {message || defaultHint}
        </p>
      </header>
      <div className={`mayhem-offer-grid ${gridClass}`}>
        {offer.champions.map((champion) => {
          const wrLabel = champion.winRateLabel || champion.winRate || "—";
          const tierLetter = champion.tierLabel || champion.tier || "";
          const locking = lockingId === champion.numericId;
          const disabled = Boolean(lockingId);
          const tierLine = formatOfferTier(tierLetter);
          const wrParts = formatOfferWinRateParts(wrLabel);
          return (
            <button
              type="button"
              className={`mayhem-offer-card${champion.best ? " is-best" : ""}${locking ? " is-locking" : ""}`}
              key={champion.numericId}
              disabled={disabled}
              aria-busy={locking || undefined}
              onClick={() => pick(champion)}
            >
              <span className="mayhem-offer-portrait">
                <Icon
                  src={portraitUrl(champion.championId)}
                  name={champion.name}
                  className="mayhem-offer-portrait-img"
                />
              </span>
              <span className="mayhem-offer-body">
                <span className="mayhem-offer-name">{champion.name || "#" + champion.numericId}</span>
                <span className={`mayhem-offer-wr mono ${offerWinRateClass(wrLabel)}`}>
                  <span className="mayhem-offer-wr-value">{wrParts.percent}</span>
                  {wrParts.showSuffix ? (
                    <span className="mayhem-offer-wr-suffix" aria-hidden="true">
                      {" WR"}
                    </span>
                  ) : null}
                </span>
                {tierLine ? (
                  <span className={`mayhem-offer-tier ${benchTierClass(tierLetter)}`}>{tierLine}</span>
                ) : null}
              </span>
              {locking ? <span className="mayhem-offer-locking">Locking…</span> : null}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function BenchStrip({ roster, mode, options, compact = false }) {
  if (!isAramChampSelect(roster, mode) || !(options || []).length) return null;
  const mayhem = modeText(mode, roster).includes("mayhem");
  const benchCount = options.filter(option => !option.current).length;
  const you = youPlayer(roster);
  const benchHistory = you ? you.benchHistory : { status: "unavailable" };
  return (
    <div className="bench-strip" id="champ-select-bench">
      {compact ? (
        <span className="champ-meta bench-count">Bench ({benchCount})</span>
      ) : (
        <header className="bench-strip-head">
          <div className="kicker">{mayhem ? "ARAM Mayhem champ select" : "ARAM champ select"}</div>
          <p className="champ-meta bench-strip-sub">{benchCount} on bench · Win rates and tiers</p>
        </header>
      )}
      <div className="bench-row" role="group" aria-label="Your pick and bench" tabIndex={compact ? 0 : undefined}>
        {options.map((option) => {
          const wrLabel = option.winRateLabel || option.winRate || "—";
          const tierLetter = option.tierLabel || option.tier || "";
          const personal = benchPersonalRecord(benchHistory, championDescriptorFromBenchOption(option));
          const position = option.current ? "Your pick" : "Bench";
          const record = personal.state === "record" ? personal.label : null;
          return (
            <div
              key={`${option.numericId}-${option.current ? "you" : "bench"}`}
              title={`${option.championName} · ${position} · ${personal.label}`}
              className={`bench-card${option.current ? " current" : ""}${option.best ? " best" : ""}`}
            >
              <div className="bench-card-main">
                <Icon src={portraitUrl(option.championId)} name={option.championName} className="portrait" />
                <div className="bench-copy">
                  <div className="bench-name">{option.championName || "Unknown"}</div>
                  {(!compact || record || option.current) && (
                    <div className="champ-meta">{compact && record ? record : position}</div>
                  )}
                </div>
                <div className="bench-stats">
                  <div className={`bench-wr mono ${benchWinRateClass(wrLabel)}`}>{wrLabel}</div>
                  <div className={`bench-tier ${benchTierClass(tierLetter)}`}>{tierLetter || "—"}</div>
                </div>
              </div>
              {!compact && <div className={`bench-you-record state-${personal.state}`}>{personal.label}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TeamCompSummary({ players, variant = "strip", suggestions = [] }) {
  const comp = useMemo(() => analyzeTeamComp(players), [players]);
  if (!comp.knownCount) return null;
  const showDetails = variant !== "strip";
  return (
    <div className={`team-comp team-comp-${variant}`} aria-label="Team composition">
      <div className="team-comp-damage">
        <div className="team-comp-damage-labels">
          <span className="team-comp-ad mono">AD {comp.adPct}%</span>
          {showDetails || comp.hoveringChampions.length > 0 ? (
            <span className="team-comp-sample">
              {comp.pickedCount}/{comp.totalCount || comp.knownCount} picked
              {comp.hoveringChampions.length > 0 ? ` · ${comp.hoveringChampions.length} hovering` : ""}
            </span>
          ) : null}
          <span className="team-comp-ap mono">AP {comp.apPct}%</span>
        </div>
        <div className="team-comp-bar" role="img" aria-label={`Damage split: ${comp.adPct}% AD, ${comp.apPct}% AP`}>
          {comp.adPct > 0 ? <span className="team-comp-bar-ad" style={{ width: `${comp.adPct}%` }} /> : null}
          {comp.apPct > 0 ? <span className="team-comp-bar-ap" style={{ width: `${comp.apPct}%` }} /> : null}
        </div>
      </div>
      {showDetails && comp.hoveringChampions.length > 0 ? (
        <div className="team-comp-hovering">
          <span className="team-comp-hovering-label">Hovering, included as tentative</span>
          <div className="team-comp-hovering-list">
            {comp.hoveringChampions.map((champion, index) => (
              <span className="team-comp-hovering-champ" key={`${champion.key}-${index}`}>
                <Icon src={portraitUrl(champion.championId, champion.name)} name={champion.name} className="team-comp-suggestion-icon" />
                {champion.name}
              </span>
            ))}
          </div>
        </div>
      ) : null}
      <div className="team-comp-traits">
        <span
          className={`team-comp-trait${comp.needs.frontline ? " is-missing" : comp.frontline.length ? " is-present" : ""}`}
          title={comp.frontline.length ? `Frontline: ${comp.frontline.join(", ")}` : "No frontline tank"}
        >
          Frontline <b>{comp.frontline.length}</b>
        </span>
        <span
          className={`team-comp-trait${comp.hardCc.length ? " is-present" : ""}`}
          title={comp.hardCc.length ? `Hard CC: ${comp.hardCc.join(", ")}` : "No hard crowd control"}
        >
          Hard CC <b>{comp.hardCc.length}</b>
        </span>
        <span
          className={`team-comp-trait${comp.healing.length ? " is-present" : ""}`}
          title={comp.healing.length ? `Healing: ${comp.healing.join(", ")}` : "No dedicated healing"}
        >
          Healing <b>{comp.healing.length}</b>
        </span>
        {comp.callouts.map((callout) => (
          <span
            key={callout.id}
            className={`team-comp-callout tone-${callout.tone}`}
            title={callout.detail}
          >
            {callout.label}
          </span>
        ))}
      </div>
      {showDetails && suggestions.length > 0 ? (
        <div className="team-comp-suggestions">
          <span className="team-comp-suggestions-label">Fill gaps</span>
          <div className="team-comp-suggestion-list">
            {suggestions.map((item) => (
              <span key={item.key} className="team-comp-suggestion">
                <Icon src={portraitUrl(item.championId, item.name)} name={item.name} className="team-comp-suggestion-icon" />
                <b>{item.name}</b>
                <span className="team-comp-suggestion-meta">
                  {item.source === "choice" ? "Choice" : "Bench"} · {item.fills.join(" + ")}
                </span>
              </span>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ChampSelectTeamComp({ roster, offer, benchOptions, compact = false }) {
  const inChampSelect = Boolean(roster && roster.champSelect);
  const allies = useMemo(() => (inChampSelect ? allyTeamPlayers(roster) : []), [inChampSelect, roster]);
  const comp = useMemo(() => analyzeTeamComp(allies), [allies]);
  const suggestions = useMemo(
    () =>
      suggestGapFillers(comp, {
        teamPlayers: allies,
        offerChampions: offer && offer.champions ? offer.champions : [],
        benchOptions: benchOptions || [],
      }),
    [comp, allies, offer, benchOptions],
  );
  if (!inChampSelect || !comp.knownCount) return null;
  if (compact) return <TeamCompSummary players={allies} variant="lobby" suggestions={suggestions} />;
  return (
    <section className="team-comp-card" id="champ-select-team-comp" aria-label="Team composition">
      <header className="team-comp-card-head">
        <div className="kicker">Team composition</div>
        <p className="champ-meta team-comp-card-sub">Damage split and roles from your current lobby</p>
      </header>
      <TeamCompSummary players={allies} variant="card" suggestions={suggestions} />
    </section>
  );
}

function AvoidAlertBanner({ alert }) {
  if (!alert || !alert.length) return null;
  const when = (value) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString();
  };
  return (
    <div className="avoid-alert" role="alert">
      <TriangleAlert className="avoid-alert-icon" size={34} aria-hidden="true" />
      <div className="avoid-alert-body">
        <strong className="avoid-alert-title">
          {alert.length === 1 ? "Avoid list: 1 player in this game" : `Avoid list: ${alert.length} players in this game`}
        </strong>
        <ul className="avoid-alert-list">
          {alert.map((hit) => (
            <li key={hit.key}>
              <span className="avoid-alert-name">{hit.name}</span>
              {hit.champion ? <span className="avoid-alert-champ">{hit.champion}</span> : null}
              <span className={`avoid-alert-side ${hit.relation === "ally" ? "ally" : "opponent"}`}>{hit.label}</span>
              <span className="avoid-alert-meta">
                {hit.note ? `${hit.note} · ` : ""}
                {hit.addedAt ? `Added ${when(hit.addedAt)}` : ""}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <button
        type="button"
        className="avoid-alert-dismiss"
        aria-label="Dismiss avoid alert"
        title="Dismiss"
        onClick={() => window.mayhem?.avoidDismiss?.()}
      >
        <X size={18} />
      </button>
    </div>
  );
}

function PlayersView({ roster, offer, benchOptions, avoidList = [] }) {
  const blocks = teamBlocks(roster);
  const you = youPlayer(roster);
  const yourSide = you && you.team === "red" ? "red" : "blue";
  const phase = lobbyPhaseLabel(roster);
  const pendingPlayers = blocks.flatMap(block => block.players).filter(player => player.scout?.status === "pending").length;
  const duos = roster.scout?.duos || [];
  return (
    <div className="lobby-page live-players-page">
      {(!roster.champSelect || pendingPlayers > 0) && <div className="lobby-page-bar">
        {!roster.champSelect && <span className="phase-badge">{phase}</span>}
        {pendingPlayers > 0 && <span className="champ-meta" role="status">
          Checking match history · {pendingPlayers} remaining
        </span>}
      </div>}
      <div className={`lobby-teams${blocks.length === 1 ? " single" : ""}`}>
        {blocks.map((block) => (
          <section className="lobby-team panel" key={block.side} data-team={block.side === yourSide ? "ally" : "enemy"}>
            <header className="lobby-team-head">
              <h2 className="lobby-team-title">
                <span className="lobby-team-label">{block.title}</span>
                <span className="lobby-team-count">
                  {roster.champSelect && block.side === yourSide && `${phase} · `}
                  {block.players.length} {block.players.length === 1 ? "player" : "players"}
                </span>
              </h2>
              <TeamParty block={block} duos={duos} />
            </header>
            {roster.champSelect && block.side === yourSide ? (
              <ChampSelectTeamComp roster={roster} offer={offer} benchOptions={benchOptions} compact />
            ) : (
              <TeamCompSummary players={block.players} variant="strip" />
            )}
            <div className="scout-panel-grid scout-grid-head" aria-hidden="true">
              <span className="scout-h-player">Player</span>
              <span className="scout-h-rank">Rank</span>
              <span className="scout-h-form">Recent form</span>
              <span className="scout-h-links">Avoid · Links</span>
            </div>
            <FlatPlayerList players={block.players} avoidList={avoidList} />
          </section>
        ))}
      </div>
      <p className="champ-meta lobby-foot">
        Ranks come from the League client. Streamer Mode hides player names.
      </p>
    </div>
  );
}

function teamGroups(ids, pairs) {
  // On a five-player side we can check every subset. Each new member
  // needs repeat games with everyone already in the group.
  const candidates = [];
  function extend(members, start, games) {
    if (members.length >= 2) candidates.push({ members, games });
    if (members.length === 5) return;
    for (let i = start; i < ids.length; i++) {
      const links = members.map((j) => pairs.get(`${j}-${i}`));
      if (links.every(Boolean)) {
        extend([...members, i], i + 1, games + links.reduce((sum, link) => sum + link.games, 0));
      }
    }
  }
  extend([], 0, 0);

  // A five-player team fits at most two groups. Break size ties by
  // how many players we can cover, then by combined pair history.
  candidates.sort((a, b) => b.members.length - a.members.length || b.games - a.games);
  const overlaps = (a, b) => a.members.some((i) => b.members.includes(i));
  let best = [];
  let bestGames = 0;
  for (const group of candidates) {
    if (group.members.length < candidates[0].members.length) break;
    const partner = candidates.find((other) => !overlaps(group, other));
    const choice = partner ? [group, partner] : [group];
    const games = group.games + (partner?.games ?? 0);
    if (choice.length > best.length || (choice.length === best.length && games > bestGames)) {
      best = choice;
      bestGames = games;
    }
  }
  return best.map((group) => ({
    ...group,
    ambiguous: candidates.some((other) => other !== group &&
      other.members.length === group.members.length && overlaps(group, other)),
  }));
}

function TeamParty({ block, duos }) {
  const ids = block.players.map((player) => player.puuid);
  const pairs = new Map();
  for (const duo of duos) {
    if (duo.side !== block.side || !(duo.games >= 3) || !duo.firstPuuid || !duo.secondPuuid) continue;
    const a = ids.indexOf(duo.firstPuuid);
    const b = ids.indexOf(duo.secondPuuid);
    if (a < 0 || b < 0 || a === b) continue;
    const key = `${Math.min(a, b)}-${Math.max(a, b)}`;
    if (!pairs.has(key) || pairs.get(key).games < duo.games) pairs.set(key, duo);
  }

  const pending = block.players.some((player) => player.scout?.status === "pending");
  if (!pairs.size) {
    return (
      <div className="duo-callout-bar">
        {pending ? "Checking history…" : "No repeat pairs found in available history"}
      </div>
    );
  }

  const rows = [...pairs.values()];
  const groups = teamGroups(ids, pairs);
  const groupedPairs = groups.reduce((sum, { members }) => sum + members.length * (members.length - 1) / 2, 0);
  const labels = { 2: "duo", 3: "trio", 4: "four-stack", 5: "five-stack" };
  return (
    <details className="duo-callout-bar">
      <summary>
        {groups.map(({ members, ambiguous, games }) => {
          const size = members.length;
          const names = members.map((i) => block.players[i].championName || block.players[i].riotId || "Picking");
          return (
            <span className="party-group" key={members.join("-")}>
              <strong>{ambiguous ? "Possible" : "Likely"} {labels[size]}</strong>
              {" · "}
              {size === 5 ? "All 10 pairs played together 3+ times" : names.join(" + ")}
              {size === 2 && ` (${games} games)`}
            </span>
          );
        })}
        {pairs.size > groupedPairs && <span> · {pairs.size} repeat pairs total</span>}
        {pending && <span> · Checking history…</span>}
      </summary>
      <p>Each pair played 3+ games as teammates, possibly in different matches. Current parties are unconfirmed.</p>
      <ul>
        {rows.map(({ first, second, games, firstPuuid, secondPuuid }) => (
          <li key={`${firstPuuid}-${secondPuuid}`}>
            {first} + {second} <span className="duo-pair-mark">{games} games</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function flatPlayerRowKey(player) {
  return `${player.puuid || player.riotId || player.championName}-${player.championName}`;
}

function FlatPlayerList({ players, avoidList = [] }) {
  const [openLinksKey, setOpenLinksKey] = useState(null);
  return (
    <ul className="scout-list">
      {players.map((player, index) => {
        const rowKey = flatPlayerRowKey(player);
        return (
          <li key={rowKey}>
            <PlayerRow
              player={player}
              rowKey={rowKey}
              avoidList={avoidList}
              linksOpenUp={index >= players.length - 2}
              openLinksKey={openLinksKey}
              setOpenLinksKey={setOpenLinksKey}
            />
          </li>
        );
      })}
    </ul>
  );
}

function rankLine(label, text, tier) {
  const display = text && text !== "—" ? text : "Unranked";
  return (
    <div className="scout-rank-line">
      <span className="scout-rank-q">{label}</span>
      <span className={`scout-rank-value ${rankTierClass(text, tier)}`} title={display}>{display}</span>
    </div>
  );
}

function playerSignalTags(scout) {
  return (scout.tags || []).filter(
    (tag) =>
      !tag.id.endsWith("-streak") && !["hot-form", "cold-form"].includes(tag.id),
  );
}

function playerStreakTag(scout) {
  return (scout.tags || []).find((tag) => tag.id.endsWith("-streak")) || null;
}

function champRecordLine(scout, championName) {
  const recordBadge = scout.tags?.some((tag) => ["weak-champ", "specialist"].includes(tag.id));
  if (recordBadge || !scout.champion || scout.champion.games <= 0) return null;
  return `${scout.champion.wins}W–${scout.champion.losses}L on ${championName || "champ"}`;
}

function formRecentDisplay(scout, form) {
  if (form && form.games) {
    const pct = Math.round((form.wins / form.games) * 100);
    return {
      text: `${form.shortText} · ${pct}%`,
      title: `Last ${form.games} games`,
    };
  }
  if (scout.status === "pending") {
    return { text: "Loading…", title: scout.reason || "Fetching match history" };
  }
  if (scout.reason) {
    return { text: "No history", title: scout.reason };
  }
  return { text: "—", title: "" };
}

function PlayerLinks({ player, rowKey, openLinksKey, setOpenLinksKey, openUp }) {
  const items = [
    ["OP.GG", player.links?.opgg],
    ["U.GG", player.links?.ugg],
    ["LoG", player.links?.log],
  ];
  const enabled = Boolean(player.linksEnabled);
  const hasLinks = enabled && items.some(([, url]) => url);
  const open = openLinksKey === rowKey;
  const rootRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = () => setOpenLinksKey(null);
    const onPointerDown = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) close();
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, setOpenLinksKey]);

  if (!hasLinks) {
    return <div className="scout-cell scout-cell-links scout-cell-links-empty" aria-hidden="true" />;
  }

  const openLink = (url) => {
    setOpenLinksKey(null);
    window.mayhem.openExternal(url);
  };

  return (
    <div className={`scout-cell scout-cell-links${open ? " is-open" : ""}`} ref={rootRef}>
      <button
        type="button"
        className="scout-links-toggle"
        aria-label="Profile links"
        aria-expanded={open ? "true" : "false"}
        onClick={() => setOpenLinksKey(open ? null : rowKey)}
      >
        ⋯
      </button>
      {open ? (
        <div className={`scout-links-popover${openUp ? " open-up" : ""}`} role="menu">
          {items.map(([label, url]) => (
            <button
              key={label}
              type="button"
              className="link-chip"
              role="menuitem"
              disabled={!url}
              onClick={() => openLink(url)}
            >
              {label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function PlayerBadgeSlot({ scout, badges }) {
  const shared = (scout.shared || []).slice(0, 2);
  const chips = [];
  if (scout.lastGame?.label) {
    chips.push(
      <span
        key="last-game"
        className="scout-inline-tag tone-last-game"
        title={`Played ${scout.lastGame.championName} last game (${scout.lastGame.relation})`}
      >
        {scout.lastGame.label}
      </span>,
    );
  }
  for (const line of shared) {
    chips.push(
      <span key={line} className="scout-inline-tag" title={line}>
        {line}
      </span>,
    );
  }
  for (const tag of badges) {
    chips.push(
      <span
        key={tag.id}
        className={`scout-inline-tag ${scoutTagToneClass(tag.tone)}`}
        title={tag.proof}
      >
        {tag.label}
      </span>,
    );
  }
  return (
    <div className="scout-badge-line">
      {chips}
    </div>
  );
}

function AvoidButton({ player, avoidList }) {
  if (!player || player.you || player.hidden || player.anonymous) return null;
  if (!player.puuid && !(player.riotId && player.riotId.trim() && player.riotId.trim() !== "#")) return null;
  const entry = findAvoided(avoidList || [], player);
  const name = player.riotId || "this player";
  const label = entry ? `Avoided: ${name}. Click to remove from your avoid list` : `Add ${name} to your avoid list`;
  const toggle = async () => {
    if (entry) await window.mayhem?.avoidRemove?.({ key: entryKey(entry) });
    else await window.mayhem?.avoidAdd?.({ player: { puuid: player.puuid || "", riotId: player.riotId || "", gameName: player.gameName || "", tagLine: player.tagLine || "", championName: player.championName || "" } });
  };
  return (
    <button
      type="button"
      className={`scout-avoid-toggle${entry ? " is-avoided" : ""}`}
      aria-pressed={entry ? "true" : "false"}
      aria-label={label}
      title={entry ? "Avoided · click to remove" : "Add to avoid list"}
      onClick={toggle}
    >
      <UserX size={15} aria-hidden="true" />
    </button>
  );
}

function PlayerRow({ player, rowKey, openLinksKey, setOpenLinksKey, linksOpenUp, avoidList = [] }) {
  const scout = player.scout || {};
  const riotId = player.riotId?.trim();
  const identity = player.hidden
    ? "Hidden · Streamer Mode"
    : player.anonymous
      ? "Anonymous"
      : !riotId || riotId === "#" ? "Unknown" : riotId;
  const badges = playerSignalTags(scout);
  const streak = playerStreakTag(scout);
  const form = scout.form;
  const recent = formRecentDisplay(scout, form);
  const champRecord = champRecordLine(scout, player.championName);
  const kdaScope = form?.scope || "All modes";
  const kdaValue =
    form && form.kdaGames > 0 && Number.isFinite(form.kda) ? form.kda.toFixed(1) : null;
  return (
    <article
      className={`scout-panel-grid scout-row${player.you ? " is-you" : ""}`}
    >
      <div className="scout-cell scout-cell-player">
        <Icon
          src={portraitUrl(player.championId)}
          name={player.championName}
          className={`portrait scout-portrait${player.you ? " you-ring" : ""}${player.championHovering ? " is-hovering" : ""}`}
        />
        <div className="scout-player-copy">
          <div className="scout-champ-line">
            <span className={`scout-champ-name${player.championHovering ? " is-hovering" : ""}`}>{player.championName || "Unknown"}</span>
            {player.championHovering ? <span className="scout-hovering-chip">Hovering</span> : null}
            {player.you ? <span className="you-chip">You</span> : null}
          </div>
          <div className="scout-riot" title={identity}>{identity}</div>
          <div className="scout-record-line">
            {champRecord && (
              <span className="scout-meta-item">{champRecord}</span>
            )}
          </div>
        </div>
      </div>
      <div className="scout-cell scout-cell-rank">
        {rankLine("Solo", player.solo, player.soloTier)}
        {rankLine("Flex", player.flex, player.flexTier)}
      </div>
      <div className="scout-cell scout-cell-form">
        <span
          className={`scout-form-recent mono${recent.text === "No history" ? " scout-form-recent--muted" : ""}`}
          title={recent.title || undefined}
        >
          {recent.text}
        </span>
        <div className="scout-form-streak">
          {streak && (
            <span className={`form-streak ${streak.id}`} title={streak.proof}>
              {streak.label}
            </span>
          )}
        </div>
        <div className="scout-form-kda">
          {kdaValue && (
            <span
              className={`scout-kda-pill mono ${kdaStrengthClass(form.kda)}`}
              title={`${kdaScope} · ${kdaValue} KDA over ${form.kdaGames} games`}
            >
              {kdaScope} {kdaValue} KDA
            </span>
          )}
        </div>
      </div>
      <div className="scout-cell scout-cell-actions">
        <AvoidButton player={player} avoidList={avoidList} />
        <PlayerLinks
          player={player}
          rowKey={rowKey}
          openLinksKey={openLinksKey}
          setOpenLinksKey={setOpenLinksKey}
          openUp={linksOpenUp}
        />
      </div>
      <PlayerBadgeSlot scout={scout} badges={badges} />
    </article>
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
  if (!funBuilds) {
    return (
      <div className="fun-builds-page">
        <PageHeading icon={Compass} title="Fun Builds" />
        <div className="waiting" role="status">Loading champions, augments and builds…</div>
      </div>
    );
  }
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
        <PageHeading icon={Compass} title="Fun Builds">
          Community builds · Patch {patch}
        </PageHeading>
        <div className="fun-builds-toolbar">
          <div className="fun-builds-search">
            <Search size={15} />
            <input
              ref={searchRef}
              type="search"
              className="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search champions, augments or items"
              aria-label="Search champions, augments or items"
            />
          </div>
          <div className="seg" role="group" aria-label="Browse by">
            <button type="button" className={`seg-btn${mode === "champion" ? " active" : ""}`} aria-pressed={mode === "champion"} onClick={() => onMode("champion")}>
              Champions
            </button>
            <button type="button" className={`seg-btn${mode === "augment" ? " active" : ""}`} aria-pressed={mode === "augment"} onClick={() => onMode("augment")}>
              Augments
            </button>
          </div>
        </div>
      </header>
      {!rows.length ? (
        <div className="waiting history-empty">
          <Search size={32} aria-hidden="true" />
          <h2 role="status">No {mode === "champion" ? "champions" : "augments"} found</h2>
          <p>Try a different name or switch categories.</p>
          {query && <button className="btn-gold" onClick={() => { setQuery(""); searchRef.current?.focus(); }}>Clear search</button>}
        </div>
      ) : <div className="fun-builds-split">
        <div className="fun-builds-list" ref={listRef}>
          <div className="catalog-count" role="status">{rows.length} {mode === "champion" ? "champion" : "augment"}{rows.length !== 1 && "s"}</div>
          {rows.map((row) => (
            <button
              key={row.name}
              type="button"
              className={`fun-builds-row list-row${row.name === nextSelected ? " active" : ""}`}
              aria-pressed={row.name === nextSelected}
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
          ))}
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
            <p className="champ-meta fun-builds-empty">No Fun Builds match this selection.</p>
          )}
        </div>
      </div>}
    </div>
  );
}

// Component order steps as item icons. New plans carry stepItems; older string
// steps ("Sword ×2 → Boots") are split and matched to known plan items by name.
function componentOrderSteps(plan) {
  if (!plan) return [];
  if (Array.isArray(plan.stepItems) && plan.stepItems.length) {
    return plan.stepItems.map((step) => (step || []).map((item) => ({
      id: item.gameItemId || item.id,
      name: item.name || "",
      icon: item.icon || "",
      count: Number(item.count) || 1,
    })));
  }
  const known = new Map();
  for (const item of [...(plan.items?.final || []), ...(plan.items?.starter || []), ...(plan.items?.core || [])]) {
    const name = String(item.name || "").replace(/\s*×\s*\d+$/, "").trim().toLowerCase();
    if (name && !known.has(name)) known.set(name, item);
  }
  return (plan.steps || []).map((step) => String(step).split("→").map((part) => {
    const text = part.trim();
    const match = text.match(/^(.*?)\s*×\s*(\d+)$/);
    const name = (match ? match[1] : text).trim();
    const found = known.get(name.toLowerCase());
    return {
      id: found ? (found.gameItemId || found.id) : "",
      name,
      icon: found?.icon || "",
      count: match ? Number(match[2]) : 1,
    };
  }).filter((item) => item.name));
}

function ComponentOrder({ plan }) {
  const steps = componentOrderSteps(plan);
  if (!steps.length) return null;
  return (
    <details className="component-order">
      <summary>View component order</summary>
      <ol className="component-steps">
        {steps.map((step, i) => (
          <li className="component-step" key={i}>
            <span className="component-step-label">{i || "Start"}</span>
            <span className="component-step-icons">
              {step.map((item, j) => {
                const label = item.count > 1 ? item.name + " x" + item.count : item.name;
                return (
                  <span className="component-step-part" key={j}>
                    {j ? <ChevronRight className="component-chevron" size={14} aria-hidden="true" /> : null}
                    {item.id || item.icon ? (
                      <span className="component-icon" title={label} role="img" aria-label={label}>
                        <Icon src={item.icon || itemUrl(item.id)} name={item.name} />
                        {item.count > 1 ? <span className="component-qty" aria-hidden="true">x{item.count}</span> : null}
                      </span>
                    ) : (
                      <span className="component-icon-missing" title={label}>{label}</span>
                    )}
                  </span>
                );
              })}
            </span>
          </li>
        ))}
      </ol>
    </details>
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
            Add item set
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
          {build.plan?.steps?.length || build.plan?.stepItems?.length ? <ComponentOrder plan={build.plan} /> : null}
          <div className="item-row final-items">
            {items.map((item) => (
              <ItemTile key={item.gameItemId || item.name} item={item} />
            ))}
          </div>
        </section>
      ) : null}
      {status ? <p role="status" className="champ-meta fun-build-status">{status}</p> : null}
    </article>
  );
}

function RecapsView({ account, year, settings, connected, roster, persist, sidebarCollapsed }) {
  const surfaceRef = useRef(null);
  const [yearSel, setYearSel] = useState(year || YEARIN_CURRENT_YEAR);
  const [riotInput, setRiotInput] = useState("");
  const [region, setRegion] = useState("");
  const [formStatus, setFormStatus] = useState("");
  const [embedPhase, setEmbedPhase] = useState("idle");
  const [embedMessage, setEmbedMessage] = useState("");
  const [editing, setEditing] = useState(false);
  const [sessionConfirmed, setSessionConfirmed] = useState(() =>
    Boolean(savedYearInAccount(settings)),
  );
  const draftDirtyRef = useRef(false);
  const requestRef = useRef(null);
  const signature = recapsLoadSignature(settings, yearSel);
  const saved = (settings && settings.yearInLol) || {};
  const embedReady = recapsEmbedReady({ settings, sessionConfirmed, editing });
  const showSetup = shouldShowRecapsSetup({ settings, sessionConfirmed, editing });
  const showNativeEmbed = recapsNativeContentVisible({ embedReady, showSetup, embedPhase });
  const displayAccount = savedYearInAccount(settings) || account;

  useEffect(() => {
    if (sessionConfirmed) return;
    if (savedYearInAccount(settings)) setSessionConfirmed(true);
  }, [settings, sessionConfirmed]);

  useEffect(() => {
    if (!shouldSyncRecapsDraft({ editing, draftDirty: draftDirtyRef.current })) return;
    const draft = draftFromSources({ account, settings, roster });
    setRiotInput(draft.riotInput);
    setRegion(draft.region);
  }, [account, settings, roster, editing]);

  useEffect(() => {
    if (year) setYearSel(year);
  }, [year]);

  const measure = () => {
    const el = surfaceRef.current;
    if (!el || !window.mayhem) return;
    const rect = el.getBoundingClientRect();
    window.mayhem.yearInSetBounds({
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    });
  };

  useEffect(() => {
    if (!window.mayhem) return undefined;
    window.mayhem.yearInSetVisible(true);
    measure();
    const el = surfaceRef.current;
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => measure()) : null;
    if (el && observer) observer.observe(el);
    const offMeasure = window.mayhem.onYearInMeasure?.(() => measure());
    window.addEventListener("resize", measure);
    return () => {
      window.mayhem.yearInSetVisible(false);
      observer?.disconnect();
      offMeasure?.();
      window.removeEventListener("resize", measure);
    };
  }, []);

  useEffect(() => {
    const t = setTimeout(measure, 280);
    return () => clearTimeout(t);
  }, [sidebarCollapsed]);

  useEffect(() => {
    if (!window.mayhem?.yearInSetContentVisible) return undefined;
    window.mayhem.yearInSetContentVisible(showNativeEmbed);
    return () => {
      window.mayhem.yearInSetContentVisible(false);
    };
  }, [showNativeEmbed]);

  function requestRecap(reload = false) {
    return runRecapRequest(requestRef, signature,
      () => reload ? window.mayhem.yearInReload() : window.mayhem.yearInLoad({ year: yearSel }),
      (phase, message) => {
        setEmbedPhase(phase);
        setEmbedMessage(message);
      },
    );
  }

  useEffect(() => {
    if (!shouldTriggerRecapsLoad({ signature, editing, embedReady })) return;
    if (requestRef.current?.signature !== signature) requestRecap();
  }, [signature, yearSel, editing, embedReady]);

  async function saveAccount() {
    const parsed = parseRiotIdInput(riotInput);
    if (!parsed) {
      setFormStatus("Enter your Riot ID as Name#TAG.");
      return;
    }
    setFormStatus("");
    draftDirtyRef.current = false;
    await persist({
      yearInLol: {
        gameName: parsed.gameName,
        tagLine: parsed.tagLine,
        region: String(region || "").trim().toLowerCase(),
      },
    });
    setSessionConfirmed(true);
    setEditing(false);
  }

  async function chooseYear(nextYear) {
    if (nextYear === yearSel) return;
    setYearSel(nextYear);
    setFormStatus("");
    await persist({ yearInLolYear: nextYear });
  }

  function cancelAccountEdit() {
    const draft = recapsCancelEditDraft({ account, settings });
    draftDirtyRef.current = false;
    setRiotInput(draft.riotInput);
    setRegion(draft.region);
    setFormStatus("");
    setEditing(false);
  }

  const setupHint =
    account && account.source === "roster"
      ? "Using the Riot ID from your current game."
      : account && account.source === "lcu"
        ? "Using the signed-in League client account."
        : connected
          ? "Enter your Riot ID if League hasn’t filled it in yet."
          : "Enter your Riot ID or sign in to League.";

  return (
    <div className="recaps-page" onScroll={measure}>
      <header className="recaps-toolbar panel">
        <div className="recaps-toolbar-top">
          <PageHeading icon={Sparkles} title="Year in LoL" />
          <div className="recaps-actions">
            <button
              type="button"
              className="btn-ghost"
              title="Reload recap"
              aria-label="Reload recap"
              disabled={!embedReady || embedPhase === "loading"}
              onClick={() => requestRecap(embedPhase === "ready")}
            >
              <RotateCw size={16} />
            </button>
            <button
              type="button"
              className="btn-ghost"
              title="Open in browser"
              aria-label="Open in browser"
              disabled={!embedReady}
              onClick={() => window.mayhem?.yearInOpenExternal()}
            >
              <ExternalLink size={16} />
            </button>
          </div>
        </div>
        <div className="seg recaps-years" role="group" aria-label="Recap year">
          {YEARIN_RECAP_YEARS.map((y) => (
            <button
              key={y}
              type="button"
              className={`seg-btn${yearSel === y ? " active" : ""}`}
              aria-pressed={yearSel === y}
              onClick={() => chooseYear(y)}
            >
              {y}
            </button>
          ))}
        </div>
        {showSetup ? (
          <div className="recaps-setup">
            <p className="champ-meta recaps-setup-hint">{setupHint}</p>
            <div className="recaps-fields">
              <input
                className="recaps-input"
                type="text"
                placeholder="Name#TAG"
                aria-label="Riot ID"
                value={riotInput}
                onChange={(e) => {
                  draftDirtyRef.current = true;
                  setRiotInput(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") saveAccount();
                }}
              />
              <select
                className="recaps-select"
                value={region}
                onChange={(e) => {
                  draftDirtyRef.current = true;
                  setRegion(e.target.value);
                }}
                aria-label="Region"
              >
                <option value="">Region</option>
                {YEARIN_REGIONS.map((code) => (
                  <option key={code} value={code}>
                    {code.toUpperCase()}
                  </option>
                ))}
              </select>
              <button type="button" className="btn-gold" onClick={saveAccount}>
                Load recap
              </button>
              {editing && (sessionConfirmed || hasSavedYearInAccount(settings)) ? (
                <button type="button" className="btn-ghost recaps-cancel" onClick={cancelAccountEdit}>
                  Cancel
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="recaps-account-row">
            <p className="recaps-account-line">
              <span className="recaps-account-id">{displayAccount?.riotId || riotInput}</span>
              {displayAccount?.region || region ? (
                <span className="recaps-account-region">
                  {(displayAccount?.region || region).toUpperCase()}
                </span>
              ) : null}
            </p>
            <button
              type="button"
              className="link-chip recaps-edit"
              onClick={() => {
                draftDirtyRef.current = false;
                const draft = recapsCancelEditDraft({ account, settings });
                setRiotInput(draft.riotInput);
                setRegion(draft.region);
                setEditing(true);
              }}
            >
              Change account
            </button>
          </div>
        )}
        {formStatus ? <p className="champ-meta recaps-status" role="status">{formStatus}</p> : null}
      </header>
      <div
        ref={surfaceRef}
        className={`recaps-surface${embedReady ? "" : " recaps-surface-empty"}`}
        aria-label="YearIn.LoL recap"
        aria-busy={embedPhase === "loading" ? "true" : "false"}
      >
        {!embedReady ? (
          <div className="waiting recaps-empty">
            <strong>{yearSel}</strong>
            <h2>Your season in League</h2>
            <p>Choose a year and load your account to see your YearIn.LoL recap.</p>
          </div>
        ) : embedPhase === "loading" ? (
          <div className="waiting recaps-overlay" role="status">
            <p>Loading your {yearSel} recap…</p>
          </div>
        ) : embedPhase === "error" ? (
          <div className="waiting recaps-overlay recaps-error" role="alert">
            <p>{embedMessage || "Couldn't load recap."}</p>
            <div className="recaps-error-actions">
              <button type="button" className="btn-gold" onClick={() => requestRecap()}>
                Retry
              </button>
              <button type="button" className="btn-ghost recaps-open-ext" onClick={() => window.mayhem?.yearInOpenExternal()}>
                Open in browser
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Appearance() {
  const [choice, setChoice] = useState(() => {
    const { theme = "classic", mode = "system" } = globalThis.document?.documentElement.dataset || {};
    return { theme, mode };
  });

  function choose(patch) {
    const next = { ...choice, ...patch };
    setAppearance(next);
    setChoice(next);
  }

  return (
    <section className="panel appearance" id="appearance" tabIndex={-1} aria-labelledby="appearance-title">
      <h2 className="kicker" id="appearance-title">Appearance</h2>
      <div className="setting-row">
        <div>Theme</div>
        <div className="theme-options" role="group" aria-label="Theme">
          {["classic", "rift"].map(theme => (
            <button key={theme} type="button" aria-pressed={choice.theme === theme}
              onClick={() => choose({ theme })}>
              <span className="swatch" data-theme={theme} aria-hidden="true" />
              {theme === "classic" ? "Classic" : "Rift"}
              {theme === choice.theme && <Check size={14} aria-hidden="true" />}
            </button>
          ))}
        </div>
      </div>
      <div className="setting-row">
        <div>Color mode<div className="champ-meta">System follows your device’s light or dark setting.</div></div>
        <div className="seg" role="group" aria-label="Color mode">
          {[["system", "System", Monitor], ["light", "Light", Sun], ["dark", "Dark", Moon]].map(([mode, label, Icon]) => (
            <button key={mode} type="button" className="seg-btn" aria-pressed={choice.mode === mode}
              onClick={() => choose({ mode })}>
              <Icon size={15} aria-hidden="true" /> {label}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

function recapSettings(input, region) {
  const parsed = parseRiotIdInput(input);
  if (input.trim() && !parsed) return null;
  return { gameName: parsed?.gameName || "", tagLine: parsed?.tagLine || "", region };
}

function AvoidListSettings({ avoidList }) {
  const list = avoidList || [];
  const [drafts, setDrafts] = useState({});
  const when = (value) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString();
  };
  const saveNote = (key) => {
    if (!(key in drafts)) return;
    window.mayhem?.avoidNote?.({ key, note: drafts[key] });
    setDrafts((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
  };
  return (
    <section className="panel" id="avoid-list" tabIndex={-1}>
      <h2 className="kicker">Avoid list</h2>
      <p className="champ-meta">Players you add with the Avoid button on the Players screen. You get a red alert when one of them is on your team or the enemy team.</p>
      {list.length === 0 ? (
        <p className="champ-meta avoid-empty">No players on your avoid list.</p>
      ) : (
        <ul className="avoid-settings-list">
          {list.map((entry) => {
            const key = entryKey(entry);
            return (
              <li key={key} className="avoid-settings-row">
                <div className="avoid-settings-who">
                  <strong>{entry.riotId || "Unknown player"}</strong>
                  <span className="champ-meta">
                    {[entry.champion, entry.addedAt ? `Added ${when(entry.addedAt)}` : ""].filter(Boolean).join(" · ")}
                  </span>
                </div>
                <input
                  className="avoid-settings-note"
                  type="text"
                  maxLength={140}
                  placeholder="Reason (optional)"
                  aria-label={`Reason for avoiding ${entry.riotId || "player"}`}
                  value={key in drafts ? drafts[key] : entry.note || ""}
                  onChange={(event) => setDrafts((current) => ({ ...current, [key]: event.target.value }))}
                  onBlur={() => saveNote(key)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                  }}
                />
                <button type="button" className="btn-ghost avoid-settings-remove" onClick={() => window.mayhem?.avoidRemove?.({ key })}>
                  Remove
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function SettingsView({ settings, connected, persist, itemSetStatus, setItemSetStatus, update, appVersion, avoidList }) {
  const next = settings || {};
  const [draft, setDraft] = useState(null);
  const [accountStatus, setAccountStatus] = useState("");
  const saving = accountStatus === "Saving…";
  const saved = next.yearInLol || {};
  const { riotInput, region } = draft || {
    riotInput: saved.gameName && saved.tagLine ? saved.gameName + "#" + saved.tagLine : "",
    region: saved.region || "",
  };
  const account = recapSettings(riotInput, region);
  return (
    <div className="page">
      <PageHeading icon={Settings} title="Settings" />
      <nav className="settings-index" aria-label="Settings sections">
        {["Appearance", "Account", "Updates", "Imports", "Champ select", "Overlay", "Startup", "Cleanup"].map(label => (
          <button key={label} type="button" onClick={() => {
            const section = document.getElementById(label.toLowerCase().replace(" ", "-"));
            section?.focus({ preventScroll: true });
            section?.scrollIntoView({ block: "start" });
          }}>{label}</button>
        ))}
      </nav>
      <div className="settings-sections">
        <Appearance />
        <section className="panel" id="account" tabIndex={-1}>
          <h2 className="kicker">Year in LoL account</h2>
          <div className="champ-meta" style={{ marginBottom: 12 }}>
            Enter your Riot ID as Name#TAG, or leave it blank to use your current game.
          </div>
          <form
            className="recaps-fields settings-recaps"
            onSubmit={async event => {
              event.preventDefault();
              if (!draft || !account || saving) return;
              setAccountStatus("Saving…");
              try {
                await persist({ yearInLol: account });
                setDraft(null);
                setAccountStatus(account.gameName ? "Account saved." : "Saved Riot ID cleared.");
              } catch {
                setAccountStatus("Couldn’t save the account. Try again.");
              }
            }}
          >
            <input
              className="recaps-input"
              type="text"
              aria-label="Riot ID for Year in LoL"
              placeholder="Name#TAG"
              value={riotInput}
              aria-invalid={!account}
              readOnly={saving}
              onChange={event => {
                setAccountStatus("");
                setDraft({ riotInput: event.target.value, region });
              }}
            />
            <select
              className="recaps-select"
              value={region}
              disabled={saving}
              onChange={event => {
                setAccountStatus("");
                setDraft({ riotInput, region: event.target.value });
              }}
              aria-label="Year in LoL region"
            >
              <option value="">Region</option>
              {YEARIN_REGIONS.map(code => (
                <option key={code} value={code}>{code.toUpperCase()}</option>
              ))}
            </select>
            <button type="submit" className="btn-gold" disabled={!draft || !account || saving}>Save account</button>
          </form>
          {accountStatus && <p role="status" className="champ-meta recaps-status">{accountStatus}</p>}
        </section>
        <section className="panel" id="updates" tabIndex={-1}>
          <h2 className="kicker">Updates</h2>
          <div className="setting-row">
            <div>
              <div>Mayhem Notes {update?.currentVersion || appVersion || ""}</div>
              <div className="champ-meta">
                {update?.message || "Checks for updates at startup."}
              </div>
            </div>
            <button
              type="button"
              className="btn-gold"
              disabled={update?.checking || update?.status === "downloading"}
              onClick={() => window.mayhem.checkUpdates()}
            >
              Check for updates
            </button>
          </div>
          <UpdateBanner update={update} className="setting-row" />
        </section>
        <section className="panel" id="imports" tabIndex={-1}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 className="kicker">Automatic imports</h2>
            <span className="champ-meta" id="client-pill">
              {connected ? "League client connected" : "Waiting for League client"}
            </span>
          </div>
          <div className="setting-row">
            <div>
              <div>Auto-import runes and spells</div>
              <div className="champ-meta">Apply runes and spells in champ select.</div>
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
              <div className="champ-meta">Apply the recommended rune page in champ select.</div>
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
              <div className="champ-meta">Set Flash and the recommended second spell before lock-in.</div>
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
              <div className="champ-meta">Add builds for your champion to the in-game shop. If they don’t all fit, Mayhem Notes retries with just the selected build.</div>
            </div>
            <Switch
              on={next.autoAddItemSets === true}
              label="Auto-add item sets"
              onToggle={() => persist({ autoAddItemSets: !(next.autoAddItemSets === true) })}
            />
          </div>
        </section>
        <AvoidListSettings avoidList={avoidList} />
        <section className="panel" id="champ-select" tabIndex={-1}>
          <h2 className="kicker">Champ select</h2>
          <div className="setting-row">
            <div>
              <div>Bring window forward for champion choices</div>
              <div className="champ-meta">Show Mayhem Notes over League when ARAM Mayhem offers two or three champions.</div>
            </div>
            <Switch
              label="Foreground on Mayhem champion choices"
              on={next.foregroundChampSelectOffer !== false}
              onToggle={() => persist({ foregroundChampSelectOffer: next.foregroundChampSelectOffer === false })}
            />
          </div>
        </section>
        <section className="panel" id="overlay" tabIndex={-1}>
          <h2 className="kicker">In-game overlay</h2>
          <div className="setting-row">
            <div>Lobby scouting<div className="champ-meta">Show player ranks during champ select and loading. Press Ctrl+Shift+L to show or hide the panel.</div></div>
            <Switch label="Lobby scouting" on={next.showScoutPanel !== false} onToggle={()=>persist({showScoutPanel:next.showScoutPanel===false})}/>
          </div>
          <div className="setting-row">
            <div>
              <div>Skill level-up highlight</div>
              <div className="champ-meta">Highlight which ability to level up next.</div>
            </div>
            <Switch
              on={next.showSkillLevelUp !== false}
              label="Skill level-up highlight"
              onToggle={() => persist({ showSkillLevelUp: !(next.showSkillLevelUp !== false) })}
            />
          </div>
        </section>
        <section className="panel" id="startup" tabIndex={-1}>
          <h2 className="kicker">Startup &amp; tray</h2>
          <div className="setting-row">
            <div>
              <div>Start with Windows</div>
              <div className="champ-meta">Launch minimized to the system tray when Windows starts so in-game overlays work without opening the window.</div>
            </div>
            <Switch
              on={next.startWithWindows === true}
              label="Start with Windows"
              onToggle={() => persist({ startWithWindows: !(next.startWithWindows === true) })}
            />
          </div>
          <div className="setting-row">
            <div>
              <div>Runs in the system tray</div>
              <div className="champ-meta">Closing the window keeps Mayhem Notes running quietly in the tray so overlays keep working. Use Quit in the tray menu to exit.</div>
            </div>
          </div>
        </section>
        <section className="panel cleanup" id="cleanup" tabIndex={-1}>
          <h2 className="kicker">Item set cleanup</h2>
          <div className="setting-row">
            <div>
              <div>Remove Mayhem Notes item sets</div>
              <div className="champ-meta">This keeps your personal item sets and rune pages.</div>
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
            <div>Blitz item sets<div className="champ-meta">Back up and remove sets with “Blitz” as a separate word in the title.</div></div>
            <button className="btn-gold" onClick={async()=>setItemSetStatus((await window.mayhem.removeBlitzSets()).message)}>Remove Blitz sets</button>
          </div>
          {itemSetStatus ? <p role="status" className="champ-meta">{itemSetStatus}</p> : null}
        </section>
      </div>
    </div>
  );
}
