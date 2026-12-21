"use strict";

const banner = document.getElementById("banner");
const readout = document.getElementById("readout");
const taken = document.getElementById("taken");
const live = document.getElementById("live");
const guide = document.getElementById("guide");
const about = document.getElementById("about");
const list = document.getElementById("augment-names");
const inputs = [0, 1, 2].map((index) => document.getElementById(`card-${index}`));

let latest = null;

document.getElementById("show").addEventListener("click", () => {
  window.mayhem.setOffer(inputs.map((input) => input.value));
});

document.getElementById("clear").addEventListener("click", () => {
  window.mayhem.clearOffer();
});

document.getElementById("credit").addEventListener("click", () => {
  window.mayhem.openCredit();
});

for (const button of document.querySelectorAll("[data-mark]")) {
  button.addEventListener("click", () => {
    const index = Number(button.getAttribute("data-mark"));
    const typed = inputs[index].value.trim();
    const offered = latest && latest.notes && latest.notes[index] && latest.notes[index].name;
    window.mayhem.markTaken(typed || offered || "");
  });
}

for (const button of document.querySelectorAll("[data-nudge]")) {
  button.addEventListener("click", () => {
    const [dx, dy] = button.getAttribute("data-nudge").split(",").map(Number);
    window.mayhem.nudge(dx, dy);
  });
}

function fillNames(names) {
  if (list.childElementCount === names.length) return;
  list.replaceChildren();
  for (const name of names) {
    const option = document.createElement("option");
    option.value = name;
    list.appendChild(option);
  }
}

window.mayhem.onState((state) => {
  latest = state;
  banner.textContent = state.banner || "";
  fillNames(state.names || []);
  readout.replaceChildren();
  for (const note of state.notes || []) {
    if (!note.name && !(note.lines || []).length) continue;
    const block = document.createElement("div");
    block.className = "note";
    const title = document.createElement("b");
    title.textContent = note.name || note.label;
    const meta = document.createElement("div");
    meta.textContent = [note.label, note.badge].filter(Boolean).join(" · ");
    const items = document.createElement("ul");
    for (const line of note.lines || []) {
      const li = document.createElement("li");
      li.textContent = line;
      items.appendChild(li);
    }
    block.append(title, meta, items);
    readout.appendChild(block);
  }

  taken.replaceChildren();
  for (const card of state.taken || []) {
    const row = document.createElement("div");
    row.className = "taken-row";
    const label = document.createElement("span");
    label.textContent = `${card.name} · ${card.detail}`;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "quiet";
    remove.textContent = "Remove";
    remove.addEventListener("click", () => window.mayhem.removeTaken(card.augmentId));
    row.append(label, remove);
    taken.appendChild(row);
  }

  const abilities = state.abilities || {};
  const ranks = ["Q", "W", "E", "R"]
    .filter((key) => abilities[key] != null)
    .map((key) => `${key}${abilities[key]}`)
    .join(" ");
  const holding = (state.holding || []).map((item) => item.name).filter(Boolean);
  const bits = [];
  if (ranks) bits.push(`Skilled so far: ${ranks}`);
  if (holding.length) bits.push(`Holding: ${holding.join(", ")}`);
  if (!bits.length) bits.push("Skill ranks and items show here once a game is running.");
  live.textContent = bits.join(" ");
  const pageGuide = state.guide;
  if (pageGuide && (pageGuide.items || []).length) {
    const skill = pageGuide.skills ? ` Skills ${pageGuide.skills}.` : "";
    guide.textContent = `Usual build: ${pageGuide.items.join(", ")}.${skill}`;
  } else {
    guide.textContent = "";
  }
  about.textContent = state.descriptionsNote || "";
});
