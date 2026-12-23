#!/usr/bin/env node

import fs from "node:fs";
import { pathToFileURL } from "node:url";

const MAX_MESSAGE_CHARS = 600;
const MAX_BULLETS = 4;
const MAX_BULLET_CHARS = 160;

export function normalizeDiscordWebhookUrl(url) {
  const trimmed = String(url || "").trim();
  if (!trimmed) return "";

  let normalized = trimmed.replace(/\/+$/, "");
  if (normalized.toLowerCase().endsWith("/github")) {
    normalized = normalized.slice(0, -"/github".length).replace(/\/+$/, "");
  }
  return normalized;
}

export function formatDiscordPrRecap({ title, body, number, htmlUrl }) {
  const safeTitle = cleanInline(String(title || "Untitled pull request"));
  const bullets = extractSummaryBullets(body);
  const footer = `[PR #${number}](${htmlUrl})`;
  return fitMessage(safeTitle, bullets, footer);
}

export function buildDiscordPayload(recap) {
  return {
    content: recap,
    flags: 4,
  };
}

export function extractSummaryBullets(body) {
  const cleaned = stripNoise(body);
  const summary = extractNamedSection(cleaned, "Summary");
  const source = summary == null ? cleaned : summary;
  return collectItems(source).slice(0, MAX_BULLETS);
}

function stripNoise(body) {
  return String(body || "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<div\b[\s\S]*?<\/div>/gi, "")
    .replace(/<sub\b[\s\S]*?<\/sub>/gi, "")
    .replace(/<picture\b[\s\S]*?<\/picture>/gi, "")
    .replace(/\[!\[[^\]]*]\([^)]*\)\]\([^)]*\)/g, "")
    .replace(/!\[[^\]]*]\([^)]*\)/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/\r\n/g, "\n");
}

function extractNamedSection(text, heading) {
  const pattern = new RegExp(`^##\\s+${heading}\\s*$`, "im");
  const match = pattern.exec(text);
  if (!match) return null;

  const rest = text.slice(match.index + match[0].length);
  const nextHeading = rest.search(/^##\s+/m);
  return (nextHeading === -1 ? rest : rest.slice(0, nextHeading)).trim();
}

function collectItems(section) {
  const items = [];
  for (const rawLine of String(section || "").split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^#{1,6}\s+/.test(line)) continue;
    if (/^[-*]\s+\[[ xX]\]/.test(line)) continue;
    if (/^[-*_]{3,}$/.test(line)) continue;

    const item = cleanInline(line.replace(/^[-*]\s+/, "").replace(/^\d+\.\s+/, ""));
    if (!item) continue;
    items.push(item);
    if (items.length >= MAX_BULLETS) break;
  }
  return items;
}

function cleanInline(text) {
  return String(text || "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function fitMessage(title, bullets, footer) {
  const header = `**${truncate(title, 120)}**`;
  const reserved = header.length + footer.length + 2;
  let budget = Math.max(0, MAX_MESSAGE_CHARS - reserved);
  const fitted = [];

  for (const bullet of bullets) {
    if (fitted.length >= MAX_BULLETS || budget < 8) break;
    const prefix = "- ";
    const available = Math.min(MAX_BULLET_CHARS, budget - prefix.length - (fitted.length ? 1 : 0));
    if (available < 8) break;
    const line = `${prefix}${truncate(bullet, available)}`;
    fitted.push(line);
    budget -= line.length + (fitted.length > 1 ? 1 : 0);
  }

  const summary = fitted.join("\n");
  const message = summary ? `${header}\n${summary}\n${footer}` : `${header}\n${footer}`;
  if (message.length <= MAX_MESSAGE_CHARS) return message;
  return `${truncate(header, Math.max(8, MAX_MESSAGE_CHARS - footer.length - 1))}\n${footer}`;
}

function truncate(text, max) {
  const value = String(text || "").trim();
  if (value.length <= max) return value;
  if (max <= 1) return "…";

  const slice = value.slice(0, max - 1);
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace >= Math.floor(max * 0.6) ? slice.slice(0, lastSpace) : slice;
  return `${cut.replace(/[.,;:]+$/, "")}…`;
}

async function readPullRequestFromEvent() {
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (!eventPath) {
    throw new Error("GITHUB_EVENT_PATH is not set");
  }
  const event = JSON.parse(fs.readFileSync(eventPath, "utf8"));
  const pullRequest = event.pull_request;
  if (!pullRequest) {
    throw new Error("GitHub event is missing pull_request");
  }
  return pullRequest;
}

async function postDiscordRecap(webhookUrl, payload) {
  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Discord webhook failed: HTTP ${response.status}${detail ? ` ${detail}` : ""}`);
  }
}

async function main() {
  const webhookUrl = normalizeDiscordWebhookUrl(process.env.DISCORD_WEBHOOK_URL);
  if (!webhookUrl) {
    console.log("DISCORD_WEBHOOK_URL is empty; skipping Discord recap.");
    return;
  }

  const pullRequest = await readPullRequestFromEvent();
  if (!pullRequest.merged) {
    console.log(`PR #${pullRequest.number} was closed without merging; skipping Discord recap.`);
    return;
  }

  const content = formatDiscordPrRecap({
    title: pullRequest.title,
    body: pullRequest.body,
    number: pullRequest.number,
    htmlUrl: pullRequest.html_url,
  });

  await postDiscordRecap(webhookUrl, buildDiscordPayload(content));
  console.log(`Sent Discord recap for merged PR #${pullRequest.number}.`);
}

const isDirectRun = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
if (isDirectRun) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
