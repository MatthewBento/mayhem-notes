"use strict";

const stage = document.getElementById("stage");
const notesEl = document.getElementById("notes");
const skillEl = document.getElementById("skill-highlight");
const hudMock = document.getElementById("hud-mock");

let lastNudge = {};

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
    card.style.width = "calc(var(--pitch) - 26px)";
    card.style.marginInline = "13px";
    if (note.found && note.gradeSource) {
      const heading = document.createElement("div");
      heading.className = "grade-head";
      const grade = document.createElement("strong");
      grade.className = "grade";
      grade.dataset.grade = note.grade || "";
      grade.textContent = note.grade || "—";
      const info = document.createElement("div");
      const title = document.createElement("b");
      title.textContent = note.name;
      const source = document.createElement("small");
      source.textContent = (note.best ? "Top pick · " : "") + note.gradeSource;
      info.append(title, source);
      heading.append(grade, info);
      card.appendChild(heading);
      if (note.best) card.classList.add("top-pick");
    }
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
    if (note.destiny) {
      const box = document.createElement("div");
      box.className = "destiny";
      const label = document.createElement("span");
      label.textContent = note.destiny.label;
      const item = document.createElement("strong");
      item.textContent = note.destiny.name;
      box.append(label, item);
      card.appendChild(box);
    }
    const list = document.createElement("ul");
    for (const line of (note.lines || []).slice(0, 1)) {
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
      if (pill.textContent === "Selected build") pill.classList.add("selected-fit");
      callout.appendChild(pill);
      const titles = document.createElement("div");
      titles.className = "fun-titles";
      titles.textContent = (note.funBuild.titles || []).join(" · ");
      callout.appendChild(titles);
      if (note.funBuild.why && !note.lines?.length) {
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
      if (pill.textContent === "Selected build") pill.classList.add("selected-fit");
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

function renderSkillHighlight(highlight, hud, sim) {
  if (hudMock) hudMock.hidden = !(sim && highlight && highlight.visible);
  if (!highlight || !highlight.visible || !highlight.ability) {
    skillEl.hidden = true;
    return;
  }
  const slot = hudSlot(highlight.ability, hud);
  if (!slot) { skillEl.hidden = true; return; }
  skillEl.querySelector(".skill-badge").textContent = "▲  " + highlight.ability;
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
  lastNudge = nudge;
  const { x, y, scale } = stageLayout(window.innerWidth, window.innerHeight);
  stage.style.transform = "translate(" + x + "px," + y + "px) scale(" + scale + ")";
  notesEl.style.marginLeft = (nudge?.x || 0) + "px";
  notesEl.style.marginTop = ((nudge?.y || 0) - y / (2 * scale)) + "px";
}

let toldReady = false;

window.mayhem.onState(async (state) => {
  document.body.classList.toggle("sim", Boolean(state.sim));
  layout(state.nudge);
  renderScene(state.scene);
  const frame = state.cardFrame;
  const { scale, x, y } = stageLayout(window.innerWidth, window.innerHeight);
  notesEl.style.left = frame ? ((frame.center * window.innerWidth - x) / scale) + "px" : "";
  notesEl.style.top = frame ? ((frame.bottom * window.innerHeight - y / 2) / scale) + "px" : "";
  notesEl.style.gap = "0px";
  notesEl.style.setProperty("--pitch", frame ? frame.pitch * window.innerWidth / scale + "px" : "276px");
  renderNotes(state.notes || [], state.visible);
  renderSkillHighlight(state.skillHighlight, state.hud, state.sim);
  if (!toldReady) {
    toldReady = true;
    await iconsSettled();
    window.mayhem.ready();
  }
});

window.addEventListener("resize", () => layout(lastNudge));
