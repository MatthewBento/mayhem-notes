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
  if (value == null) return <span className="lb-muted">—</span>;
  const pct = Math.max(0, Math.min(100, ((value - 40) / 25) * 100));
  return (
    <div className={`lb-wr-cell ${wrClass(value)}`}>
      <span className="lb-num">{value.toFixed(2)}%</span>
      <span className="lb-wr-bar" aria-hidden="true">
        <span className="lb-wr-fill" style={{ width: `${pct}%` }} />
      </span>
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
        <div className="lb-table-wrap panel">
          {subtab === "champions" && (
            <>
              <div className="lb-grid lb-grid-champs lb-thead">
                <SortHead label="#" field="rank" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} align="left" />
                <SortHead label="Champion" field="name" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} align="left" />
                <SortHead label="Tier" field="tier" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} align="center" />
                <SortHead label="Win Rate" field="winRate" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
                <SortHead label="Pick Rate" field="pickRate" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
                <SortHead label="Games" field="games" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
              </div>
              <div className="lb-tbody">
                {rows.map((row) => (
                  <div className="lb-grid lb-grid-champs lb-row" key={row.slug}>
                    <span className={`lb-rank${row.rank <= 3 ? " is-top" : ""}`}>{row.rank}</span>
                    <div className="lb-entity">
                      {row.portraitUrl && (
                        <img
                          className="lb-avatar lb-avatar-champ"
                          src={row.portraitUrl}
                          alt={row.name}
                          title={row.name}
                          loading="lazy"
                          decoding="async"
                        />
                      )}
                      <div className="lb-entity-text">
                        <strong className="lb-entity-name">{row.name}</strong>
                        {row.role && <span className="lb-entity-sub">{row.role}</span>}
                      </div>
                    </div>
                    <span className={`lb-tier-badge ${tierClass(row.tier)}`}>{row.tier || "—"}</span>
                    <WinRateCell value={row.winRate} />
                    <span className="lb-num lb-right">{formatPct(row.pickRate)}</span>
                    <span className="lb-num lb-right lb-muted">{formatNumber(row.games)}</span>
                  </div>
                ))}
              </div>
            </>
          )}

          {subtab === "augments" && (
            <>
              <div className="lb-grid lb-grid-augs lb-thead">
                <SortHead label="#" field="rank" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} align="left" />
                <SortHead label="Augment" field="name" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} align="left" />
                <SortHead label="Tier" field="tier" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} align="center" />
                <SortHead label="Pick Rate" field="pickRate" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
                <span className="lb-head-static align-right">Best On</span>
              </div>
              <div className="lb-tbody">
                {rows.map((row) => (
                  <div className="lb-grid lb-grid-augs lb-row" key={row.slug}>
                    <span className={`lb-rank${row.rank <= 3 ? " is-top" : ""}`}>{row.rank}</span>
                    <div className="lb-entity">
                      <AugIcon
                        className={`lb-avatar lb-avatar-aug rarity-${row.rarity}`}
                        src={row.iconUrl}
                        name={row.name}
                        rarity={row.rarity}
                      />
                      <div className="lb-entity-text">
                        <strong className="lb-entity-name">{row.name}</strong>
                        <span className={`lb-rarity-pill rarity-${row.rarity}`}>
                          {row.rarity.charAt(0).toUpperCase() + row.rarity.slice(1)}
                        </span>
                      </div>
                    </div>
                    <span className={`lb-tier-badge ${tierClass(row.tier)}`}>{row.tier || "—"}</span>
                    <span className="lb-num lb-right">{formatPct(row.pickRate)}</span>
                    <div className="lb-icon-strip">
                      {(row.topChampions || []).map((c) => (
                        <img
                          key={c.slug}
                          className="lb-mini-champ"
                          src={c.iconUrl}
                          alt={c.name}
                          title={c.name}
                          loading="lazy"
                          decoding="async"
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {subtab === "items" && (
            <>
              <div className="lb-grid lb-grid-items lb-thead">
                <SortHead label="#" field="rank" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} align="left" />
                <SortHead label="Item" field="name" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} align="left" />
                <SortHead label="Tier" field="tier" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} align="center" />
                <SortHead label="Win Rate" field="winRate" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
                <SortHead label="Meta Share" field="pickRate" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
                <SortHead label="Cost" field="cost" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
                <span className="lb-head-static align-right">Top Users</span>
              </div>
              <div className="lb-tbody">
                {rows.map((row) => (
                  <div className="lb-grid lb-grid-items lb-row" key={row.gameItemId}>
                    <span className={`lb-rank${row.rank <= 3 ? " is-top" : ""}`}>{row.rank}</span>
                    <div className="lb-entity">
                      <img
                        className="lb-avatar lb-avatar-item"
                        src={row.iconUrl}
                        alt={row.name}
                        title={row.name}
                        loading="lazy"
                        decoding="async"
                      />
                      <div className="lb-entity-text">
                        <strong className="lb-entity-name">{row.name}</strong>
                        <span className="lb-entity-sub">{row.category}</span>
                      </div>
                    </div>
                    <span className={`lb-tier-badge ${tierClass(row.tier)}`}>{row.tier || "—"}</span>
                    <WinRateCell value={row.winRate} />
                    <span className="lb-num lb-right">{formatPct(row.pickRate)}</span>
                    <span className="lb-num lb-right lb-gold">{row.cost ? `${row.cost}g` : "—"}</span>
                    <div className="lb-icon-strip">
                      {(row.topChampions || []).map((c) => (
                        <img
                          key={c.slug}
                          className="lb-mini-champ"
                          src={c.portraitUrl}
                          alt={c.name}
                          title={c.name}
                          loading="lazy"
                          decoding="async"
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {subtab === "builds" && (
            <>
              <div className="lb-grid lb-grid-builds lb-thead">
                <SortHead label="#" field="rank" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} align="left" />
                <SortHead label="Build" field="name" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} align="left" />
                <SortHead label="Tier" field="tier" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} align="center" />
                <SortHead label="Win Rate" field="winRate" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
                <SortHead label="Pick Rate" field="pickRate" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
                <span className="lb-head-static align-right">Core Items</span>
              </div>
              <div className="lb-tbody">
                {rows.map((row) => {
                  const open = expandedBuild === row.id;
                  return (
                    <div className={`lb-build-item${open ? " is-open" : ""}`} key={row.id}>
                      <button
                        type="button"
                        className="lb-grid lb-grid-builds lb-row lb-row-clickable"
                        aria-expanded={open}
                        onClick={() => setExpandedBuild(open ? null : row.id)}
                      >
                        <span className={`lb-rank${row.rank <= 3 ? " is-top" : ""}`}>
                          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          {row.rank}
                        </span>
                        <div className="lb-entity">
                          {row.portraitUrl && (
                            <img
                              className="lb-avatar lb-avatar-champ"
                              src={row.portraitUrl}
                              alt={row.championName}
                              title={row.championName}
                              loading="lazy"
                              decoding="async"
                            />
                          )}
                          <div className="lb-entity-text">
                            <strong className="lb-entity-name">{row.championName}</strong>
                            <span className="lb-entity-sub">{row.buildType} · {row.role}</span>
                          </div>
                        </div>
                        <span className={`lb-tier-badge ${tierClass(row.tier)}`}>{row.tier || "—"}</span>
                        <WinRateCell value={row.winRate} />
                        <span className="lb-num lb-right">{formatPct(row.pickRate)}</span>
                        <div className="lb-icon-strip lb-items-strip">
                          {(row.items || []).slice(0, 6).map((item, idx) => (
                            <img
                              key={`${item.gameItemId}-${idx}`}
                              className="lb-mini-item"
                              src={item.iconUrl}
                              alt={item.name}
                              title={item.cost ? `${item.name} (${item.cost}g)` : item.name}
                              loading="lazy"
                              decoding="async"
                            />
                          ))}
                        </div>
                      </button>

                      {open && (
                        <div className="lb-build-drawer">
                          <div className="lb-drawer-section">
                            <span className="lb-drawer-label">Core Items</span>
                            <div className="lb-drawer-icons">
                              {(row.items || []).map((item, idx) => (
                                <div
                                  className="lb-drawer-chip"
                                  key={`d-${item.gameItemId}-${idx}`}
                                  title={item.cost ? `${item.name} (${item.cost}g)` : item.name}
                                >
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
                                  <div
                                    className={`lb-drawer-chip rarity-${aug.rarity}`}
                                    key={aug.name}
                                    title={`${aug.name} (${aug.rarity})`}
                                  >
                                    <AugIcon className="lb-drawer-aug-icon" src={aug.iconUrl} name={aug.name} rarity={aug.rarity} />
                                    <span>{aug.name}</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
