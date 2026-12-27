import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { projectPage } from "./projects-page.ts";

// Owner 26 Dec: every screen has one row of tabs, Chat first; a card shows Check where a project shows Overview.
test("a project page has one row of tabs that starts with Chat and Overview", () => {
  const html = projectPage("ws");
  const row =
    /<nav class="project-detail-tabs"[^>]*>(.*?)<\/nav>/s.exec(html)?.[1] ?? "";
  assert.deepEqual(
    [...row.matchAll(/<button[^>]*>([^<]+)</g)].map((m) => m[1]),
    [
      "Chat",
      "Overview",
      "Requirement",
      "Decisions",
      "Documents",
      "Files",
      "Repo",
      "Services",
      "Skills",
    ],
  );
  assert.doesNotMatch(html, /mobile-pane/, "no second switch");
  assert.match(
    readFileSync(
      new URL("./client/workspace-legacy.tsx", import.meta.url),
      "utf8",
    ),
    /localStorage\.getItem\(MOBILE_PANE_KEY\) === "board"/,
    "the last pane chosen comes back",
  );
});

test("the dictation button sits next to Send and starts with the workspace's language", () => {
  const html = projectPage("ws", "", "", false, "ru");
  assert.match(
    html,
    /<select id="chat-dictation-language"[^>]*>.*?<option value="ru-RU" selected>/,
  );
  assert.match(
    html,
    /id="chat-dictate"[^>]*>.*?<\/button><button id="chat-send"/,
  );
});
