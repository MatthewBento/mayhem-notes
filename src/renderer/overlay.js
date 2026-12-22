"use strict";

const stage = document.getElementById("stage");
const notesEl = document.getElementById("notes");
const skillEl = document.getElementById("skill-highlight");
const hudMock = document.getElementById("hud-mock");

const HUD_BASE = {
  qX: 734,
  y: 1004,
  size: 48,
  stride: 54,
};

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

function hudSlot(ability, hud) {
  const scale = ((hud && hud.scale) || 100) / 100;
  const nudgeX = (hud && hud.nudge && hud.nudge.x) || 0;
  const nudgeY = (hud && hud.nudge && hud.nudge.y) || 0;
  const index = { Q: 0, W: 1, E: 2, R: 3 }[ability] || 0;
  const rawX = HUD_BASE.qX + index * HUD_BASE.stride;
  const rawY = HUD_BASE.y;
  const cx = 960;
  const bottom = 1080;
  return {
    x: Math.round(cx + (rawX - cx) * scale + nudgeX),
    y: Math.round(bottom - (bottom - rawY) * scale + nudgeY),
    size: Math.round(HUD_BASE.size * scale),
  };
}

function renderSkillHighlight(highlight, hud, sim) {
  if (hudMock) hudMock.hidden = !(sim && highlight && highlight.visible);
  if (!highlight || !highlight.visible || !highlight.ability) {
    skillEl.hidden = true;
    return;
  }
  const slot = hudSlot(highlight.ability, hud);
  skillEl.hidden = false;
  skillEl.style.left = `${slot.x}px`;
  skillEl.style.top = `${slot.y}px`;
  skillEl.style.width = `${slot.size}px`;
  skillEl.style.height = `${slot.size}px`;
  if (hudMock && !hudMock.hidden) {
    hudMock.style.left = `${hudSlot("Q", hud).x}px`;
    hudMock.style.top = `${hudSlot("Q", hud).y}px`;
    hudMock.style.gap = `${Math.max(2, Math.round(6 * (((hud && hud.scale) || 100) / 100)))}px`;
    for (const node of hudMock.querySelectorAll(".hud-slot")) {
      node.style.width = `${slot.size}px`;
      node.style.height = `${slot.size}px`;
    }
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
  renderNotes(state.notes || [], state.visible);
  renderSkillHighlight(state.skillHighlight, state.hud, state.sim);
  if (!toldReady) {
    toldReady = true;
    await iconsSettled();
    window.mayhem.ready();
  }
});

window.addEventListener("resize", () => layout({ x: 0, y: 0 }));
