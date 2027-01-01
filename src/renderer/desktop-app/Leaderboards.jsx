import { useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  RefreshCw,
  Search,
  Sparkles,
  Swords,
  Shield,
  Trophy,
  Package,
} from "lucide-react";
import {
  TIER_ORDER,
  filterAndSortRows,
  formatRelativeTime,
} from "../../shared/leaderboards.js";

const SUBTABS = [
  { id: "champions", label: "Champions", Icon: Swords },
  { id: "augments", label: "Augments", Icon: Sparkles },
  { id: "items", label: "Items", Icon: Package },
  { id: "builds", label: "Builds", Icon: Shield },
];

const CHAMPION_ROLES = ["All", "Tank", "Mage", "Fighter", "Marksman", "Assassin", "Support"];
const AUGMENT_RARITIES = ["All", "Prismatic", "Gold", "Silver"];
const ITEM_CATEGORIES = ["All", "Legendary", "Boots", "Prismatic"];

function tierClass(tier) {
  const t = String(tier || "").toUpperCase();
  if (t === "S+") return "tier-s-plus";
  if (t === "S") return "tier-s";
  if (t === "A") return "tier-a";
  if (t === "B") return "tier-b";
  if (t === "C") return "tier-c";
  if (t === "D") return "tier-d";
  return "tier-none";
}

function wrClass(wr) {
  if (wr == null) return "";
  if (wr >= 53) return "wr-high";
  if (wr >= 50) return "wr-good";
  if (wr < 47.5) return "wr-low";
  return "wr-mid";
}

function formatNumber(n) {
  if (n == null || !Number.isFinite(Number(n))) return "—";
  const v = Number(n);
  if (v >= 1000000) return `${(v / 1000000).toFixed(1)}M`;
  if (v >= 1000) return `${(v / 1000).toFixed(1)}k`;
  return String(v);
}

function formatPct(n) {
  if (n == null || !Number.isFinite(Number(n))) return "—";
  return `${Number(n).toFixed(1)}%`;
}

function SortHead({ label, field, sortBy, sortDir, onSort, align = "right" }) {
  const active = sortBy === field;
  return (
    <button
      type="button"
      className={`lb-sort-btn align-${align}${active ? " is-active" : ""}`}
      onClick={() => onSort(field)}
    >
      <span>{label}</span>
      {active && (sortDir === "asc" ? <ArrowUp size={13} /> : <ArrowDown size={13} />)}
    </button>
  );
}

function AugIcon({ src, name, rarity, className }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) {
    return (
      <span className={`${className} lb-aug-fallback rarity-${rarity || "gold"}`} title={name} aria-label={name}>
        <Sparkles size={15} aria-hidden="true" />
      </span>
    );
  }
  return (
    <img
      className={className}
      src={src}
      alt={name}
      title={name}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
    />
  );
}

function WinRateCell({ value }) {
  if (value == null) return <span className="lb-wr-cell lb-muted">—</span>;
  const delta = Math.max(-6, Math.min(6, value - 50));
  const width = (Math.abs(delta) / 6) * 50;
  return (
    <div className={"lb-wr-cell " + wrClass(value)} title={value.toFixed(2) + "% win rate (" + (value >= 50 ? "+" : "") + (value - 50).toFixed(2) + " vs 50%)"}>
      <span className="lb-wr-bar" aria-hidden="true">
        <span className="lb-wr-fill" style={{ left: (delta >= 0 ? 50 : 50 - width) + "%", width: width + "%" }} />
      </span>
      <span className="lb-num">{value.toFixed(1)}%</span>
    </div>
  );
}

function PickRateCell({ value, max }) {
  if (value == null) return <span className="lb-pick-cell lb-muted">—</span>;
  const width = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="lb-pick-cell">
      <span className="lb-pick-bar" aria-hidden="true"><span style={{ width: width + "%" }} /></span>
      <span className="lb-num">{formatPct(value)}</span>
    </div>
  );
}

const COLUMNS = {
  champions: [
    { id: "position", label: "#", field: "rank", align: "left" },
    { id: "tier", label: "Tier", field: "tier", align: "center" },
    { id: "entity", label: "Champion", field: "name", align: "left" },
    { id: "win", label: "Win rate", field: "winRate", align: "right" },
    { id: "pick", label: "Pick rate", field: "pickRate", align: "right" },
    { id: "games", label: "Games", field: "games", align: "right" },
  ],
  augments: [
    { id: "position", label: "#", field: "rank", align: "left" },
    { id: "tier", label: "Tier", field: "tier", align: "center" },
    { id: "entity", label: "Augment", field: "name", align: "left" },
    { id: "pick", label: "Pick rate", field: "pickRate", align: "right" },
  ],
  items: [
    { id: "position", label: "#", field: "rank", align: "left" },
    { id: "tier", label: "Tier", field: "tier", align: "center" },
    { id: "entity", label: "Item", field: "name", align: "left" },
    { id: "win", label: "Win rate", field: "winRate", align: "right" },
    { id: "pick", label: "Meta share", field: "pickRate", align: "right" },
    { id: "cost", label: "Cost", field: "cost", align: "right" },
  ],
  builds: [
    { id: "position", label: "#", field: "rank", align: "left" },
    { id: "tier", label: "Tier", field: "tier", align: "center" },
    { id: "entity", label: "Build", field: "name", align: "left" },
    { id: "win", label: "Win rate", field: "winRate", align: "right" },
    { id: "pick", label: "Pick rate", field: "pickRate", align: "right" },
  ],
};

function rowName(row, tab) {
  return tab === "builds" ? row.championName : row.name;
}

// Older snapshots generated build IDs from only the first three items.
function buildKey(row) {
  const items = (row.items || []).map((item) => item.gameItemId || item.itemId || item.name).join("-");
  return [row.id, row.rank, row.winRate, row.pickRate, items].join("|");
}

function rowKey(row, tab) {
  if (tab === "builds") return buildKey(row);
  if (tab === "items") return row.gameItemId;
  return row.slug;
}

function Subtitle({ row, tab }) {
  if (tab === "champions") return row.role ? <span className="lb-entity-sub">{row.role}</span> : null;
  if (tab === "items") return <span className="lb-entity-sub">{row.category}</span>;
  if (tab === "builds") return <span className="lb-entity-sub">{row.buildType} · {row.role}</span>;
  const rarity = row.rarity || "gold";
  return <span className={"lb-entity-sub lb-rarity-text rarity-" + rarity}>{rarity.charAt(0).toUpperCase() + rarity.slice(1)}</span>;
}

function EntityIcon({ row, tab, large = false }) {
  const name = rowName(row, tab);
  const size = large ? " lb-avatar-top" : "";
  if (tab === "augments") {
    return <AugIcon className={"lb-avatar lb-avatar-aug rarity-" + (row.rarity || "gold") + size} src={row.iconUrl} name={name} rarity={row.rarity || "gold"} />;
  }
  const src = tab === "items" ? row.iconUrl : row.portraitUrl;
  if (!src) return <span className={"lb-avatar lb-aug-fallback" + size} aria-hidden="true"><Package size={16} /></span>;
  return (
    <img
      className={"lb-avatar " + (tab === "items" ? "lb-avatar-item" : "lb-avatar-champ") + size}
      src={src}
      alt={name}
      title={name}
      loading="lazy"
      decoding="async"
    />
  );
}

function IconStrip({ row, tab }) {
  const entries = tab === "builds"
    ? (row.items || []).map((item) => ({ ...item, src: item.iconUrl }))
    : (row.topChampions || []).map((c) => ({ ...c, src: c.iconUrl || c.portraitUrl }));
  const label = tab === "builds" ? "Core items" : tab === "items" ? "Top users" : "Best on";
  return (
    <span className="lb-icon-strip" role="group" aria-label={label} title={label}>
      {entries.map((entry, index) => (
        <img
          key={(entry.slug || entry.gameItemId || entry.name) + "-" + index}
          className={tab === "builds" ? "lb-mini-item" : "lb-mini-champ"}
          src={entry.src}
          alt={entry.name}
          title={label + ": " + entry.name + (entry.cost ? " (" + entry.cost + "g)" : "")}
          loading="lazy"
          decoding="async"
        />
      ))}
    </span>
  );
}

function TierBadge({ tier }) {
  return <span className={"lb-tier-badge " + tierClass(tier)} title={tier ? tier + " tier" : "Unranked"}>{tier || "—"}</span>;
}

function TopThree({ rows, tab, onBuild }) {
  const top = [...rows].sort((a, b) => (a.rank ?? 9999) - (b.rank ?? 9999)).slice(0, 3);
  return (
    <div className="lb-top" aria-label={"Top " + tab}>
      {top.map((row) => {
        const content = (
          <>
            <EntityIcon row={row} tab={tab} large />
            <div className="lb-top-copy">
              <div className="lb-top-name">
                <span className="lb-top-rank">#{row.rank}</span>
                <strong title={rowName(row, tab)}>{rowName(row, tab)}</strong>
              </div>
              <div className="lb-top-sub">
                <TierBadge tier={row.tier} />
                <Subtitle row={row} tab={tab} />
              </div>
            </div>
            <div className="lb-top-stats">
              {tab === "augments" || row.winRate == null ? (
                <strong>{formatPct(row.pickRate)} <span>{tab === "items" ? "share" : "pick"}</span></strong>
              ) : (
                <>
                  <strong className={wrClass(row.winRate)}>{formatPct(row.winRate)} <span>WR</span></strong>
                  <span className="lb-entity-sub">{formatPct(row.pickRate)} {tab === "items" ? "share" : "pick"}</span>
                </>
              )}
            </div>
          </>
        );
        const cls = "lb-top-card " + tierClass(row.tier);
        return tab === "builds" ? (
          <button type="button" className={cls} key={rowKey(row, tab)} onClick={() => onBuild(buildKey(row))} title={"Show " + row.championName + " build"}>
            {content}
          </button>
        ) : (
          <div className={cls} key={rowKey(row, tab)}>{content}</div>
        );
      })}
    </div>
  );
}

function BuildDetails({ row }) {
  return (
    <div className="lb-build-drawer">
      <div className="lb-drawer-section">
        <span className="lb-drawer-label">Core Items</span>
        <div className="lb-drawer-icons">
          {(row.items || []).map((item, idx) => (
            <div className="lb-drawer-chip" key={"d-" + item.gameItemId + "-" + idx} title={item.cost ? item.name + " (" + item.cost + "g)" : item.name}>
              <img src={item.iconUrl} alt={item.name} />
              <span>{item.name}</span>
            </div>
          ))}
        </div>
      </div>
      {row.augments?.length > 0 && (
        <div className="lb-drawer-section">
          <span className="lb-drawer-label">Top Augments</span>
          <div className="lb-drawer-icons">
            {row.augments.map((aug) => (
              <div className={"lb-drawer-chip rarity-" + (aug.rarity || "gold")} key={aug.name} title={aug.name + " (" + aug.rarity + ")"}>
                <AugIcon className="lb-drawer-aug-icon" src={aug.iconUrl} name={aug.name} rarity={aug.rarity || "gold"} />
                <span>{aug.name}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function LeaderboardList({ tab, rows, rawRows, sortBy, sortDir, onSort, expandedBuild, onExpand }) {
  const maxPick = useMemo(
    () => rawRows.reduce((max, row) => Math.max(max, Number(row.pickRate) || 0), 0),
    [rawRows]
  );
  const columns = COLUMNS[tab];
  return (
    <div className={"lb-board lb-board-" + tab}>
      <div className="lb-heads">
        {[0, 1, 2].map((copy) => (
          <div className={"lb-grid lb-thead lb-head-copy lb-head-copy-" + copy} key={copy} aria-hidden={copy > 0 ? true : undefined} inert={copy > 0 ? true : undefined}>
            {columns.map((col) =>
              col.field ? (
                <SortHead key={col.id} label={col.label} field={col.field} sortBy={sortBy} sortDir={sortDir} onSort={onSort} align={col.align} />
              ) : (
                <span key={col.id} className={"lb-head-static align-" + col.align}>{col.label}</span>
              )
            )}
          </div>
        ))}
      </div>
      <div className="lb-tbody">
        {rows.map((row) => {
          const open = tab === "builds" && expandedBuild === buildKey(row);
          const cells = columns.map((col) => {
            switch (col.id) {
              case "position":
                return (
                  <span key={col.id} className={"lb-rank" + (row.rank <= 3 ? " is-top" : "")}>
                    {tab === "builds" && (open ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronRight size={13} aria-hidden="true" />)}
                    {row.rank}
                  </span>
                );
              case "tier":
                return <TierBadge key={col.id} tier={row.tier} />;
              case "entity":
                return (
                  <div key={col.id} className="lb-entity">
                    <EntityIcon row={row} tab={tab} />
                    <div className="lb-entity-text">
                      {tab === "builds" ? (
                        <div className="lb-entity-title">
                          <strong className="lb-entity-name" title={row.championName + " · " + row.buildType + " · " + row.role}>{row.championName}</strong>
                          <span className="lb-entity-sub">{row.buildType}</span>
                        </div>
                      ) : (
                        <strong className="lb-entity-name" title={rowName(row, tab) + (tab === "items" && row.category ? " · " + row.category : "")}>{rowName(row, tab)}</strong>
                      )}
                      {tab === "champions" ? <Subtitle row={row} tab={tab} /> : (
                        <div className="lb-entity-details">
                          {tab === "augments" && <Subtitle row={row} tab={tab} />}
                          <IconStrip row={row} tab={tab} />
                        </div>
                      )}
                    </div>
                  </div>
                );
              case "win":
                return <WinRateCell key={col.id} value={row.winRate} />;
              case "pick":
                return <PickRateCell key={col.id} value={row.pickRate} max={maxPick} />;
              case "games":
                return (
                  <span key={col.id} className="lb-games" title={row.games != null ? Number(row.games).toLocaleString() + " games" : "Games unavailable"}>
                    {formatNumber(row.games)}
                  </span>
                );
              case "cost":
                return <span key={col.id} className="lb-cost">{row.cost ? row.cost + "g" : "—"}</span>;
              case "related": {
                const entries = tab === "builds"
                  ? (row.items || []).map((item) => ({ ...item, src: item.iconUrl }))
                  : (row.topChampions || []).map((c) => ({ ...c, src: c.iconUrl || c.portraitUrl }));
                return <IconStrip key={col.id} entries={entries} kind={tab === "builds" ? "item" : "champ"} />;
              }
              default:
                return null;
            }
          });
          const cls = "lb-grid lb-row " + tierClass(row.tier);
          if (tab === "builds") {
            return (
              <div className={"lb-build-item " + tierClass(row.tier) + (open ? " is-open" : "")} key={buildKey(row)} data-build-id={buildKey(row)}>
                <button type="button" className={cls + " lb-row-clickable"} aria-expanded={open} onClick={() => onExpand(open ? null : buildKey(row))}>
                  {cells}
                </button>
                {open && <BuildDetails row={row} />}
              </div>
            );
          }
          return <div className={cls} key={rowKey(row, tab)}>{cells}</div>;
        })}
      </div>
    </div>
  );
}

function SkeletonTable() {
  return (
    <div className="lb-skeleton-list" aria-busy="true" aria-label="Loading leaderboards">
      {Array.from({ length: 12 }, (_, i) => (
        <div className="lb-skeleton-row" key={i}>
          <span className="lb-skel lb-skel-rank" />
          <span className="lb-skel lb-skel-avatar" />
          <span className="lb-skel lb-skel-name" />
          <span className="lb-skel lb-skel-tier" />
          <span className="lb-skel lb-skel-stat" />
          <span className="lb-skel lb-skel-stat" />
        </div>
      ))}
    </div>
  );
}

export default function Leaderboards({ patchFallback = "26.24" }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [subtab, setSubtab] = useState("champions");
  const [query, setQuery] = useState("");
  const [tierFilter, setTierFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("All");
  const [sortBy, setSortBy] = useState("rank");
  const [sortDir, setSortDir] = useState("asc");
  const [expandedBuild, setExpandedBuild] = useState(null);
  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    async function load() {
      setLoading(true);
      try {
        const res = await window.mayhem?.loadLeaderboards?.();
        if (alive && res) setData(res);
      } catch (err) {
        if (alive) {
          setData({
            error: err?.message || "Unable to load leaderboard data.",
            champions: [],
            augments: [],
            items: [],
            builds: [],
          });
        }
      } finally {
        if (alive) setLoading(false);
      }
    }
    load();
    const unsub = window.mayhem?.onLeaderboardsUpdate?.((snapshot) => {
      if (alive && snapshot) {
        setData(snapshot);
        setRefreshing(false);
      }
    });
    const clock = setInterval(() => setNowTick(Date.now()), 30000);
    return () => {
      alive = false;
      unsub?.();
      clearInterval(clock);
    };
  }, []);

  async function handleRefresh() {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const res = await window.mayhem?.refreshLeaderboards?.();
      if (res) setData(res);
    } finally {
      setRefreshing(false);
    }
  }

  function switchSubtab(next) {
    setSubtab(next);
    setCategoryFilter("All");
    setTierFilter("");
    setSortBy("rank");
    setSortDir("asc");
    setExpandedBuild(null);
  }

  function handleSort(field) {
    if (sortBy === field) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(field);
      setSortDir(field === "rank" || field === "tier" || field === "name" ? "asc" : "desc");
    }
  }

  const rawRows = useMemo(() => {
    if (!data) return [];
    if (subtab === "champions") return data.champions || [];
    if (subtab === "augments") return data.augments || [];
    if (subtab === "items") return data.items || [];
    if (subtab === "builds") return data.builds || [];
    return [];
  }, [data, subtab]);

  const rows = useMemo(
    () =>
      filterAndSortRows(rawRows, {
        query,
        tier: tierFilter,
        category: categoryFilter,
        sortBy,
        sortDir,
      }),
    [rawRows, query, tierFilter, categoryFilter, sortBy, sortDir]
  );

  const categories =
    subtab === "champions" || subtab === "builds"
      ? CHAMPION_ROLES
      : subtab === "augments"
      ? AUGMENT_RARITIES
      : ITEM_CATEGORIES;

  const updatedLabel = data?.fetchedAt ? formatRelativeTime(data.fetchedAt, nowTick) : "";
  const patch = data?.patch || patchFallback;
  const counts = {
    champions: data?.champions?.length || 0,
    augments: data?.augments?.length || 0,
    items: data?.items?.length || 0,
    builds: data?.builds?.length || 0,
  };

  return (
    <section className="lb-page">
      <header className="lb-header">
        <div className="lb-title-wrap">
          <div className="lb-icon-badge" aria-hidden="true">
            <Trophy size={20} strokeWidth={1.9} />
          </div>
          <div>
            <h1>Leaderboards</h1>
            <div className="lb-meta-row">
              <span className="lb-meta-pill">ARAM Mayhem</span>
              <span className="lb-meta-pill">Patch {patch}</span>
              {updatedLabel && (
                <span className="lb-meta-text">
                  Updated {updatedLabel}
                  {data?.refreshing ? " · Refreshing…" : ""}
                </span>
              )}
              {data?.sources?.length > 0 && (
                <span className="lb-meta-source">{data.sources.join(" + ")}</span>
              )}
            </div>
          </div>
        </div>

        <button
          type="button"
          className={`lb-refresh-btn${refreshing ? " is-spinning" : ""}`}
          onClick={handleRefresh}
          disabled={refreshing}
          title="Refresh live leaderboard data"
        >
          <RefreshCw size={15} />
          <span>{refreshing ? "Refreshing…" : "Refresh"}</span>
        </button>
      </header>

      <div className="lb-subtabs" role="tablist" aria-label="Leaderboard categories">
        {SUBTABS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={subtab === id}
            className={`lb-subtab${subtab === id ? " is-active" : ""}`}
            onClick={() => switchSubtab(id)}
          >
            <Icon size={15} />
            <span>{label}</span>
            {counts[id] > 0 && <span className="lb-subtab-count">{counts[id]}</span>}
          </button>
        ))}
      </div>

      <div className="lb-toolbar">
        <label className="lb-search">
          <Search size={15} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${subtab}…`}
            aria-label={`Search ${subtab}`}
          />
        </label>

        <div className="lb-filter-group" role="group" aria-label="Filter by tier">
          <button
            type="button"
            className={`lb-chip${tierFilter === "" ? " is-active" : ""}`}
            onClick={() => setTierFilter("")}
          >
            All Tiers
          </button>
          {TIER_ORDER.map((t) => (
            <button
              key={t}
              type="button"
              className={`lb-chip lb-chip-tier ${tierClass(t)}${tierFilter === t ? " is-active" : ""}`}
              onClick={() => setTierFilter((cur) => (cur === t ? "" : t))}
            >
              {t}
            </button>
          ))}
        </div>

        <div className="lb-filter-group" role="group" aria-label="Filter by category">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              className={`lb-chip${categoryFilter === cat ? " is-active" : ""}`}
              onClick={() => setCategoryFilter(cat)}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {data?.error && (
        <div className="lb-banner" role="alert">
          <span>{data.error}</span>
          <button type="button" className="btn-ghost" onClick={handleRefresh}>
            Retry
          </button>
        </div>
      )}

      {loading && !data ? (
        <SkeletonTable />
      ) : !rows.length ? (
        <div className="lb-empty">
          <p>No {subtab} match your current filters.</p>
          {(query || tierFilter || categoryFilter !== "All") && (
            <button
              type="button"
              className="btn-ghost"
              onClick={() => {
                setQuery("");
                setTierFilter("");
                setCategoryFilter("All");
              }}
            >
              Clear filters
            </button>
          )}
        </div>
      ) : (
        <>
          {rows.length > 3 && (
            <TopThree
              rows={rows}
              tab={subtab}
              onBuild={(id) => {
                setExpandedBuild(id);
                requestAnimationFrame(() => {
                  const target = [...document.querySelectorAll("[data-build-id]")].find((el) => el.getAttribute("data-build-id") === String(id));
                  target?.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
                });
              }}
            />
          )}
          <LeaderboardList
            tab={subtab}
            rows={rows}
            rawRows={rawRows}
            sortBy={sortBy}
            sortDir={sortDir}
            onSort={handleSort}
            expandedBuild={expandedBuild}
            onExpand={setExpandedBuild}
          />
        </>
      )}
    </section>
  );
}
