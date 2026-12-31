import { useEffect, useMemo, useRef, useState } from "react";
import {
  Binoculars,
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
} from "lucide-react";
import desktopStateApi from "../../shared/desktopState.js";
import liveGuideApi from "../../shared/liveGuide.js";
import searchBuilds from "../../shared/buildSearch.js";
import updatesApi from "../../shared/updates.js";
import localHistoryApi from "../../shared/localHistory.js";
import { resolveChampionPortraitId, championPortraitUrl } from "../../shared/championPortrait.js";
import historyExpandFetchApi from "../../shared/historyExpandFetch.js";
import benchPersonalRecordApi from "../../shared/benchPersonalRecord.js";
import championOfferViewApi from "../../shared/championOfferView.js";
import personalNotesApi from "../../shared/personalNotes.js";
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
  const [updateStatus, setUpdateStatus] = useState("");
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
            ["recaps", "Year in LoL", Sparkles],
            ["settings", "Settings", Settings],
          ].map(([id, label, IconCmp]) => (
            <button
              key={id}
              type="button"
              className={`nav-btn${tab === id ? " active" : ""}`}
              data-tab={id}
              title={label}
              aria-label={label}
              onClick={() => openTab(id)}
            >
              <IconCmp size={18} strokeWidth={1.8} aria-hidden="true" />
              <span className="nav-label">{label}</span>
            </button>
          ))}
        </nav>
        <button
          type="button"
          className="sidebar-toggle"
          onClick={toggleSidebar}
          aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {sidebarCollapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
        </button>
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

      <main className={`main view-${tab}${tab === "builds" || tab === "history" || tab === "recaps" ? " main-fill" : ""}`}>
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
            {panels.showGuide && roster.champSelect && ui.importPlan && !ui.importPlan.canImport && ui.importPlan.message ? (
              <p className="champ-meta" style={{ padding: "10px 24px 0" }}>{ui.importPlan.message}</p>
            ) : null}

            {roster.champSelect && ui.champSelect?.offer && (
              <ChampionOffer key={ui.champSelect.offer.key} offer={ui.champSelect.offer} />
            )}
            <BenchStrip
              roster={roster}
              mode={ui.mode}
              options={ui.benchOptions || []}
            />

            {panels.showGuide && (
              <div id="live-guide">
                {roster.waiting && !build?.ok ? (
                  <div className="waiting">Start a match to see your build guide here.</div>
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
                {canScoutPlayers(roster) ? (
                  <PlayersView roster={roster} />
                ) : (
                  <div className="waiting">{roster.message || "Start a match to scout players."}</div>
                )}
              </div>
            )}
          </section>
        )}

        {tab === "history" && (
          <HistoryView matches={ui.matchHistory || []} />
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
    <div className="waiting">{emptyMessage}</div>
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
              <p className="champ-meta">No other Fun Builds available for this champion.</p>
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
      <p className="champ-meta">Type an augment name and press Enter. Click an augment to remove it.</p>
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
          <span className="champ-meta">No augments added yet.</span>
        )}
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
      ) : (
        <p className="champ-meta" style={{ marginTop: 10 }}>{synergy?.emptyText || "Add your picks to see augment pairings."}</p>
      )}
    </article>
  );
}

const matchDate = new Intl.DateTimeFormat(undefined, {
  month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit",
});

function historyAugmentLabel(augment) {
  if (augment?.name) return augment.name;
  const id = String(augment?.augmentId || "");
  if (!id) return "";
  if (id.includes("_")) {
    return id.replace(/_/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
  }
  return id;
}

async function requestHistoryGameDetail(gameId, match) {
  if (typeof window === "undefined" || !window.mayhem?.fetchHistoryGame) return null;
  return window.mayhem.fetchHistoryGame({ gameId, match });
}

function HistoryBoardPlayerRow({ player }) {
  const damage = player.damage;
  const pct = Number.isFinite(player.damagePct) ? player.damagePct : 0;
  return (
    <div className={`history-board-row${player.you ? " is-you" : ""}`}>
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
          <strong>{player.championName}</strong>
          {player.you ? <span className="history-board-you">You</span> : null}
          {player.riotId ? <span className="history-board-riot">{player.riotId}</span> : null}
        </div>
        {player.augments?.length ? (
          <div className="history-board-augments">
            {player.augments.map((augment, index) => (
              <span key={index} className="history-aug-pill">{historyAugmentLabel(augment)}</span>
            ))}
          </div>
        ) : null}
      </div>
      <strong className="history-board-kda">{kdaLabel(player)}</strong>
      <div className="history-board-damage">
        <span className="history-board-damage-value">{damage != null ? damage.toLocaleString() : "—"}</span>
        <span className="history-damage-bar" aria-hidden="true">
          <span style={{ width: `${pct}%` }} />
        </span>
      </div>
      <div className="history-board-items" role="group" aria-label="Items">
        {(player.items || []).slice(0, 6).map((item, index) => (
          <span key={index} title={item.name || String(item.id)} role="img" aria-label={item.name || String(item.id)}>
            <Icon src={itemUrl(item.id)} name={item.name || String(item.id)} />
          </span>
        ))}
      </div>
    </div>
  );
}

function HistoryBoardTeam({ side, team }) {
  if (!team?.players?.length) return null;
  const winLabel = team.win === true ? "Victory" : team.win === false ? "Defeat" : "";
  return (
    <section className={`history-board-team ${side}`}>
      <header className="history-board-team-head">
        <h3>{side === "ally" ? "Your team" : "Enemies"}</h3>
        {winLabel ? (
          <span className={`history-board-result ${team.win ? "win" : "loss"}`}>{winLabel}</span>
        ) : null}
      </header>
      <div className="history-board-columns" aria-hidden="true">
        <span className="history-board-col-icon" />
        <span className="history-board-col-player" />
        <span>KDA</span>
        <span>Damage</span>
        <span>Items</span>
      </div>
      {team.players.map((player, index) => (
        <HistoryBoardPlayerRow key={`${player.championName}-${player.riotId || index}`} player={player} />
      ))}
    </section>
  );
}

function HistoryScoreboard({ detail, note }) {
  if (!detail) return null;
  return (
    <div className="history-scoreboard">
      {note ? <p className="history-board-note">{note}</p> : null}
      <div className="history-board-grid">
        <HistoryBoardTeam side="ally" team={detail.ally} />
        <HistoryBoardTeam side="enemy" team={detail.enemy} />
      </div>
    </div>
  );
}

function HistoryMatch({ match }) {
  const result = match.win === true ? "win" : match.win === false ? "loss" : "";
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
  }, [open, matchRowId, gameId]);

  const fallbackNote =
    source === "fallback" || detail?.partial
      ? loadError || "Showing saved snapshot from this PC. Open League to refresh full stats."
      : loadError && loadState === "ready"
        ? loadError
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
            {match.championName}
            <span className={`history-result ${result}`}>{resultLabel(match)}</span>
            <span className="history-mode">{match.gameMode}</span>
          </span>
          <span className="history-meta">
            {match.endedAt && Number.isFinite(date.getTime()) ? <time dateTime={date.toISOString()}>{matchDate.format(date)}</time> : null}
            {seconds > 0 && Number.isFinite(seconds) && <span>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span>}
            {match.funBuildName && <span>{match.funBuildName}</span>}
          </span>
        </span>
        <span className="history-stats">
          <span>KDA <strong>{kdaLabel(match)}</strong></span>
          {match.damage != null && <span>Damage <strong>{match.damage.toLocaleString()}</strong></span>}
        </span>
        {match.items?.length ? (
          <span className="history-items" role="group" aria-label="Items">
            {match.items.slice(0, 6).map((item, i) => (
              <span key={i} title={item.name} role="img" aria-label={item.name || String(item.id)}>
                <Icon src={itemUrl(item.id)} name={item.name} />
              </span>
            ))}
          </span>
        ) : null}
        {expandable && <ChevronRight className="history-arrow" size={16} aria-hidden="true" />}
      </Row>
      {expandable && (
        <div className="history-details">
          {gameId ? (
            <>
              {loadState === "loading" && !detail && !savedDetail ? (
                <p className="history-board-status">Loading match from League client…</p>
              ) : null}
              {loadState === "error" && !detail ? (
                <p className="history-board-status error">{loadError}</p>
              ) : null}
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
              {match.augments.map((row, i) => <li key={i}>{row.name || row.augmentId}</li>)}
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

function HistoryView({ matches }) {
  return (
    <div className="history-page">
      <header className="history-head">
        <h1>Match history</h1>
        <p className="champ-meta">Saved on this PC after each game.</p>
      </header>
      <div className="history-list">
        {matches?.length ? matches.map(match => <HistoryMatch key={match.id} match={match} />) : (
          <div className="waiting history-empty">Your first completed game will appear here.</div>
        )}
      </div>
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
  return Boolean(roster.inGame || roster.champSelect);
}

function playerAccent(player, blockSide, yourSide) {
  if (player && player.you) return "accent-you";
  if (blockSide === yourSide) return "accent-ally";
  return "accent-enemy";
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

function BenchStrip({ roster, mode, options }) {
  if (!isAramChampSelect(roster, mode) || !(options || []).length) return null;
  const mayhem = modeText(mode, roster).includes("mayhem");
  const you = youPlayer(roster);
  const benchHistory = you ? you.benchHistory : { status: "unavailable" };
  return (
    <div className="bench-strip" id="champ-select-bench">
      <header className="bench-strip-head">
        <div className="kicker">{mayhem ? "ARAM Mayhem champ select" : "ARAM champ select"}</div>
        <p className="champ-meta bench-strip-sub">Compare win rates and tiers for your pick and the bench.</p>
      </header>
      <div className="bench-row">
        {options.map((option) => {
          const wrLabel = option.winRateLabel || option.winRate || "—";
          const tierLetter = option.tierLabel || option.tier || "";
          const personal = benchPersonalRecord(benchHistory, championDescriptorFromBenchOption(option));
          return (
            <div
              key={`${option.numericId}-${option.current ? "you" : "bench"}`}
              className={`bench-card${option.current ? " current" : ""}${option.best ? " best" : ""}`}
            >
              <div className="bench-card-main">
                <Icon src={portraitUrl(option.championId)} name={option.championName} className="portrait" />
                <div className="bench-copy">
                  <div className="bench-name">{option.championName || "Unknown"}</div>
                  <div className="champ-meta">{option.current ? "Your pick" : "Bench"}</div>
                </div>
                <div className="bench-stats">
                  <div className={`bench-wr mono ${benchWinRateClass(wrLabel)}`}>{wrLabel}</div>
                  <div className={`bench-tier ${benchTierClass(tierLetter)}`}>{tierLetter || "—"}</div>
                </div>
              </div>
              <div className={`bench-you-record state-${personal.state}`}>{personal.label}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function PlayersView({ roster }) {
  const blocks = teamBlocks(roster);
  const you = youPlayer(roster);
  const yourSide = you && you.team === "red" ? "red" : "blue";
  const phase = lobbyPhaseLabel(roster);
  const duos = roster.scout?.duos || [];
  return (
    <div className="lobby-page live-players-page">
      <div className="lobby-page-bar">
        <span className="phase-badge">{phase}</span>
      </div>
      <div className={`lobby-teams${blocks.length === 1 ? " single" : ""}`}>
        {blocks.map((block) => (
          <section className="lobby-team panel" key={block.side}>
            <header className="lobby-team-head">
              <h2 className="lobby-team-title">
                <span className="lobby-team-label">{block.title}</span>
                <span className="lobby-team-count">{block.players.length}</span>
              </h2>
              <TeamParty block={block} duos={duos} />
            </header>
            <div className="scout-panel-grid scout-grid-head" aria-hidden="true">
              <span className="scout-h-player">Player</span>
              <span className="scout-h-rank">Rank</span>
              <span className="scout-h-form">Form</span>
              <span className="scout-h-links">Links</span>
            </div>
            <FlatPlayerList
              players={block.players}
              blockSide={block.side}
              yourSide={yourSide}
            />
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

function FlatPlayerList({ players, blockSide, yourSide }) {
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
              linksOpenUp={index >= players.length - 2}
              openLinksKey={openLinksKey}
              setOpenLinksKey={setOpenLinksKey}
              accent={playerAccent(player, blockSide, yourSide)}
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
      <span className={`scout-rank-value ${rankTierClass(text, tier)}`}>{display}</span>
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

const SCOUT_PLACEHOLDER = "—";

function ScoutPlaceholder({ title }) {
  return (
    <span className="scout-placeholder" title={title || undefined} aria-hidden="true">
      {SCOUT_PLACEHOLDER}
    </span>
  );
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
      <span key={line} className="scout-inline-tag scout-shared-chip" title={line}>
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
      {chips.length ? chips : <ScoutPlaceholder />}
    </div>
  );
}

function PlayerRow({ player, accent, rowKey, openLinksKey, setOpenLinksKey, linksOpenUp }) {
  const scout = player.scout || {};
  const identity = player.hidden
    ? "Hidden · Streamer Mode"
    : player.anonymous
      ? "Anonymous"
      : player.riotId || "Unknown";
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
      className={`scout-panel-grid scout-row ${accent}${player.you ? " is-you" : ""}`}
    >
      <div className="scout-cell scout-cell-player">
        <Icon
          src={portraitUrl(player.championId)}
          name={player.championName}
          className={`portrait scout-portrait${player.you ? " you-ring" : ""}`}
        />
        <div className="scout-player-copy">
          <div className="scout-champ-line">
            <span className="scout-champ-name">{player.championName || "Unknown"}</span>
            {player.you ? <span className="you-chip">You</span> : null}
          </div>
          <div className="scout-riot" title={identity}>{identity}</div>
          <div className="scout-record-line">
            {champRecord ? (
              <span className="scout-meta-item">{champRecord}</span>
            ) : (
              <ScoutPlaceholder title="No recent games on this champion" />
            )}
          </div>
          <PlayerBadgeSlot scout={scout} badges={badges} />
        </div>
      </div>
      <div className="scout-cell scout-cell-rank">
        {rankLine("S", player.solo, player.soloTier)}
        {rankLine("F", player.flex, player.flexTier)}
      </div>
      <div className="scout-cell scout-cell-form">
        <span
          className={`scout-form-recent mono${recent.text === "No history" ? " scout-form-recent--muted" : ""}`}
          title={recent.title || undefined}
        >
          {recent.text}
        </span>
        <div className="scout-form-streak">
          {streak ? (
            <span className={`form-streak ${streak.id}`} title={streak.proof}>
              {streak.label}
            </span>
          ) : (
            <ScoutPlaceholder title="No active win/loss streak" />
          )}
        </div>
        <div className="scout-form-kda">
          {kdaValue ? (
            <span
              className={`scout-kda-pill mono ${kdaStrengthClass(form.kda)}`}
              title={`${kdaScope} · ${kdaValue} KDA over ${form.kdaGames} games`}
            >
              {kdaScope} {kdaValue} KDA
            </span>
          ) : (
            <ScoutPlaceholder title="KDA sample unavailable" />
          )}
        </div>
      </div>
      <PlayerLinks
        player={player}
        rowKey={rowKey}
        openLinksKey={openLinksKey}
        setOpenLinksKey={setOpenLinksKey}
        openUp={linksOpenUp}
      />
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
          <p className="champ-meta">Community builds for augments and items · Patch {patch}</p>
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
            <p className="champ-meta fun-builds-empty">No Fun Builds match this selection.</p>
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
          {build.plan?.steps?.length ? (
            <details className="component-order">
              <summary>View component order</summary>
              <ol>
                {build.plan.steps.map((step, i) => (
                  <li className="advice-row" key={i}>
                    <strong>{i || "Start"}</strong>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            </details>
          ) : null}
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
          ? "Enter your Riot ID, or open League to fill it automatically."
          : "Enter your Riot ID to load your recap.";

  return (
    <div className="recaps-page">
      <header className="recaps-toolbar panel">
        <div className="recaps-toolbar-top">
          <h1 className="recaps-title">Year in LoL</h1>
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
        <div className="seg recaps-years" role="tablist" aria-label="Recap year">
          {YEARIN_RECAP_YEARS.map((y) => (
            <button
              key={y}
              type="button"
              role="tab"
              className={`seg-btn${yearSel === y ? " active" : ""}`}
              aria-selected={yearSel === y ? "true" : "false"}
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
        {formStatus ? <p className="champ-meta recaps-status">{formStatus}</p> : null}
      </header>
      <div
        ref={surfaceRef}
        className={`recaps-surface${embedReady ? "" : " recaps-surface-empty"}`}
        aria-label="YearIn.LoL recap"
        aria-busy={embedPhase === "loading" ? "true" : "false"}
      >
        {!embedReady ? (
          <div className="waiting recaps-empty">
            <p>Add your Riot ID above to load your YearIn.LoL recap.</p>
          </div>
        ) : embedPhase === "loading" ? (
          <div className="waiting recaps-overlay" role="status">
            <p>Loading recap…</p>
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

function SettingsView({ settings, connected, persist, itemSetStatus, setItemSetStatus, update, appVersion, updateStatus, setUpdateStatus }) {
  const next = settings || {};
  const yearIn = next.yearInLol || {};
  return (
    <div className="page">
      <h1>Settings</h1>
      <section className="panel" style={{ marginTop: 16 }}>
        <div className="kicker">Year in LoL</div>
        <div className="champ-meta" style={{ marginBottom: 12 }}>
          Enter a Riot ID for your recap or leave it blank to use the ID from your current game.
        </div>
        <div className="recaps-fields settings-recaps">
          <input
            className="recaps-input"
            type="text"
            placeholder="Name#TAG"
            value={
              yearIn.gameName && yearIn.tagLine ? `${yearIn.gameName}#${yearIn.tagLine}` : ""
            }
            onChange={(e) => {
              const parsed = parseRiotIdInput(e.target.value);
              if (!parsed) {
                persist({ yearInLol: { gameName: "", tagLine: "", region: yearIn.region || "" } });
                return;
              }
              persist({
                yearInLol: {
                  gameName: parsed.gameName,
                  tagLine: parsed.tagLine,
                  region: yearIn.region || "",
                },
              });
            }}
          />
          <select
            className="recaps-select"
            value={yearIn.region || ""}
            onChange={(e) =>
              persist({
                yearInLol: {
                  gameName: yearIn.gameName || "",
                  tagLine: yearIn.tagLine || "",
                  region: e.target.value,
                },
              })
            }
            aria-label="YearIn.LoL region"
          >
            <option value="">Region</option>
            {YEARIN_REGIONS.map((code) => (
              <option key={code} value={code}>
                {code.toUpperCase()}
              </option>
            ))}
          </select>
        </div>
      </section>
      <section className="panel" style={{ marginTop: 16 }}>
        <div className="kicker">Updates</div>
        <div className="setting-row">
          <div>
            <div>Mayhem Notes {update?.buildLabel || appVersion || update?.currentVersion || ""}</div>
            <div className="champ-meta">
              {update?.message || "Mayhem Notes checks for updates when it starts. You can also check manually."}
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
              <div>
                Mayhem Notes {update.latestVersion}
                {update.shortCommit ? ` (${update.shortCommit})` : ""} is ready
              </div>
              <div className="champ-meta">
                {update.updateMode === "bundle"
                  ? "Download the app update, then restart when you're free."
                  : update.kind === "portable"
                    ? "Download the new portable build and switch over."
                    : "Download and run the installer."}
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
              {update.updateMode === "bundle"
                ? "Download update"
                : update.kind === "portable"
                  ? "Download update"
                  : "Download and install"}
            </button>
          </div>
        ) : null}
        {updateStatus ? <p className="champ-meta">{updateStatus}</p> : null}
      </section>
      <section className="panel" style={{ marginTop: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div className="kicker">Automatic imports</div>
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
      <section className="panel" style={{ marginTop: 12 }}>
        <div className="kicker">Champ select</div>
        <div className="setting-row">
          <div>
            <div>Bring window forward for champion choices</div>
            <div className="champ-meta">When ARAM Mayhem offers two or three champions, show Mayhem Notes in front with your options before you pick.</div>
          </div>
          <Switch
            label="Foreground on Mayhem champion choices"
            on={next.foregroundChampSelectOffer !== false}
            onToggle={() => persist({ foregroundChampSelectOffer: next.foregroundChampSelectOffer === false })}
          />
        </div>
      </section>
      <section className="panel" style={{ marginTop: 12 }}>
        <div className="kicker">In-game overlay</div>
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
      <section className="panel" style={{ marginTop: 12 }}>
        <div className="kicker">Item set cleanup</div>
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
        {itemSetStatus ? <p className="champ-meta">{itemSetStatus}</p> : null}
      </section>
    </div>
  );
}
