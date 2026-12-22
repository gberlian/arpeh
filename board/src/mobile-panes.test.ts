import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { projectPage } from "./projects-page.ts";

// Owner 7 Dec: at phone width the project page showed the project but no way to the chat. The page carries a Project /
// Chat switch at the top, both always visible, the one shown underlined like the project's own tabs.
test("a project page at phone width offers Projects and Chat side by side", () => {
  const html = projectPage("ws");
  const panes = /<div class="mobile-panes"[^>]*>(.*?)<\/div>/.exec(html)?.[1] ?? "";
  assert.deepEqual([...panes.matchAll(/data-mobile-pane="(\w+)"[^>]*>([^<]+)</g)].map(m => [m[1], m[2]]), [["board", "Projects"], ["agents", "Chat"]]);
  assert.doesNotMatch(html, /\.mobile-panes button\[aria-pressed=true\] \{ display:none/, "the pressed pane stays visible");
  assert.match(readFileSync(new URL("./client/workspace-legacy.js", import.meta.url), "utf8"), /localStorage\.getItem\(MOBILE_PANE_KEY\) === "agents"/, "the last pane chosen comes back");
});

test("the dictation button sits next to Send and starts with the workspace's language", () => {
  const html = projectPage("ws", "", "", false, "ru");
  assert.match(html, /<select id="chat-dictation-language"[^>]*>.*?<option value="ru-RU" selected>/);
  assert.match(html, /id="chat-dictate"[^>]*>.*?<\/button><button id="chat-send"/);
});
