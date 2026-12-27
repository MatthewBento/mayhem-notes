import React from "react";

export default function Companion({ state, mode, expanded = false }) {
  const coach = state?.coach;
  if (!coach || mode !== "live") return null;
  const m = coach.metrics;
  const augments = state.visible
    ? (state.notes || []).filter((note) => note.context).map((note) => (
        <>
          <strong>{note.name}</strong> <span className="note-grade">{note.base} → {note.grade}</span>
          <div>{note.context}</div>
        </>
      ))
    : [];
  if (coach.reroll && state.visible) augments.push("Three low grades — reroll if you still have one.");
  const groups = [
    ["Team", coach.team],
    ["Quests", coach.quests],
    ["Counters", coach.counters],
    ["Shop", coach.shop],
    ["Augments", augments],
  ].filter(([, lines]) => lines?.length);
  if (!groups.length) return null;
  return (
    <details className="companion-panel" open={expanded}>
      <summary>
        Match notes · {m.patch}
        {m.stale ? " · older patch" : ""}
        {m.offline ? " · offline" : ""}
      </summary>
      <dl className="companion-lines">
        {groups.map(([label, lines]) => (
          <div className="advice-row" key={label}>
            <dt>{label}</dt>
            <dd>{lines.map((line, i) => <div key={i}>{line}</div>)}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
