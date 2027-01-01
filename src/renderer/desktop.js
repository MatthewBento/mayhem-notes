"use strict";

const DDRAGON = "16.24.1";
const LiveGuide = window.MayhemLiveGuide;

const liveMeta = document.getElementById("live-meta");
const liveChampName = document.getElementById("live-champ-name");
const livePortrait = document.getElementById("live-portrait");
const regionBadge = document.getElementById("region-badge");
const liveWaiting = document.getElementById("live-waiting");
const liveGuide = document.getElementById("live-guide");
const livePlayers = document.getElementById("live-players");
const liveTables = document.getElementById("live-tables");
const liveViewToggle = document.getElementById("live-view-toggle");
const clientPill = document.getElementById("client-pill");
const autoRunes = document.getElementById("auto-runes");
const autoSpells = document.getElementById("auto-spells");
const autoItems = document.getElementById("auto-items");
const skillLevelup = document.getElementById("skill-levelup");
const autoHud = document.getElementById("auto-hud");
const hudScale = document.getElementById("hud-scale");
const itemSetStatus = document.getElementById("item-set-status");
const buildSearch = document.getElementById("build-search");
const buildList = document.getElementById("build-list");
const buildDetail = document.getElementById("build-detail");
const listCaption = document.getElementById("list-caption");
const overlayBanner = document.getElementById("overlay-banner");
const readout = document.getElementById("readout");
const taken = document.getElementById("taken");
const liveLine = document.getElementById("live");
const guide = document.getElementById("guide");
const about = document.getElementById("about");
const statusLine = document.getElementById("status-line");
const namesList = document.getElementById("augment-names");
const inputs = [0, 1, 2].map((index) => document.getElementById(`card-${index}`));

let overlayState = null;
let desktopState = null;
let funBuilds = null;
let tab = "live";
let buildMode = "champion";
let selectedChampion = "Singed";
let selectedAugment = "Mystic Punch";
let liveView = "guide";
let toldReady = false;
let desktopUi = window.MayhemDesktopState.createUiState();

function portraitUrl(championId) {
  if (!championId) return "";
  return `https://ddragon.leagueoflegends.com/cdn/${DDRAGON}/img/champion/${encodeURIComponent(championId)}.png`;
}

function itemUrl(gameItemId) {
  if (!gameItemId) return "";
  return `https://ddragon.leagueoflegends.com/cdn/${DDRAGON}/img/item/${encodeURIComponent(gameItemId)}.png`;
}

function initials(name) {
  const parts = String(name || "?").trim().split(/\s+/);
  return ((parts[0] && parts[0][0]) || "?").toUpperCase();
}

function imageOrFallback(src, name, className) {
  if (src) {
    const image = document.createElement("img");
    image.alt = "";
    image.src = src;
    image.className = className || "";
    image.addEventListener("error", () => {
      image.replaceWith(fallbackIcon(name, className));
    });
    return image;
  }
  return fallbackIcon(name, className);
}

function fallbackIcon(name, className) {
  const node = document.createElement("div");
  node.className = `${className || ""} ph`.trim();
  node.textContent = initials(name);
  return node;
}

function setTab(next) {
  tab = next;
  for (const button of document.querySelectorAll(".tab")) {
    button.classList.toggle("active", button.getAttribute("data-tab") === tab);
  }
  document.getElementById("tab-live").hidden = tab !== "live";
  document.getElementById("tab-builds").hidden = tab !== "builds";
  document.getElementById("tab-overlay").hidden = tab !== "overlay";
  document.getElementById("tab-settings").hidden = tab !== "settings";
  updateCredit();
}

function updateCredit() {
  const credit = document.getElementById("credit");
  if (!credit) return;
  credit.textContent = "Fun Builds and ARAM Mayhem notes: arammayhem.com";
  credit.dataset.url = "https://arammayhem.com/data/";
}

function displayChampionName(build, you) {
  const fromBuild = (build && build.championName) || "";
  const fromYou = (you && you.championName) || "";
  if (fromBuild.includes(" ")) return fromBuild;
  if (fromYou.includes(" ")) return fromYou;
  return fromBuild || fromYou || "Live Game";
}

function switchOn(node) {
  return Boolean(node && node.getAttribute("aria-checked") === "true");
}

function setSwitch(node, on) {
  if (!node) return;
  node.setAttribute("aria-checked", on ? "true" : "false");
  node.classList.toggle("on", Boolean(on));
}

function rankClass(text, tier) {
  const value = String(text || "").toLowerCase();
  if (value === "hidden") return "rank hidden";
  if (value === "anonymous") return "rank anonymous";
  if (value === "unranked") return "rank unranked";
  if (value === "—" || !value) return "rank unknown";
  return `rank ${tier || value.split(" ")[0]}`;
}

function renderForm(scout) {
  const wrap = document.createElement("div");
  wrap.className = "form";
  if (!scout || !scout.form || !scout.form.games) {
    wrap.classList.add("muted");
    wrap.textContent = (scout && scout.reason) || "—";
    return wrap;
  }
  const record = document.createElement("span");
  record.className = "form-record mono";
  record.textContent = scout.form.shortText;
  const dots = document.createElement("span");
  dots.className = "form-dots";
  dots.title = scout.form.text;
  for (const result of scout.form.results || []) {
    const dot = document.createElement("i");
    dot.className = result === "W" ? "w" : "l";
    dots.appendChild(dot);
  }
  wrap.append(record, dots);
  return wrap;
}

function renderScoutPills(scout) {
  const wrap = document.createElement("div");
  wrap.className = "stat-pills";
  for (const item of (scout && scout.tags) || []) {
    const pill = document.createElement("span");
    pill.className = `stat-pill ${item.tone || ""}`;
    pill.textContent = item.label;
    pill.title = item.proof || item.label;
    wrap.appendChild(pill);
  }
  return wrap;
}

function renderLobbySummary(roster) {
  const strip = document.createElement("div");
  strip.className = "lobby-summary";
  const scout = (roster && roster.scout) || {};
  const flags = scout.flags || [];
  if (!flags.length) {
    strip.classList.add("steady");
    strip.textContent = scout.emptyText || "No major threats detected";
    return strip;
  }
  const label = document.createElement("span");
  label.className = "lobby-summary-label";
  label.textContent = "Lobby flags";
  strip.appendChild(label);
  for (const flag of flags) {
    const chip = document.createElement("span");
    chip.className = `lobby-flag ${flag.tone || ""}`;
    chip.textContent = flag.text;
    strip.appendChild(chip);
  }
  return strip;
}

function teamBlocks(roster) {
  const you = youPlayer(roster);
  const yourSide = you && you.team === "red" ? "red" : "blue";
  const enemySide = yourSide === "blue" ? "red" : "blue";
  const blocks = [{ title: "Your Team", side: yourSide, players: roster[yourSide] || [] }];
  if ((roster[enemySide] || []).length) {
    blocks.push({ title: "Enemy Team", side: enemySide, players: roster[enemySide] || [] });
  }
  return blocks;
}

function renderTeam(title, side, players) {
  const wrap = document.createElement("div");
  wrap.className = `team ${side}`;
  const heading = document.createElement("h2");
  heading.textContent = `${title} · ${players.length} players`;
  const head = document.createElement("div");
  head.className = "team-head";
  for (const label of ["Champion and player", "Rank", "Profiles"]) {
    const cell = document.createElement("span");
    cell.textContent = label;
    head.appendChild(cell);
  }
  wrap.append(heading, head);
  for (const player of players) {
    const row = document.createElement("div");
    row.className = "player-row";
    const main = document.createElement("div");
    main.className = "player-main";
    const who = document.createElement("div");
    who.className = "who";
    who.appendChild(imageOrFallback(portraitUrl(player.championId), player.championName, ""));
    const copy = document.createElement("div");
    const champ = document.createElement("div");
    champ.className = "champ-name";
    champ.textContent = player.championName || "Unknown champion";
    const riot = document.createElement("div");
    riot.className = "riot-id";
    if (player.hidden) {
      riot.classList.add("hidden-name");
      riot.textContent = "Name hidden (Streamer Mode)";
    } else if (player.anonymous) {
      riot.classList.add("hidden-name");
      riot.textContent = "Anonymous (champ select)";
    } else {
      const riotText = document.createElement("span");
      riotText.className = "riot-text";
      riotText.textContent = player.riotId || "Unknown player";
      riot.appendChild(riotText);
      if (player.you) {
        const pill = document.createElement("span");
        pill.className = "you";
        pill.textContent = "You";
        riot.appendChild(pill);
      }
    }
    copy.append(champ, riot);
    who.appendChild(copy);

    const compact = window.MayhemRankDisplay.compactRank(player);
    const solo = document.createElement("div");
    solo.className = "rank compact-legacy-rank " + compact.tier;
    solo.title = compact.title;
    if (compact.ranked) {
      const ns = "http://www.w3.org/2000/svg";
      const icon = document.createElementNS(ns, "svg");
      icon.setAttribute("viewBox", "0 0 20 20");
      icon.setAttribute("width", "15");
      icon.setAttribute("height", "15");
      icon.setAttribute("aria-hidden", "true");
      const path = document.createElementNS(ns, "path");
      path.setAttribute("d", "M10 1.8 17 5v5.2c0 4-3.1 6.5-7 8-3.9-1.5-7-4-7-8V5l7-3.2Zm0 4.2-3 4 3 4 3-4-3-4Z");
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", "currentColor");
      path.setAttribute("stroke-width", "1.5");
      icon.appendChild(path);
      solo.appendChild(icon);
    }
    const label = document.createElement("span");
    label.textContent = compact.ranked
      ? compact.label + (compact.queue === "Flex" ? " Flex" : "")
      : compact.label === "Hidden" || compact.label === "Anonymous" ? "—" : compact.label;
    solo.appendChild(label);

    const links = document.createElement("div");
    links.className = "links";
    for (const [label, url] of [["OP.GG", player.links && player.links.opgg], ["U.GG", player.links && player.links.ugg], ["LoG", player.links && player.links.log]]) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.disabled = !player.linksEnabled || !url;
      if (!button.disabled) {
        button.addEventListener("click", () => window.mayhem.openExternal(url));
      }
      links.appendChild(button);
    }
    main.append(who, solo, links);
    const scout = document.createElement("div");
    scout.className = "player-scout";
    scout.append(renderForm(player.scout), renderScoutPills(player.scout));
    row.append(main, scout);
    wrap.appendChild(row);
  }
  return wrap;
}

function itemIcon(item) {
  if (item && item.icon) return item.icon;
  return itemUrl(item && (item.gameItemId || item.id));
}

function setInlineStatus(node, result) {
  if (!node) return;
  node.textContent = (result && result.message) || "";
  node.classList.toggle("bad", Boolean(result && result.ok === false));
}

function youPlayer(roster) {
  const players = [...((roster && roster.blue) || []), ...((roster && roster.red) || [])];
  return players.find((player) => player.you) || null;
}

function setLiveView(next) {
  liveView = LiveGuide.normalizeLiveView(next);
  desktopUi.liveView = liveView;
  const panels = LiveGuide.livePanels(liveView);
  for (const button of liveViewToggle.querySelectorAll("[data-live-view]")) {
    button.classList.toggle("active", button.getAttribute("data-live-view") === liveView);
  }
  if (liveGuide) liveGuide.hidden = !panels.showGuide || liveGuide.dataset.ready !== "1";
  if (livePlayers) livePlayers.hidden = !panels.showPlayers;
}

function itemTile(item) {
  const tile = document.createElement("div");
  tile.className = "item-tile";
  tile.title = item.name || "";
  tile.append(
    imageOrFallback(itemIcon(item), item.name, ""),
    Object.assign(document.createElement("div"), { className: "item-name", textContent: item.name || "" }),
  );
  return tile;
}

function renderFinalRow(items) {
  const row = document.createElement("div");
  row.className = "final-row";
  (items || []).forEach((item, index) => {
    if (index) {
      const arrow = document.createElement("span");
      arrow.className = "arrow";
      arrow.textContent = "›";
      row.appendChild(arrow);
    }
    row.appendChild(itemTile(item));
  });
  return row;
}

function sourceButton(model) {
  if (!model.sourceUrl) {
    const label = document.createElement("span");
    label.className = "source-label";
    label.textContent = model.sourceLabel || "";
    return label;
  }
  const link = document.createElement("button");
  link.type = "button";
  link.className = "source-link";
  link.textContent = model.sourceLabel || "Source";
  link.addEventListener("click", () => window.mayhem.openExternal(model.sourceUrl));
  return link;
}

function cardHead(kicker, model) {
  const head = document.createElement("div");
  head.className = "card-head";
  const left = document.createElement("div");
  left.className = "card-kicker";
  left.textContent = kicker;
  const right = document.createElement("div");
  right.style.display = "flex";
  right.style.gap = "8px";
  right.style.alignItems = "center";
  if (model.winRate) {
    const badge = document.createElement("span");
    badge.className = "win-badge";
    badge.textContent = model.winRate;
    right.appendChild(badge);
  }
  const source = String(model.sourceLabel || "");
  if (!/arammayhem/i.test(source) && (model.sourceUrl || source)) {
    right.appendChild(sourceButton(model));
  }
  head.append(left, right);
  return head;
}

function renderBuildPathCard(model) {
  const card = document.createElement("article");
  card.className = "guide-card full";
  card.appendChild(cardHead("1 · Build Path", model));
  if (model.choice?.kind === "way") {
    const source = document.createElement("div");
    source.className = "inline-status";
    source.append(sourceButton(model), " · " + model.choice.note);
    card.appendChild(source);
  }
  const split = document.createElement("div");
  split.className = "path-split";
  const start = document.createElement("div");
  start.appendChild(Object.assign(document.createElement("div"), { className: "slot-label", textContent: "START" }));
  const startRow = document.createElement("div");
  startRow.className = "icon-row";
  for (const item of model.starters) startRow.appendChild(itemTile(item));
  start.appendChild(startRow);
  const finalWrap = document.createElement("div");
  finalWrap.appendChild(Object.assign(document.createElement("div"), { className: "slot-label", textContent: "FINAL BUILD" }));
  finalWrap.appendChild(renderFinalRow(model.finalItems));
  split.append(start, finalWrap);
  card.appendChild(split);
  if ((model.situational || []).length) {
    const situ = document.createElement("div");
    situ.className = "situ-row";
    situ.appendChild(Object.assign(document.createElement("div"), { className: "slot-label", textContent: "SITUATIONAL" }));
    for (const item of model.situational) {
      const chip = document.createElement("span");
      chip.className = "situ-chip";
      chip.append(imageOrFallback(itemIcon(item), item.name, "situ-icon"), document.createTextNode(item.name || ""));
      situ.appendChild(chip);
    }
    card.appendChild(situ);
  }
  return card;
}

function renderFunBuildCard(build, model) {
  const card = document.createElement("article");
  card.className = "guide-card full";
  card.appendChild(cardHead("1 · Active Fun Build", model));
  const title = document.createElement("div");
  title.className = "skill-head";
  title.textContent = build.title || build.buildName || "Fun Build";
  card.appendChild(title);
  if (build.whyItWorks) {
    const note = document.createElement("p");
    note.className = "fun-note";
    note.textContent = build.whyItWorks;
    card.appendChild(note);
  }
  if ((build.augments || []).length) {
    const label = document.createElement("div");
    label.className = "slot-label";
    label.textContent = "KEY AUGMENTS";
    const row = document.createElement("div");
    row.className = "augment-row";
    for (const augment of build.augments) {
      const badge = document.createElement("span");
      badge.className = "augment-badge";
      badge.append(imageOrFallback(augment.icon, augment.name, ""), document.createTextNode(augment.name));
      row.appendChild(badge);
    }
    card.append(label, row);
  }
  const finalLabel = document.createElement("div");
  finalLabel.className = "slot-label";
  finalLabel.style.marginTop = "14px";
  finalLabel.textContent = "FINAL BUILD";
  card.append(finalLabel, renderFinalRow(model.finalItems));
  return card;
}

function runeIcon(perk, className) {
  return imageOrFallback(perk && perk.icon, perk && perk.name, className || "");
}

function renderRunesCard(model) {
  const card = document.createElement("article");
  card.className = "guide-card";
  card.appendChild(cardHead("2 · Runes & Spells", { sourceLabel: "", sourceUrl: "" }));
  const layout = document.createElement("div");
  layout.className = "rune-layout";
  const trees = document.createElement("div");
  const runes = model.runes;
  if (runes) {
    const primary = document.createElement("div");
    const pHead = document.createElement("div");
    pHead.className = "tree-head";
    if (runes.primaryStyleIcon) pHead.appendChild(imageOrFallback(runes.primaryStyleIcon, runes.primaryStyleName, ""));
    pHead.appendChild(document.createTextNode(runes.primaryStyleName));
    const key = document.createElement("div");
    key.className = "keystone";
    key.title = (runes.keystone && runes.keystone.name) || "";
    key.appendChild(runeIcon(runes.keystone));
    const minors = document.createElement("div");
    minors.className = "minor-row";
    for (const perk of runes.primaryMinors) {
      const icon = runeIcon(perk);
      icon.title = perk.name || "";
      minors.appendChild(icon);
    }
    primary.append(pHead, key, minors);

    const secondary = document.createElement("div");
    secondary.style.marginTop = "14px";
    const sHead = document.createElement("div");
    sHead.className = "tree-head";
    if (runes.subStyleIcon) sHead.appendChild(imageOrFallback(runes.subStyleIcon, runes.subStyleName, ""));
    sHead.appendChild(document.createTextNode(runes.subStyleName));
    const sMinors = document.createElement("div");
    sMinors.className = "minor-row";
    for (const perk of runes.secondaryMinors) {
      const icon = runeIcon(perk);
      icon.title = perk.name || "";
      sMinors.appendChild(icon);
    }
    const shards = document.createElement("div");
    shards.className = "shard-row";
    shards.appendChild(Object.assign(document.createElement("div"), { className: "slot-label", textContent: "SHARDS" }));
    for (const perk of runes.shards) {
      const icon = runeIcon(perk);
      icon.title = perk.name || "";
      shards.appendChild(icon);
    }
    secondary.append(sHead, sMinors, shards);
    trees.append(primary, secondary);
  }
  const spells = document.createElement("div");
  spells.appendChild(Object.assign(document.createElement("div"), { className: "slot-label", textContent: "SPELLS" }));
  const spellRow = document.createElement("div");
  spellRow.className = "spell-row";
  for (const spell of model.spells) {
    const icon = imageOrFallback(spell.icon, spell.name, "");
    icon.title = spell.name || "";
    spellRow.appendChild(icon);
  }
  spells.appendChild(spellRow);
  layout.append(trees, spells);
  card.appendChild(layout);
  return card;
}

function renderSkillCard(model, kicker) {
  const card = document.createElement("article");
  card.className = "guide-card";
  card.appendChild(cardHead(kicker, { sourceLabel: "", sourceUrl: "" }));
  if (model.skills.maxOrder) {
    const head = document.createElement("div");
    head.className = "skill-head";
    head.textContent = model.skills.maxOrder + (model.choice?.kind === "way" ? " · Mayhem Notes priority" : "");
    card.appendChild(head);
  }
  const grid = document.createElement("div");
  grid.className = "skill-grid";
  grid.appendChild(document.createElement("div"));
  for (let level = 1; level <= 18; level += 1) {
    const col = document.createElement("div");
    col.className = "skill-col";
    col.textContent = String(level);
    grid.appendChild(col);
  }
  for (const row of model.skills.rows) {
    const ability = document.createElement("div");
    ability.className = "skill-ability";
    ability.textContent = row.ability;
    grid.appendChild(ability);
    for (const cell of row.cells) {
      const node = document.createElement("div");
      node.className = `skill-cell${cell.active ? " on" : ""}${cell.next ? " next" : ""}`;
      node.textContent = cell.active ? row.ability : "";
      grid.appendChild(node);
    }
  }
  card.appendChild(grid);
  if (model.skills.footer) {
    const foot = document.createElement("div");
    foot.className = "skill-foot";
    foot.textContent = model.skills.footer;
    card.appendChild(foot);
  }
  return card;
}

function renderOtherFunCard(build, model) {
  const card = document.createElement("article");
  card.className = "guide-card";
  card.appendChild(cardHead(`3 · Other Fun Builds for ${build.championName || "this champion"}`, { sourceLabel: "", sourceUrl: "" }));
  const list = document.createElement("div");
  list.className = "other-fun";
  if (!(model.otherFunBuilds || []).length) {
    list.textContent = "No other researched Fun Builds for this champion.";
  }
  for (const choice of model.otherFunBuilds) {
    const button = document.createElement("button");
    button.type = "button";
    const name = document.createElement("b");
    name.textContent = choice.name || choice.title;
    const why = document.createElement("span");
    why.textContent = choice.whyItWorks || choice.note || "";
    button.append(name, why);
    button.addEventListener("click", async () => {
      await window.mayhem.selectBuild({ buildSlug: choice.slug, skillId: build.selectedSkillId });
    });
    list.appendChild(button);
  }
  card.appendChild(list);
  return card;
}

function renderBuildStrip(build, model) {
  const strip = document.createElement("div");
  strip.className = "build-strip";
  const tabs = document.createElement("div");
  tabs.className = "build-tabs";
  for (const choice of model.builds) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `build-choice${choice.slug === build.selectedBuildSlug ? " active" : ""}`;
    button.textContent = choice.name;
    if (choice.kind === "way") button.title = choice.note + " Max " + choice.skillOrder;
    button.addEventListener("click", async () => {
      await window.mayhem.selectBuild({ buildSlug: choice.slug, skillId: build.selectedSkillId });
    });
    tabs.appendChild(button);
  }
  const actions = document.createElement("div");
  actions.className = "build-actions";
  const status = document.createElement("span");
  status.className = "inline-status";
  if (model.allowRunes) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Apply runes";
    button.addEventListener("click", async () => {
      setInlineStatus(status, await window.mayhem.applyRunes());
    });
    actions.appendChild(button);
  }
  if (model.allowSpells) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Apply spells";
    button.addEventListener("click", async () => {
      setInlineStatus(status, await window.mayhem.applySpells());
    });
    actions.appendChild(button);
  }
  if (build.ok) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Add item set";
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        const result = await window.mayhem.addItemSet({ from: "live", championId: build.championId, buildSlug: build.selectedBuildSlug });
        if (desktopUi.championBuild?.championId === build.championId) {
          feedbackChampion = build.championId;
          shopFeedback.hidden = false;
          setInlineStatus(shopFeedback, result);
        }
      } finally {
        button.disabled = false;
      }
    });
    actions.appendChild(button);
  }
  actions.appendChild(status);
  strip.append(tabs, actions);
  return strip;
}

const shopFeedback = document.getElementById("shop-feedback");
let feedbackChampion = "";
function renderMatchNotes(build, live) {
  const tips = matchAdvice(desktopUi.roster, live?.items);
  if (build.shopStatus) {
    const status = document.createElement("div");
    status.className = "shop-status";
    status.textContent = build.shopStatus;
    liveGuide.append(status);
  }
  if (!tips.length) return;
  const box = document.createElement("section");
  box.className = "match-notes";
  for (const tip of tips) {
    const line = document.createElement("div");
    const heading = document.createElement("strong");
    heading.textContent = tip.title + " · " + tip.enemies.join(", ");
    line.append(heading, document.createTextNode(tip.detail));
    box.append(line);
  }
  liveGuide.append(box);
}

function renderGuide(build, live) {
  liveGuide.replaceChildren();
  if (!build) {
    liveGuide.hidden = true;
    liveGuide.dataset.ready = "0";
    return;
  }
  liveGuide.dataset.ready = "1";
  const model = LiveGuide.liveGuideModel({ build, live, liveFunBuilds: desktopUi.liveFunBuilds });
  liveGuide.appendChild(renderBuildStrip(build, model));
  if (!build.ok && build.message) {
    const note = document.createElement("p");
    note.className = "help";
    note.textContent = build.message;
    liveGuide.appendChild(note);
  }
  const grid = document.createElement("div");
  grid.className = "guide-grid";
  if (model.funActive) {
    grid.appendChild(renderFunBuildCard(build, model));
    grid.appendChild(renderSkillCard(model, "2 · Skill Order"));
    grid.appendChild(renderOtherFunCard(build, model));
  } else {
    grid.appendChild(renderBuildPathCard(model));
    if (model.mayhem) {
      grid.appendChild(renderSkillCard(model, "2 · Skill Order"));
      grid.appendChild(renderOtherFunCard(build, model));
    } else {
      grid.appendChild(renderRunesCard(model));
      grid.appendChild(renderSkillCard(model, "3 · Skill Order"));
    }
  }
  renderMatchNotes(build, live);
  liveGuide.appendChild(grid);
  setLiveView(liveView);
}

function renderLive(roster, build, funPayload, live) {
  const data = roster || { waiting: true };
  if (feedbackChampion !== build?.championId || data.waiting) shopFeedback.hidden = true;
  const you = youPlayer(data);
  const champName = displayChampionName(build, you);
  const champId = (build && build.championId) || (you && you.championId) || "";
  liveChampName.textContent = champName;
  const nextPortrait = imageOrFallback(portraitUrl(champId), champName, "live-portrait");
  nextPortrait.id = "live-portrait";
  const currentPortrait = document.getElementById("live-portrait");
  if (currentPortrait) currentPortrait.replaceWith(nextPortrait);
  const count = LiveGuide.playerCount(data);
  const playersBtn = liveViewToggle.querySelector('[data-live-view="players"]');
  if (playersBtn) {
    playersBtn.textContent = `Players (${count})`;
    playersBtn.classList.toggle("has-flags", Boolean(data.scout && data.scout.notable));
  }

  liveTables.replaceChildren();
  if (!data.inGame || data.waiting) {
    liveWaiting.hidden = false;
    liveWaiting.textContent = data.message || "Start a match or custom game to see the players here.";
    liveMeta.textContent = data.patch ? `Patch ${data.patch}` : "";
    regionBadge.hidden = !data.regionBadge;
    regionBadge.textContent = data.regionBadge || "";
    renderGuide(build, live);
    livePlayers.hidden = true;
    return;
  }
  liveWaiting.hidden = true;
  liveMeta.textContent = LiveGuide.modePatchTimer(data, data.patch);
  regionBadge.hidden = !data.regionBadge;
  regionBadge.textContent = data.regionBadge || "";
  liveTables.classList.toggle("single-team", teamBlocks(data).length === 1);
  liveTables.appendChild(renderLobbySummary(data));
  for (const block of teamBlocks(data)) {
    liveTables.appendChild(renderTeam(block.title, block.side, block.players));
  }
  renderGuide(build, live);
  setLiveView(liveView);
  updateCredit();
}

function renderSettings(settings, connected) {
  const next = settings || {};
  if (clientPill) {
    clientPill.replaceChildren();
    const dot = document.createElement("span");
    dot.className = "status-dot";
    clientPill.append(dot, document.createTextNode(connected ? "League client connected" : "Waiting for League client"));
    clientPill.classList.toggle("on", Boolean(connected));
  }
  setSwitch(autoRunes, next.autoImportRunes === true);
  setSwitch(autoSpells, next.autoImportSpells === true);
  setSwitch(autoItems, next.autoAddItemSets === true);
  setSwitch(autoHud, next.autoHud !== false);
  setSwitch(skillLevelup, next.showSkillLevelUp !== false);
  if (hudScale && next.hudScale) hudScale.value = String(next.hudScale);
}

function currentQuery() {
  return buildSearch.value || "";
}

function renderBuildList() {
  if (!funBuilds) return;
  buildList.replaceChildren();
  if (buildMode === "champion") {
    const { rows, selected } = searchBuilds(funBuilds, buildMode, currentQuery(), selectedChampion);
    const realCount = funBuilds.champions.filter((champ) => champ.championId).length;
    listCaption.textContent = currentQuery().trim()
      ? `${rows.length} champions`
      : `${realCount} champions with builds`;
    selectedChampion = selected;
    for (const champ of rows) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `list-row${champ.name === selectedChampion ? " active" : ""}`;
      button.append(
        imageOrFallback(portraitUrl(champ.portraitId || champ.championId), champ.name, "list-icon"),
        Object.assign(document.createElement("span"), { textContent: champ.name }),
        Object.assign(document.createElement("span"), { textContent: String(champ.buildCount) }),
      );
      button.addEventListener("click", () => {
        selectedChampion = champ.name;
        desktopUi.selectedChampion = selectedChampion;
        renderBuilds();
      });
      buildList.appendChild(button);
      if (champ.name === selectedChampion) button.scrollIntoView({ block: "nearest" });
    }
  } else {
    const { rows, selected } = searchBuilds(funBuilds, buildMode, currentQuery(), selectedAugment);
    listCaption.textContent = currentQuery().trim() ? `${rows.length} augments` : `${funBuilds.augments.length} augments with builds`;
    selectedAugment = selected;
    for (const augment of rows) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `list-row${augment.name === selectedAugment ? " active" : ""}`;
      const left = document.createElement("span");
      left.style.display = "flex";
      left.style.alignItems = "center";
      left.style.gap = "6px";
      const dot = document.createElement("span");
      dot.className = `rarity-dot ${augment.rarity || ""}`;
      left.append(dot, imageOrFallback(augment.icon, augment.name, "list-icon"));
      button.append(
        left,
        Object.assign(document.createElement("span"), { textContent: augment.name }),
        Object.assign(document.createElement("span"), { textContent: String(augment.buildCount) }),
      );
      button.style.gridTemplateColumns = "52px 1fr auto";
      button.addEventListener("click", () => {
        selectedAugment = augment.name;
        desktopUi.selectedAugment = selectedAugment;
        renderBuilds();
      });
      buildList.appendChild(button);
      if (augment.name === selectedAugment) button.scrollIntoView({ block: "nearest" });
    }
  }
}

function renderPills(build) {
  const pills = document.createElement("div");
  pills.className = "pills";
  for (const augment of build.augments || []) {
    const pill = document.createElement("span");
    pill.className = `pill ${augment.rarity || ""}`;
    pill.append(imageOrFallback(augment.icon, augment.name, ""), document.createTextNode(augment.name));
    pills.appendChild(pill);
  }
  if ((build.items || []).length) {
    const label = document.createElement("span");
    label.className = "playstyle";
    label.textContent = "Items";
    pills.appendChild(label);
    for (const item of build.items) {
      const chip = document.createElement("span");
      chip.className = "item";
      chip.title = item.name;
      chip.append(imageOrFallback(itemUrl(item.gameItemId), item.name, ""), document.createTextNode(item.name));
      pills.appendChild(chip);
    }
  }
  return pills;
}

function renderBuildCard(build) {
  const card = document.createElement("article");
  card.className = "build-card";
  const title = document.createElement("div");
  title.className = "build-title";
  const name = document.createElement("b");
  name.textContent = build.title;
  title.appendChild(name);
  if (build.playstyleTag) {
    const tag = document.createElement("span");
    tag.className = "playstyle";
    tag.textContent = build.playstyleTag;
    title.appendChild(tag);
  }
  if (build.sourceRating) {
    const tier = document.createElement("span");
    tier.className = "tier";
    tier.textContent = build.sourceRating;
    title.appendChild(tier);
  }
  const writeup = document.createElement("p");
  writeup.className = "writeup";
  writeup.textContent = build.whyItWorks || "";
  card.append(title, writeup, renderPills(build));
  if (build.plan) {
    const path = document.createElement("details");
    path.className = "fun-path";
    const summary = document.createElement("summary");
    summary.textContent = "View component order";
    path.appendChild(summary);
    for (const [index, step] of build.plan.steps.entries()) {
      const line = document.createElement("div");
      line.textContent = (index ? index + ". " : "Start · ") + step;
      path.appendChild(line);
    }
    const final = document.createElement("div");
    final.className = "pills final-plan";
    const label = document.createElement("span");
    label.className = "playstyle";
    label.textContent = "Suggested final build";
    final.appendChild(label);
    for (const item of build.plan.items.final) {
      const icon = imageOrFallback(itemUrl(item.id), item.name, "");
      icon.title = item.name;
      final.appendChild(icon);
    }
    card.append(final, path);
    const actions = document.createElement("div");
    actions.className = "card-actions";
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = build.championId ? "Add item set" : "Add to current champion";
    const status = document.createElement("span");
    status.className = "inline-status";
    button.addEventListener("click", async () => {
      setInlineStatus(status, await window.mayhem.addItemSet({ from: "fun", buildId: build.id }));
    });
    actions.append(button, status);
    card.appendChild(actions);
  }
  return card;
}

function renderChampionDetail() {
  const champ = [...funBuilds.champions, ...funBuilds.trapOnlyChampions].find((row) => row.name === selectedChampion);
  buildDetail.replaceChildren();
  if (!champ) {
    buildDetail.textContent = "No champion matches that search.";
    return;
  }
  const head = document.createElement("div");
  head.className = "detail-head";
  head.appendChild(imageOrFallback(portraitUrl(champ.portraitId || champ.championId), champ.name, "detail-icon"));
  const copy = document.createElement("div");
  copy.className = "detail-copy";
  const title = document.createElement("h2");
  title.textContent = champ.name;
  const sub = document.createElement("div");
  sub.className = "detail-sub";
  sub.textContent = champ.buildCount
    ? `${champ.buildCount} researched build${champ.buildCount === 1 ? "" : "s"}`
    : "No verified fun builds for this champion";
  copy.append(title, sub);
  head.appendChild(copy);
  buildDetail.appendChild(head);
  const builds = (champ.buildIds || []).map((id) => funBuilds.byId[id]).filter(Boolean);
  for (const build of builds) buildDetail.appendChild(renderBuildCard(build));
  const traps = (funBuilds.trapsByChampion && funBuilds.trapsByChampion[champ.name]) || [];
  if (traps.length) {
    const block = document.createElement("div");
    block.className = "trap-block";
    const heading = document.createElement("h3");
    heading.textContent = "Skip / Trap notes";
    block.appendChild(heading);
    for (const trap of traps) block.appendChild(renderBuildCard(trap));
    buildDetail.appendChild(block);
  }
}

function renderAugmentDetail() {
  const augment = funBuilds.augments.find((row) => row.name === selectedAugment);
  buildDetail.replaceChildren();
  if (!augment) {
    buildDetail.textContent = "No augment matches that search.";
    return;
  }
  const head = document.createElement("div");
  head.className = "detail-head";
  head.appendChild(imageOrFallback(augment.icon, augment.name, "detail-icon"));
  const copy = document.createElement("div");
  copy.className = "detail-copy";
  const title = document.createElement("h2");
  title.textContent = augment.name;
  if (augment.rarity) {
    const rarity = document.createElement("span");
    rarity.className = "playstyle";
    rarity.textContent = ` ${augment.rarity.charAt(0).toUpperCase()}${augment.rarity.slice(1)}`;
    title.appendChild(rarity);
  }
  const sub = document.createElement("div");
  sub.className = "detail-sub";
  sub.textContent = augment.description || "";
  copy.append(title, sub);
  head.appendChild(copy);
  const counts = document.createElement("div");
  counts.className = "detail-sub";
  counts.style.marginLeft = "auto";
  counts.textContent = `${augment.buildCount} builds · ${augment.championCount} champions`;
  head.appendChild(counts);
  buildDetail.appendChild(head);
  const builds = (augment.buildIds || []).map((id) => funBuilds.byId[id]).filter(Boolean);
  for (const build of builds) {
    const card = renderBuildCard(build);
    const champ = document.createElement("div");
    champ.className = "playstyle";
    champ.style.marginBottom = "4px";
    champ.textContent = build.champion;
    card.insertBefore(champ, card.firstChild);
    buildDetail.appendChild(card);
  }
}

function renderBuilds() {
  renderBuildList();
  if (!funBuilds) return;
  if (buildMode === "champion") renderChampionDetail();
  else renderAugmentDetail();
}

function fillNames(names) {
  if (namesList.childElementCount === names.length) return;
  namesList.replaceChildren();
  for (const name of names) {
    const option = document.createElement("option");
    option.value = name;
    namesList.appendChild(option);
  }
}

function renderOverlay(state) {
  overlayBanner.textContent = state.banner || "";
  fillNames(state.names || []);
  readout.replaceChildren();
  for (const note of state.notes || []) {
    if (!note.name && !(note.lines || []).length) continue;
    const block = document.createElement("div");
    block.className = "note";
    const title = document.createElement("b");
    title.textContent = note.name || note.label;
    const meta = document.createElement("div");
    meta.textContent = [note.destiny?.label, note.destiny?.name, note.grade, note.gradeSource, note.label, note.badge].filter(Boolean).join(" · ");
    const items = document.createElement("ul");
    for (const line of note.lines || []) {
      const li = document.createElement("li");
      li.textContent = line;
      items.appendChild(li);
    }
    block.append(title, meta, items);
    if (note.funBuild) {
      const callout = document.createElement("div");
      callout.className = "fun-callout";
      const pill = document.createElement("span");
      pill.className = "fun-pill";
      pill.textContent = note.funBuild.badge || "Fun build";
      callout.appendChild(pill);
      const titles = (note.funBuild.titles || []).join(" · ");
      if (titles) callout.append(document.createTextNode(` ${titles}`));
      if (note.funBuild.why) {
        const why = document.createElement("div");
        why.textContent = note.funBuild.why;
        callout.appendChild(why);
      }
      block.appendChild(callout);
    }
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
  liveLine.textContent = bits.join(" ");
  const pageGuide = state.guide;
  if (pageGuide && (pageGuide.items || []).length) {
    const skill = pageGuide.skills ? ` Skills ${pageGuide.skills}.` : "";
    guide.textContent = `Usual build: ${pageGuide.items.join(", ")}.${skill}`;
  } else {
    guide.textContent = "";
  }
  about.textContent = state.descriptionsNote || "";
  const status = state.status || {};
  statusLine.textContent = [status.line1, status.line2].filter(Boolean).join(" · ");
  (state.notes || []).forEach((note, index) => {
    if (inputs[index] && !inputs[index].value && note && note.name) inputs[index].value = note.name;
  });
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
    new Promise((resolve) => setTimeout(resolve, 5000)),
  ]);
}

for (const button of document.querySelectorAll(".tab")) {
  button.addEventListener("click", () => {
    const next = button.getAttribute("data-tab");
    setTab(next);
    desktopUi.tab = next;
    window.mayhem.setDesktopTab(next);
  });
}

for (const button of document.querySelectorAll(".toggle-btn")) {
  button.addEventListener("click", () => {
    buildMode = button.getAttribute("data-mode");
    desktopUi.buildMode = buildMode;
    for (const other of document.querySelectorAll(".toggle-btn")) {
      other.classList.toggle("active", other === button);
    }
    renderBuilds();
  });
}

for (const button of liveViewToggle.querySelectorAll("[data-live-view]")) {
  button.addEventListener("click", () => setLiveView(button.getAttribute("data-live-view")));
}

buildSearch.addEventListener("input", () => {
  // Start a new query at the best match, keeping explicit clicks until the next edit.
  if (buildMode === "champion") selectedChampion = currentQuery().trim() ? null : desktopUi.selectedChampion;
  else selectedAugment = currentQuery().trim() ? null : desktopUi.selectedAugment;
  renderBuilds();
});

async function persistToggle() {
  await window.mayhem.saveSettings({
    autoImportRunes: switchOn(autoRunes),
    autoImportSpells: switchOn(autoSpells),
    autoAddItemSets: switchOn(autoItems),
    showSkillLevelUp: skillLevelup ? switchOn(skillLevelup) : true,
    autoHud: switchOn(autoHud),
    hudScale: hudScale ? Number(hudScale.value) : 100,
  });
}

for (const node of [autoRunes, autoSpells, autoItems, skillLevelup, autoHud]) {
  if (!node) continue;
  node.addEventListener("click", async () => {
    setSwitch(node, !switchOn(node));
    await persistToggle();
  });
}
if (hudScale) hudScale.addEventListener("change", () => { setSwitch(autoHud, false); persistToggle(); });

for (const button of document.querySelectorAll("[data-hud-scale]")) {
  button.addEventListener("click", async () => {
    const scale = Number(button.getAttribute("data-hud-scale"));
    setSwitch(autoHud, false);
    if (hudScale) hudScale.value = String(scale);
    await persistToggle();
  });
}

for (const button of document.querySelectorAll("[data-hud-nudge]")) {
  button.addEventListener("click", () => {
    const [dx, dy] = button.getAttribute("data-hud-nudge").split(",").map(Number);
    window.mayhem.hudNudge(dx, dy);
  });
}

document.getElementById("remove-blitz-sets")?.addEventListener("click", async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try { setInlineStatus(itemSetStatus, await window.mayhem.removeBlitzSets()); }
  finally { button.disabled = false; }
});
const removeItemSets = document.getElementById("remove-item-sets");
if (removeItemSets) {
  removeItemSets.addEventListener("click", async () => {
    setInlineStatus(itemSetStatus, await window.mayhem.removeItemSets());
  });
}

document.getElementById("show").addEventListener("click", () => {
  window.mayhem.setOffer(inputs.map((input) => input.value));
});
document.getElementById("clear").addEventListener("click", () => {
  window.mayhem.clearOffer();
});
document.getElementById("credit").addEventListener("click", () => {
  const url = document.getElementById("credit").dataset.url;
  window.mayhem.openCredit(url || undefined);
});

for (const button of document.querySelectorAll("[data-mark]")) {
  button.addEventListener("click", () => {
    const index = Number(button.getAttribute("data-mark"));
    const typed = inputs[index].value.trim();
    const offered = overlayState && overlayState.notes && overlayState.notes[index] && overlayState.notes[index].name;
    window.mayhem.markTaken(typed || offered || "");
  });
}

for (const button of document.querySelectorAll("[data-nudge]")) {
  button.addEventListener("click", () => {
    const [dx, dy] = button.getAttribute("data-nudge").split(",").map(Number);
    window.mayhem.nudge(dx, dy);
  });
}

window.mayhem.onState((state) => {
  overlayState = state;
  document.getElementById("hud-source").textContent = state.hud?.source || "";
  renderOverlay(state);
});

window.mayhem.onDesktop(async (state) => {
  desktopState = state;
  desktopUi = window.MayhemDesktopState.applyDesktopPayload(desktopUi, state);
  if (desktopUi.tabChanged || (!toldReady && desktopUi.tab)) setTab(desktopUi.tab);
  tab = desktopUi.tab;
  if (desktopUi.liveView) liveView = desktopUi.liveView;
  if (desktopUi.patch) {
    document.getElementById("patch-label").textContent = `Patch ${desktopUi.patch}`;
    document.getElementById("builds-patch").textContent = `Patch ${desktopUi.patch}`;
  }
  if (desktopUi.buildsChanged) {
    funBuilds = desktopUi.funBuilds;
    selectedChampion = desktopUi.selectedChampion;
    selectedAugment = desktopUi.selectedAugment;
    buildMode = desktopUi.buildMode;
    for (const button of document.querySelectorAll(".toggle-btn")) {
      button.classList.toggle("active", button.getAttribute("data-mode") === buildMode);
    }
    renderBuilds();
  }
  if (desktopUi.rosterChanged || desktopUi.championBuildChanged || desktopUi.liveFunBuildsChanged || desktopUi.liveGuideChanged) {
    renderLive(desktopUi.roster, desktopUi.championBuild, desktopUi.liveFunBuilds, desktopUi.liveGuide);
  }
  if (desktopUi.settingsChanged || desktopUi.settings) {
    renderSettings(desktopUi.settings, desktopUi.clientConnected);
  }
  if (!toldReady) {
    toldReady = true;
    await iconsSettled();
    window.mayhem.desktopReady();
  }
});

function quickFind() {
  document.querySelector('[data-tab="builds"]').click();
  buildSearch.focus();
  buildSearch.select();
}
document.getElementById("quick-find").addEventListener("click", quickFind);
document.addEventListener("keydown", event => {
  if (event.ctrlKey && event.key.toLowerCase() === "k") {
    event.preventDefault();
    quickFind();
  }
});

window.mayhem.desktopBoot();
