import React from "react";

export default function Companion({ state, mode }) {
  const coach = state?.coach;
  if (!coach || mode !== "live") return null;
  const m = coach.metrics;
  const lines = [
    ...coach.team,
    ...coach.quests,
    ...coach.counters,
    ...coach.shop,
    ...(state.visible
      ? (state.notes || [])
          .filter((n) => n.context)
          .map((n) => `${n.name} · ${n.base} → ${n.grade} · ${n.context}`)
      : []),
  ];
  if (coach.reroll && state.visible) lines.push("Three low grades — reroll if you still have one.");
  if (!lines.length) return null;
  return (
    <details className="companion-panel" open>
      <summary>
        Match notes · {m.patch}
        {m.stale ? " · older patch" : ""}
        {m.offline ? " · offline" : ""}
      </summary>
      <div className="companion-lines">{lines.map((s, i) => <div key={i}>{s}</div>)}</div>
    </details>
  );
}