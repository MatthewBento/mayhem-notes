"use strict";

const stage = document.getElementById("stage");
const notesEl = document.getElementById("notes");
const skillEl = document.getElementById("skill-highlight");
const hudMock = document.getElementById("hud-mock");

let lastNudge = {};
let lastLayoutKey = "";
let lastSceneKey = "";
let lastNotesKey = "";
let lastNotesAnchorKey = "";
let lastSkillKey = "";
let lastAppearanceKey = "";
let lastShoppingKey = "";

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

function applyNoteAppearance(appearance) {
  const a = appearance || {};
  notesEl.style.opacity = (a.opacity || 100) / 100;
  for (const el of notesEl.querySelectorAll(".note")) {
    el.style.borderTopColor = a.accent || "";
    el.style.height = a.compact ? "45px" : "";
    const title = el.querySelector("b");
    if (title) title.style.fontSize = (a.size || 14) + "px";
  }
}

function renderNotes(notes, visible, championName, appearance) {
  const key = JSON.stringify({ visible: Boolean(visible), championName: championName || "", notes: notes || [] });
  if (key === lastNotesKey) {
    const appKey = JSON.stringify(appearance || {});
    if (appKey !== lastAppearanceKey) {
      applyNoteAppearance(appearance);
      lastAppearanceKey = appKey;
    }
    return;
  }
  lastNotesKey = key;
  notesEl.replaceChildren();
  notesEl.hidden = !visible;
  if (!visible) return;
  const fragment = document.createDocumentFragment();
  for (const note of notes) {
    const card = document.createElement("div");
    card.className = "note";
    card.style.width = "calc(var(--pitch) - 18px)";
    if (note.best) card.classList.add("top-pick");

    const grade = document.createElement("strong");
    grade.className = "grade";
    const letter = note.ability || (note.grade === "S++" || note.grade === "S+" ? note.grade : displayGrade(note));
    if (letter.length > 1) grade.style.fontSize = "14px";
    grade.dataset.grade = note.grade || "";
    grade.dataset.tone = note.best ? "gold" : gradeTone(note.grade);
    grade.textContent = letter;
    card.appendChild(grade);

    const copy = document.createElement("div");
    copy.className = "note-copy";
    const title = document.createElement("b");
    title.textContent = note.name || "";
    const subtitle = document.createElement("small");
    const line = note.destiny
      ? pillSubtitle(note, championName)
      : note.reroll
        ? { detail: "Weak set · reroll option" }
        : note.context
          ? { detail: note.context }
          : pillSubtitle(note, championName);
    if (line.topPick) {
      const mark = document.createElement("span");
      mark.className = "top-label";
      mark.textContent = "Top pick";
      subtitle.appendChild(mark);
      if (line.detail) subtitle.append(document.createTextNode(" · " + line.detail));
    } else {
      subtitle.textContent = line.detail;
    }
    copy.append(title, subtitle);
    card.appendChild(copy);

    const chip = compactCallout(note);
    if (chip) {
      const badge = document.createElement("span");
      badge.className = "note-chip";
      badge.textContent = chip;
      card.appendChild(badge);
    }
    fragment.appendChild(card);
  }
  notesEl.appendChild(fragment);
  applyNoteAppearance(appearance);
  lastAppearanceKey = JSON.stringify(appearance || {});
}

function renderScene(scene) {
  const key = JSON.stringify(scene || null);
  if (key === lastSceneKey) return;
  lastSceneKey = key;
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
  const fragment = document.createDocumentFragment();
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
    fragment.appendChild(node);
  }
  cards.appendChild(fragment);
}

function renderSkillHighlight(highlight, hud, sim) {
  const key = JSON.stringify({ highlight: highlight || null, hud: hud || null, sim: Boolean(sim) });
  if (key === lastSkillKey) return;
  lastSkillKey = key;
  if (hudMock) hudMock.hidden = !(sim && highlight && highlight.visible);
  if (!highlight || !highlight.visible || !highlight.ability) {
    skillEl.hidden = true;
    return;
  }
  const slot = hudSlot(highlight.ability, hud);
  if (!slot) {
    skillEl.hidden = true;
    return;
  }
  const badge = skillEl.querySelector(".skill-badge");
  badge.textContent = "▲  " + highlight.ability;
  const sheen = document.createElement("span");
  sheen.className = "skill-sheen";
  sheen.setAttribute("aria-hidden", "true");
  badge.appendChild(sheen);
  skillEl.hidden = false;
  skillEl.style.left = `${slot.x}px`;
  skillEl.style.top = `${slot.y}px`;
  skillEl.style.width = `${slot.size}px`;
  skillEl.style.height = `${slot.size}px`;
  if (hudMock && !hudMock.hidden) {
    hudMock.style.left = `${hudSlot("Q", hud).x}px`;
    hudMock.style.top = `${hudSlot("Q", hud).y}px`;
    hudMock.style.gap = Math.round(slot.stride - slot.size) + "px";
    for (const node of hudMock.querySelectorAll(".hud-slot")) {
      node.style.width = `${slot.size}px`;
      node.style.height = `${slot.size}px`;
    }
  }
}

function iconsSettled() {
  const images = Array.from(document.images);
  if (!images.length) return Promise.resolve();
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
  lastNudge = nudge || {};
  const key = `${window.innerWidth}x${window.innerHeight}`;
  if (key === lastLayoutKey) return;
  lastLayoutKey = key;
  const { x, y, scale } = stageLayout(window.innerWidth, window.innerHeight);
  stage.style.transform = "translate(" + x + "px," + y + "px) scale(" + scale + ")";
}

function placeNotes(frame, nudge) {
  const key = JSON.stringify({
    frame: frame || null,
    nudge: nudge || null,
    w: window.innerWidth,
    h: window.innerHeight,
  });
  if (key === lastNotesAnchorKey) return;
  lastNotesAnchorKey = key;
  const stageBox = stageLayout(window.innerWidth, window.innerHeight);
  const anchor = overlayPillAnchor({
    frame,
    windowWidth: window.innerWidth,
    windowHeight: window.innerHeight,
    stage: stageBox,
    nudge,
  });
  notesEl.style.left = anchor.left + "px";
  notesEl.style.top = anchor.top + "px";
  notesEl.style.gap = "18px";
  notesEl.style.setProperty("--pitch", anchor.pitch + "px");
}

function renderShopping(shopping) {
  const key = JSON.stringify(shopping || []);
  if (key === lastShoppingKey) return;
  lastShoppingKey = key;
  const shop = document.getElementById("death-shop") || document.body.appendChild(document.createElement("div"));
  shop.id = "death-shop";
  shop.hidden = !shopping?.length;
  shop.textContent = "Shop · " + (shopping || []).join("   /   ");
}

let lastSpellKey = "";
function renderTeamSpells(rows = []) {
  const key = JSON.stringify(rows);
  if (key === lastSpellKey) return;
  lastSpellKey = key;
  const panel = document.getElementById("team-spells");
  panel.hidden = !rows.length;
  const grid = document.getElementById("team-spell-rows");
  grid.replaceChildren();
  for (const { champion, first, second } of rows) {
    for (const text of [champion, first, second]) {
      const cell = document.createElement("span");
      cell.textContent = text || "\u2014";
      grid.appendChild(cell);
    }
  }
}

let toldReady = false;

window.mayhem.onState(async (state) => {
  document.body.classList.toggle("sim", Boolean(state.sim));
  layout(state.nudge);
  renderScene(state.scene);
  placeNotes(state.cardFrame, state.nudge);
  renderNotes(state.notes || [], state.visible, state.championName, state.appearance);
  renderSkillHighlight(state.skillHighlight, state.hud, state.sim);
  renderShopping(state.shopping);
  renderTeamSpells(state.teamSpells);
  if (!toldReady) {
    toldReady = true;
    await iconsSettled();
    window.mayhem.ready();
  }
});

window.addEventListener("resize", () => {
  lastLayoutKey = "";
  lastNotesAnchorKey = "";
  layout(lastNudge);
});
