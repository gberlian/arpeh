import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { withTeam } from "./shared-chat-fixture.ts";

// Owner 23 Dec: "wtf is that checkbox it should just publish it all already when makes changes".
test("a public address says it publishes automatically, with no checkbox, and why its last release failed", async () => {
  await withTeam(async ({ owner, browser, dir, project }) => {
    const records = path.join(dir, "data", "published"),
      logs = path.join(dir, "logs", "demo-release");
    mkdirSync(records, { recursive: true });
    mkdirSync(logs, { recursive: true });
    writeFileSync(
      path.join(records, "demo.example.test.json"),
      JSON.stringify({
        host: "demo.example.test",
        workspace: "team",
        project,
        commit: "3172ecd" + "0".repeat(33),
        runs: "server",
      }),
    );
    writeFileSync(
      path.join(logs, "last.json"),
      JSON.stringify({
        result: "refused",
        reason: "Not released: tests of 1e4aac4 fail",
      }),
    );
    const tab = await browser.newPage(),
      errors: string[] = [];
    tab.on("pageerror", (e) => errors.push(String(e)));
    await tab.setViewport({ width: 1280, height: 800 });
    await tab.goto(owner + "/board/p/team?project=" + project, {
      waitUntil: "domcontentloaded",
    });
    await tab.waitForSelector("[data-project-board]", { visible: true });
    await tab.click("[data-project-board]");
    await tab.waitForSelector(".public-field [data-release-failed]", {
      visible: true,
      timeout: 20_000,
    });
    const text = await tab.$eval(".public-field", (e) => e.textContent ?? "");
    expect(text).toContain("live 3172ecd");
    expect(text).toContain("Publishes automatically");
    expect(text).toContain(
      "Last release failed · Not released: tests of 1e4aac4 fail",
    );
    expect(
      await tab.$(".public-field input, .public-field [data-publish-project]"),
    ).toBeNull();
    if (process.env.SHOT_DIR)
      await tab.screenshot({ path: process.env.SHOT_DIR + "/published.png" });
    expect(errors).toEqual([]);
  });
}, 60_000);
