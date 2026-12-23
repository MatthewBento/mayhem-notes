#!/usr/bin/env node

import fs from "node:fs";
import { buildDiscordPayload, normalizeDiscordWebhookUrl } from "./formatDiscordPrRecap.mjs";

async function readPullRequestFromEvent() {
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (!eventPath) throw new Error("GITHUB_EVENT_PATH is not set");
  const event = JSON.parse(fs.readFileSync(eventPath, "utf8"));
  const pullRequest = event.pull_request;
  if (!pullRequest) throw new Error("GitHub event is missing pull_request");
  return pullRequest;
}

async function postDiscord(webhookUrl, payload) {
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
    console.log("DISCORD_WEBHOOK_URL is empty; skipping Discord opened notification.");
    return;
  }

  const pullRequest = await readPullRequestFromEvent();
  const content = `**PR opened:** ${pullRequest.title}\n[PR #${pullRequest.number}](${pullRequest.html_url})`;
  await postDiscord(webhookUrl, buildDiscordPayload(content));
  console.log(`Sent Discord opened notification for PR #${pullRequest.number}.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});