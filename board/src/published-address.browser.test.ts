import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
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
    await tab.setViewport({ width: 1920, height: 800 });
    await tab.goto(owner + "/board/p/team?project=" + project, {
      waitUntil: "domcontentloaded",
    });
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

// 1 Jan: the request was sent, but the page was redrawn and the button offered Publish again.
test("Publish stays marked as sent, and a later failed release shows without a board restart", async () => {
  await withTeam(async ({ owner, browser, dir, project }) => {
    const code = path.join(dir, "code"),
      repository = path.join(code, readdirSync(code)[0]!);
    const git = (...args: string[]) =>
      execFileSync(
        "git",
        [
          "-C",
          repository,
          "-c",
          "user.name=T",
          "-c",
          "user.email=t@local",
          ...args,
        ],
        { encoding: "utf8" },
      ).trim();
    git("commit", "-q", "--allow-empty", "-m", "first");
    const commit = git("rev-parse", "HEAD");
    git("commit", "-q", "--allow-empty", "-m", "second");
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
        repository,
        commit,
      }),
    );
    const tab = await browser.newPage(),
      button = ".public-field [data-publish-project]",
      home = owner + "/board/p/team?project=" + project;
    await tab.setViewport({ width: 1600, height: 900 });
    await tab.goto(home, { waitUntil: "domcontentloaded" });
    await tab.waitForSelector(button, { visible: true, timeout: 20_000 });
    await tab.click(button);
    await tab.waitForFunction(
      (s) => document.querySelector(s)?.textContent === "Sent to the agent",
      { timeout: 9000 },
      button,
    );
    // Long enough for the page to read the project again on its own.
    await Bun.sleep(3000);
    expect(
      await tab.$eval(button, (e) => [
        e.textContent,
        (e as HTMLButtonElement).disabled,
      ]),
    ).toEqual(["Sent to the agent", true]);
    writeFileSync(
      path.join(logs, "last.json"),
      JSON.stringify({ result: "refused", reason: "Not released: tests fail" }),
    );
    await tab.goto(home, { waitUntil: "domcontentloaded" });
    await tab.waitForSelector(".public-field [data-release-failed]", {
      visible: true,
      timeout: 9000,
    });
    expect(await tab.$(button)).toBeNull();
  });
}, 60_000);
