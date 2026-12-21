"use strict";

const stage = document.getElementById("stage");
const takenEl = document.getElementById("taken");
const statusEl = document.getElementById("status");
const notesEl = document.getElementById("notes");

function iconNode(card) {
  const source = card.icon || "";
  if (source.indexOf("https://raw.communitydragon.org/") === 0) {
    const image = document.createElement("img");
    image.alt = "";
    image.src = source;
    image.addEventListener("error", () => {
      image.replaceWith(placeholder(card.name));
    });
    return image;
  }
  return placeholder(card.name);
}

function placeholder(name) {
  const node = document.createElement("div");
  node.className = "ph";
  node.textContent = (name || "?").slice(0, 1);
  return node;
}

function renderTaken(cards) {
  takenEl.replaceChildren();
  if (!cards.length) {
    takenEl.hidden = true;
    return;
  }
  takenEl.hidden = false;
  takenEl.className = "panel taken";
  const heading = document.createElement("div");
  heading.className = "h";
  heading.textContent = cards.length > 1 ? "You've taken" : "You've taken";
  takenEl.appendChild(heading);
  for (const card of cards) {
    const row = document.createElement("div");
    row.className = "row";
    const copy = document.createElement("div");
    const name = document.createElement("div");
    name.className = "n";
    name.textContent = card.name;
    const detail = document.createElement("div");
    detail.className = "r";
    detail.textContent = card.detail;
    copy.append(name, detail);
    row.append(iconNode(card), copy);
    takenEl.appendChild(row);
  }
}

function renderStatus(status) {
  statusEl.className = "panel status";
  statusEl.replaceChildren();
  const first = document.createElement("div");
  const dot = document.createElement("span");
  dot.className = `dot ${status.dot || ""}`;
  first.append(dot, document.createTextNode("Stats updated "));
  const date = document.createElement("b");
  date.textContent = (status.line1 || "").replace("Stats updated ", "");
  first.append(date);
  const second = document.createElement("div");
  second.textContent = status.line2 || "";
  const credit = document.createElement("div");
  credit.className = "credit";
  credit.textContent = status.credit || "Data: arammayhem.com";
  statusEl.append(first, second, credit);
}

function renderNotes(notes, visible, sim) {
  notesEl.replaceChildren();
  notesEl.hidden = !visible;
  if (!visible) return;
  for (const note of notes) {
    const card = document.createElement("div");
    card.className = "note panel";
    if (sim && note.name) {
      const simName = document.createElement("div");
      simName.className = "sim-name";
      simName.textContent = note.name;
      card.appendChild(simName);
    }
    const top = document.createElement("div");
    top.className = "top";
    const fit = document.createElement("span");
    fit.className = `fit ${note.labelKind || "none"}`;
    fit.textContent = note.label || "";
    top.appendChild(fit);
    if (note.badge) {
      const badge = document.createElement("span");
      badge.className = "tag";
      badge.textContent = note.badge;
      top.appendChild(badge);
    }
    const list = document.createElement("ul");
    for (const line of note.lines || []) {
      const item = document.createElement("li");
      item.textContent = line;
      list.appendChild(item);
    }
    card.append(top, list);
    notesEl.appendChild(card);
  }
}

function layout(nudge) {
  const sx = window.innerWidth / 1920;
  const sy = window.innerHeight / 1080;
  const x = (nudge && nudge.x) || 0;
  const y = (nudge && nudge.y) || 0;
  stage.style.transform = `translate(${x}px, ${y}px) scale(${sx}, ${sy})`;
}

let toldReady = false;

window.mayhem.onState((state) => {
  document.body.classList.toggle("sim", Boolean(state.sim));
  layout(state.nudge);
  renderTaken(state.taken || []);
  renderStatus(state.status || {});
  const shown = state.notes || [];
  renderNotes(state.notes || [], state.visible, state.sim);
  if (!toldReady) {
    toldReady = true;
    window.mayhem.ready();
  }
});

window.addEventListener("resize", () => layout({ x: 0, y: 0 }));
