import rankDisplay from "../../shared/rankDisplay.js";

export function RankEmblem({ tier, size = 16 }) {
  return (
    <svg className="rank-emblem" width={size} height={size} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M10 1.8 17 5v5.2c0 4-3.1 6.5-7 8-3.9-1.5-7-4-7-8V5l7-3.2Z" fill="currentColor" fillOpacity=".18" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      {["master", "grandmaster", "challenger"].includes(tier) ? (
        <path d="m5.8 12 .7-4.5 3.5 2.5 3.5-2.5.7 4.5h-8.4Z" fill="currentColor" />
      ) : (
        <path d="m10 5.5 3.3 4.3-3.3 4.3-3.3-4.3L10 5.5Z" fill="currentColor" />
      )}
    </svg>
  );
}

export default function CompactRank({ player, history = false }) {
  const rank = history && !player
    ? { label: "—", tier: "unknown", title: "Rank unavailable", ranked: false, queue: "", lp: "" }
    : rankDisplay.compactRank(player);
  const hidden = rank.label === "Hidden" || rank.label === "Anonymous";
  const missing = history && !player;
  const tier = rank.ranked && ["iron", "bronze", "silver", "gold", "platinum", "emerald", "diamond", "master", "grandmaster", "challenger"].includes(rank.tier)
    ? rank.tier
    : rank.ranked ? "unknown" : rank.tier;
  return (
    <span
      className={`compact-rank scout-rank-value tier-${tier}${rank.ranked ? "" : " is-muted"}${history ? ` history-board-rank${missing ? " is-missing" : ""}` : ""}`}
      title={rank.title}
    >
      {rank.ranked && <RankEmblem tier={tier} size={history ? 13 : 16} />}
      <span className="compact-rank-label">
        {rank.ranked ? rank.base : hidden && !history ? "—" : rank.label}
      </span>
      {rank.ranked && rank.lp && <span className="compact-rank-lp">{rank.lp}</span>}
      {rank.queue === "Flex" && <span className="compact-rank-flex">Flex</span>}
    </span>
  );
}
