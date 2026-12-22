"use strict";

const stage = document.getElementById("stage");
const takenEl = document.getElementById("taken");
const statusEl = document.getElementById("status");
const notesEl = document.getElementById("notes");
const guideEl = document.getElementById("guide");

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

function renderGuide(guide) {
  guideEl.replaceChildren();
  if (!guide || !(guide.items || []).length) {
    guideEl.hidden = true;
    return;
  }
  guideEl.hidden = false;
  const heading = document.createElement("div");
  heading.className = "h";
  heading.textContent = "Usual build";
  const items = document.createElement("div");
  items.className = "items";
  items.textContent = guide.items.join(", ");
  guideEl.append(heading, items);
  if (guide.pickRate || guide.winRate) {
    const meta = document.createElement("div");
    meta.className = "meta";
    const bits = [];
    if (guide.pickRate) bits.push(`Picked in ${guide.pickRate} of games`);
    if (guide.winRate) bits.push(`wins ${guide.winRate}`);
    meta.textContent = bits.join(", ");
    guideEl.appendChild(meta);
  }
  if (guide.skills) {
    const skills = document.createElement("div");
    skills.className = "skills";
    skills.textContent = guide.skillPickRate
      ? `Skills ${guide.skills}, in ${guide.skillPickRate} of games`
      : `Skills ${guide.skills}`;
    guideEl.appendChild(skills);
  }
}

function renderNotes(notes, visible) {
  notesEl.replaceChildren();
  notesEl.hidden = !visible;
  if (!visible) return;
  for (const note of notes) {
    const card = document.createElement("div");
    card.className = "note panel";
    if (note.label || note.badge) {
      const top = document.createElement("div");
      top.className = "top";
      if (note.label) {
        const fit = document.createElement("span");
        fit.className = `fit ${note.labelKind || "none"}`;
        fit.textContent = note.label;
        top.appendChild(fit);
      }
      if (note.badge) {
        const badge = document.createElement("span");
        badge.className = "tag";
        badge.textContent = note.badge;
        top.appendChild(badge);
      }
      card.appendChild(top);
    }
    const list = document.createElement("ul");
    for (const line of note.lines || []) {
      if (!line) continue;
      const item = document.createElement("li");
      item.textContent = line;
      list.appendChild(item);
    }
    card.appendChild(list);
    if (note.funBuild) {
      const callout = document.createElement("div");
      callout.className = "fun-callout";
      const pill = document.createElement("span");
      pill.className = "fun-pill";
      pill.textContent = note.funBuild.badge || "Fun build";
      callout.appendChild(pill);
      const titles = document.createElement("div");
      titles.className = "fun-titles";
      titles.textContent = (note.funBuild.titles || []).join(" · ");
      callout.appendChild(titles);
      if (note.funBuild.why) {
        const why = document.createElement("div");
        why.className = "fun-why";
        why.textContent = note.funBuild.why;
        callout.appendChild(why);
      }
      card.appendChild(callout);
    }
    notesEl.appendChild(card);
  }
}

function renderScene(scene) {
  const sceneEl = document.getElementById("scene");
  if (!scene) {
    sceneEl.hidden = true;
    return;
  }
  sceneEl.hidden = false;
  document.getElementById("scene-title").textContent = scene.title || "";
  document.getElementById("scene-sub").textContent = scene.subtitle || "";
  const cards = document.getElementById("cards");
  cards.replaceChildren();
  for (const card of scene.cards || []) {
    const node = document.createElement("div");
    node.className = "augment";
    const name = document.createElement("div");
    name.className = "name";
    name.textContent = card.name || "";
    const rarity = document.createElement("div");
    rarity.className = "rarity";
    rarity.textContent = card.rarity || "";
    const effect = document.createElement("div");
    effect.className = "effect";
    effect.textContent = card.effect || "";
    node.append(iconNode(card), name, rarity, effect);
    if (card.funBuild) {
      const callout = document.createElement("div");
      callout.className = "fun-callout";
      const pill = document.createElement("span");
      pill.className = "fun-pill";
      pill.textContent = card.funBuild.badge || "Fun build";
      callout.appendChild(pill);
      const titles = document.createElement("div");
      titles.className = "fun-titles";
      titles.textContent = (card.funBuild.titles || []).join(" · ");
      callout.appendChild(titles);
      if (card.funBuild.why) {
        const why = document.createElement("div");
        why.className = "fun-why";
        why.textContent = card.funBuild.why;
        callout.appendChild(why);
      }
      node.appendChild(callout);
    }
    cards.appendChild(node);
  }
}

function iconsSettled() {
  const images = Array.from(document.images);
  const waits = images.map((image) => {
    if (image.complete) return Promise.resolve();
    return new Promise((resolve) => {
      image.addEventListener("load", resolve, { once: true });
      image.addEventListener("error", resolve, { once: true });
    });
  });
  return Promise.race([
    Promise.all(waits),
    new Promise((resolve) => setTimeout(resolve, 4000)),
  ]);
}

function layout(nudge) {
  const sx = window.innerWidth / 1920;
  const sy = window.innerHeight / 1080;
  const x = (nudge && nudge.x) || 0;
  const y = (nudge && nudge.y) || 0;
  stage.style.transform = `translate(${x}px, ${y}px) scale(${sx}, ${sy})`;
}

let toldReady = false;

window.mayhem.onState(async (state) => {
  document.body.classList.toggle("sim", Boolean(state.sim));
  layout(state.nudge);
  renderScene(state.scene);
  renderTaken(state.taken || []);
  renderStatus(state.status || {});
  renderGuide(state.guide);
  renderNotes(state.notes || [], state.visible);
  if (!toldReady) {
    toldReady = true;
    await iconsSettled();
    window.mayhem.ready();
  }
});

window.addEventListener("resize", () => layout({ x: 0, y: 0 }));
