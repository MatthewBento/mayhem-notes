"use strict";

const DDRAGON = "16.24.1";

const liveMeta = document.getElementById("live-meta");
const regionBadge = document.getElementById("region-badge");
const liveWaiting = document.getElementById("live-waiting");
const liveTables = document.getElementById("live-tables");
const champBuild = document.getElementById("champ-build");
const liveFunBuilds = document.getElementById("live-fun-builds");
const liveTop = document.getElementById("live-top");
const clientPill = document.getElementById("client-pill");
const autoRunes = document.getElementById("auto-runes");
const autoSpells = document.getElementById("auto-spells");
const autoItems = document.getElementById("auto-items");
const skillLevelup = document.getElementById("skill-levelup");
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
}

function rankClass(text, tier) {
  const value = String(text || "").toLowerCase();
  if (value === "hidden") return "rank hidden";
  if (value === "unranked") return "rank unranked";
  if (value === "—" || !value) return "rank unknown";
  return `rank ${tier || value.split(" ")[0]}`;
}

function renderTeam(title, side, players) {
  const wrap = document.createElement("div");
  wrap.className = `team ${side}`;
  const heading = document.createElement("h2");
  heading.textContent = `${title} · ${players.length} players`;
  const head = document.createElement("div");
  head.className = "team-head";
  for (const label of ["Champion and player", "Solo/Duo", "Flex", "Profiles"]) {
    const cell = document.createElement("span");
    cell.textContent = label;
    head.appendChild(cell);
  }
  wrap.append(heading, head);
  for (const player of players) {
    const row = document.createElement("div");
    row.className = "player-row";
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
    } else {
      riot.append(document.createTextNode(player.riotId || "Unknown player"));
      if (player.you) {
        const pill = document.createElement("span");
        pill.className = "you";
        pill.textContent = "You";
        riot.appendChild(pill);
      }
    }
    copy.append(champ, riot);
    who.appendChild(copy);

    const solo = document.createElement("div");
    solo.className = rankClass(player.solo, player.soloTier);
    solo.textContent = player.solo || "—";
    const flex = document.createElement("div");
    flex.className = rankClass(player.flex, player.flexTier);
    flex.textContent = player.flex || "—";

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
    row.append(who, solo, flex, links);
    wrap.appendChild(row);
  }
  return wrap;
}

function itemIcon(item) {
  if (item && item.icon) return item.icon;
  return itemUrl(item && (item.gameItemId || item.id));
}

function renderIconRow(label, entries, className) {
  const line = document.createElement("div");
  line.className = "build-line";
  const kicker = document.createElement("span");
  kicker.className = "build-kicker";
  kicker.textContent = label;
  line.appendChild(kicker);
  for (const entry of entries || []) {
    const chip = document.createElement("span");
    chip.className = "item";
    chip.title = entry.name || "";
    chip.append(
      imageOrFallback(entry.icon || itemIcon(entry), entry.name, className || ""),
      document.createTextNode(entry.name || String(entry.id || "")),
    );
    line.appendChild(chip);
  }
  return line;
}

function setInlineStatus(node, result) {
  if (!node) return;
  node.textContent = (result && result.message) || "";
  node.classList.toggle("bad", Boolean(result && result.ok === false));
}

function renderChampionBuild(build) {
  champBuild.replaceChildren();
  if (!build) {
    champBuild.hidden = true;
    syncLiveTop();
    return;
  }
  champBuild.hidden = false;
  const heading = document.createElement("h2");
  heading.textContent = build.championName ? `Your Champion Build · ${build.championName}` : "Your Champion Build";
  champBuild.appendChild(heading);
  if (build.title) {
    const title = document.createElement("div");
    title.className = "playstyle";
    title.textContent = build.title;
    champBuild.appendChild(title);
  }
  if (!build.ok && build.message) {
    const note = document.createElement("p");
    note.className = "help";
    note.textContent = build.message;
    champBuild.appendChild(note);
  }
  if (build.runes && (build.runes.perks || []).length) {
    champBuild.appendChild(renderIconRow("Runes", build.runes.perks, "rune-icon"));
  } else if (build.mode === "mayhem") {
    const note = document.createElement("p");
    note.className = "help";
    note.textContent = "No published rune page for Mayhem.";
    champBuild.appendChild(note);
  }
  if ((build.spells || []).length) champBuild.appendChild(renderIconRow("Spells", build.spells, "spell-icon"));
  const items = build.items || {};
  if ((build.builds || []).length) {
    const selector = document.createElement("div");
    selector.className = "build-selector";
    for (const choice of build.builds) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `build-choice${choice.slug === build.selectedBuildSlug ? " active" : ""}`;
      const rates = [choice.pickRate, choice.winRate].filter(Boolean).join(" · ");
      button.textContent = rates ? `${choice.name} · ${rates}` : choice.name;
      button.title = choice.note || choice.title || choice.name;
      button.addEventListener("click", async () => {
        await window.mayhem.selectBuild({ buildSlug: choice.slug, skillId: build.selectedSkillId });
      });
      selector.appendChild(button);
    }
    champBuild.appendChild(selector);
  }
  if ((build.skillOrders || []).length > 1) {
    const selector = document.createElement("div");
    selector.className = "build-selector";
    for (const choice of build.skillOrders) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `build-choice${choice.id === build.selectedSkillId ? " active" : ""}`;
      const rates = [choice.pickRate, choice.winRate].filter(Boolean).join(" · ");
      button.textContent = rates ? `${choice.name} · ${rates}` : choice.order || choice.name;
      button.addEventListener("click", async () => {
        await window.mayhem.selectBuild({ buildSlug: build.selectedBuildSlug, skillId: choice.id });
      });
      selector.appendChild(button);
    }
    champBuild.appendChild(selector);
  }
  if ((items.starter || []).length) champBuild.appendChild(renderIconRow("Starters", items.starter));
  const finalItems = (items.final || []).length ? items.final : [...(items.core || []), ...(items.boots || [])].slice(0, 6);
  if (finalItems.length) champBuild.appendChild(renderIconRow("Final Build", finalItems));
  if ((items.situational || []).length) champBuild.appendChild(renderIconRow("Situational", items.situational));
  if (build.skillOrder || (build.skillPath || []).length) {
    const skills = document.createElement("div");
    skills.className = "build-line";
    const kicker = document.createElement("span");
    kicker.className = "build-kicker";
    kicker.textContent = "Skills";
    const order = document.createElement("span");
    const path = (build.skillPath || []).length ? build.skillPath.join(" ") : "";
    order.textContent = path ? `${build.skillOrder || ""} · ${path}`.replace(/^ · /, "") : build.skillOrder;
    skills.append(kicker, order);
    champBuild.appendChild(skills);
  }
  if (build.sourceUrl) {
    const link = document.createElement("button");
    link.type = "button";
    link.className = "source-link";
    link.textContent = `${build.sourceLabel || build.source || "Source"} ↗`;
    link.addEventListener("click", () => window.mayhem.openExternal(build.sourceUrl));
    champBuild.appendChild(link);
  }
  const actions = document.createElement("div");
  actions.className = "build-actions";
  const status = document.createElement("span");
  status.className = "inline-status";
  if (build.allowRunes) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Apply runes";
    button.addEventListener("click", async () => {
      setInlineStatus(status, await window.mayhem.applyRunes());
    });
    actions.appendChild(button);
  }
  if (build.allowSpells) {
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
      setInlineStatus(status, await window.mayhem.addItemSet({ from: "live", buildSlug: build.selectedBuildSlug }));
    });
    actions.appendChild(button);
    if ((build.builds || []).length > 1) {
      const all = document.createElement("button");
      all.type = "button";
      all.textContent = "Add all item sets";
      all.addEventListener("click", async () => {
        setInlineStatus(status, await window.mayhem.addItemSet({ from: "all" }));
      });
      actions.appendChild(all);
    }
  }
  actions.appendChild(status);
  champBuild.appendChild(actions);
  syncLiveTop();
}

function syncLiveTop() {
  if (!liveTop) return;
  const showBuild = champBuild && !champBuild.hidden;
  const showFun = liveFunBuilds && !liveFunBuilds.hidden;
  liveTop.hidden = !showBuild && !showFun;
  liveTop.classList.toggle("solo", !(showBuild && showFun));
}

function renderLiveFunBuilds(payload) {
  liveFunBuilds.replaceChildren();
  if (!payload || !(payload.builds || []).length) {
    liveFunBuilds.hidden = true;
    syncLiveTop();
    return;
  }
  liveFunBuilds.hidden = false;
  const heading = document.createElement("h2");
  heading.textContent = payload.championName
    ? `Fun Builds · ${payload.championName}`
    : "Fun Builds";
  liveFunBuilds.appendChild(heading);
  const list = document.createElement("div");
  list.className = "live-fun-list";
  for (const build of payload.builds) {
    list.appendChild(renderBuildCard(build));
  }
  liveFunBuilds.appendChild(list);
  syncLiveTop();
}

function renderLive(roster, build, funPayload) {
  const data = roster || { waiting: true };
  liveTables.replaceChildren();
  renderChampionBuild(build);
  renderLiveFunBuilds(funPayload);
  if (!data.inGame || data.waiting) {
    liveWaiting.hidden = false;
    liveWaiting.textContent = data.message || "Waiting for a League game — start a match or custom game and players will appear here";
    liveMeta.textContent = data.patch ? `Patch ${data.patch}` : "";
    regionBadge.hidden = !data.regionBadge;
    regionBadge.textContent = data.regionBadge || "";
    if (!build) champBuild.hidden = true;
    syncLiveTop();
    return;
  }
  liveWaiting.hidden = true;
  const bits = [data.gameMode, data.patch ? `Patch ${data.patch}` : "", data.status, data.timer].filter(Boolean);
  liveMeta.textContent = bits.join(" · ");
  regionBadge.hidden = !data.regionBadge;
  regionBadge.textContent = data.regionBadge || "";
  liveTables.append(renderTeam("Blue team", "blue", data.blue || []), renderTeam("Red team", "red", data.red || []));
}

function renderSettings(settings, connected) {
  const next = settings || {};
  if (clientPill) {
    clientPill.textContent = connected ? "League client connected" : "Waiting for League client";
    clientPill.classList.toggle("on", Boolean(connected));
  }
  if (autoRunes) autoRunes.checked = next.autoImportRunes === true;
  if (autoSpells) autoSpells.checked = next.autoImportSpells === true;
  if (autoItems) autoItems.checked = next.autoAddItemSets === true;
  if (skillLevelup) skillLevelup.checked = next.showSkillLevelUp !== false;
  if (hudScale && next.hudScale) hudScale.value = String(next.hudScale);
}

function currentQuery() {
  return buildSearch.value || "";
}

function championRows() {
  if (!funBuilds) return [];
  const query = currentQuery().trim().toLowerCase();
  const all = [...funBuilds.champions, ...(query ? funBuilds.trapOnlyChampions : [])];
  if (!query) return funBuilds.champions;
  return all.filter((champ) => championMatches(champ, query));
}

function augmentRows() {
  if (!funBuilds) return [];
  const query = currentQuery().trim().toLowerCase();
  if (!query) return funBuilds.augments;
  return funBuilds.augments.filter((augment) => augmentMatches(augment, query));
}

function buildMatches(build, query) {
  if (!build) return false;
  const hay = [
    build.champion,
    build.title,
    build.playstyleTag,
    build.whyItWorks,
    ...(build.augments || []).map((augment) => augment.name),
    ...(build.items || []).map((item) => item.name || item),
  ]
    .join(" ")
    .toLowerCase();
  return hay.includes(query);
}

function championMatches(champ, query) {
  if (champ.name.toLowerCase().includes(query)) return true;
  const builds = (champ.buildIds || []).map((id) => funBuilds.byId[id]).filter(Boolean);
  if (builds.some((build) => buildMatches(build, query))) return true;
  const traps = (funBuilds.trapsByChampion && funBuilds.trapsByChampion[champ.name]) || [];
  return traps.some((trap) => buildMatches(trap, query));
}

function augmentMatches(augment, query) {
  if (augment.name.toLowerCase().includes(query) || String(augment.description || "").toLowerCase().includes(query)) return true;
  const builds = (augment.buildIds || []).map((id) => funBuilds.byId[id]).filter(Boolean);
  return builds.some((build) => buildMatches(build, query));
}

function renderBuildList() {
  if (!funBuilds) return;
  buildList.replaceChildren();
  if (buildMode === "champion") {
    const rows = championRows();
    const realCount = funBuilds.champions.filter((champ) => champ.championId).length;
    listCaption.textContent = currentQuery().trim()
      ? `${rows.length} champions`
      : `${realCount} champions with builds`;
    if (!rows.some((row) => row.name === selectedChampion) && rows[0]) selectedChampion = rows[0].name;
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
    const rows = augmentRows();
    listCaption.textContent = currentQuery().trim() ? `${rows.length} augments` : `${funBuilds.augments.length} augments with builds`;
    if (!rows.some((row) => row.name === selectedAugment) && rows[0]) selectedAugment = rows[0].name;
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
  if (build.sourceUrl) {
    const link = document.createElement("button");
    link.type = "button";
    link.className = "source-link";
    link.textContent = `${build.sourceLabel} ↗`;
    link.addEventListener("click", () => window.mayhem.openExternal(build.sourceUrl));
    pills.appendChild(link);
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
    const site = ((build.sources || [])[0] && build.sources[0].site) || "source";
    tier.textContent = `${site} ${build.sourceRating}`;
    title.appendChild(tier);
  }
  const writeup = document.createElement("p");
  writeup.className = "writeup";
  writeup.textContent = build.whyItWorks || "";
  card.append(title, writeup, renderPills(build));
  if ((build.items || []).length) {
    const actions = document.createElement("div");
    actions.className = "card-actions";
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Add item set";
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
    ? `${champ.buildCount} build${champ.buildCount === 1 ? "" : "s"} from community sources`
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
    meta.textContent = [note.label, note.badge].filter(Boolean).join(" · ");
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

buildSearch.addEventListener("input", () => renderBuilds());

async function persistToggle() {
  await window.mayhem.saveSettings({
    autoImportRunes: autoRunes.checked,
    autoImportSpells: autoSpells.checked,
    autoAddItemSets: autoItems.checked,
    showSkillLevelUp: skillLevelup ? skillLevelup.checked : true,
    hudScale: hudScale ? Number(hudScale.value) : 100,
  });
}

if (autoRunes) autoRunes.addEventListener("change", persistToggle);
if (autoSpells) autoSpells.addEventListener("change", persistToggle);
if (autoItems) autoItems.addEventListener("change", persistToggle);
if (skillLevelup) skillLevelup.addEventListener("change", persistToggle);
if (hudScale) hudScale.addEventListener("change", persistToggle);

for (const button of document.querySelectorAll("[data-hud-scale]")) {
  button.addEventListener("click", async () => {
    const scale = Number(button.getAttribute("data-hud-scale"));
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
  window.mayhem.openCredit();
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
  renderOverlay(state);
});

window.mayhem.onDesktop(async (state) => {
  desktopState = state;
  desktopUi = window.MayhemDesktopState.applyDesktopPayload(desktopUi, state);
  if (desktopUi.tabChanged || (!toldReady && desktopUi.tab)) setTab(desktopUi.tab);
  tab = desktopUi.tab;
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
  if (desktopUi.rosterChanged || desktopUi.championBuildChanged || desktopUi.liveFunBuildsChanged) {
    renderLive(desktopUi.roster, desktopUi.championBuild, desktopUi.liveFunBuilds);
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

window.mayhem.desktopBoot();
