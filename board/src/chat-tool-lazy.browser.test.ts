import { expect, test } from "bun:test";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { withTeam } from "./shared-chat-fixture.ts";

test("a running command's arguments and output are fetched only when its row opens", async () => {
  await withTeam(async ({ owner, agent, board, browser }) => {
    const id = crypto.randomUUID(),
      turns = path.join(board, "harness", "chats", agent.id, "turns"),
      files = path.join(turns, id),
      at = new Date().toISOString(),
      args = { command: "fixture-command-body", timeout_seconds: 120 };
    mkdirSync(turns, { recursive: true });
    writeFileSync(
      files + ".json",
      JSON.stringify({ id, at, text: "Fixture", pid: process.pid }),
    );
    writeFileSync(
      files + ".jsonl",
      [
        { kind: "say", id: "s", text: "Checking the files", step: 0, at },
        {
          kind: "start",
          id: "run",
          name: "run",
          title: "Read a file",
          step: 0,
          at,
          input: args,
        },
      ]
        .map((e) => JSON.stringify(e))
        .join("\n") + "\n",
    );
    writeFileSync(
      files + ".live.json",
      JSON.stringify({ run: { tail: "fixture-first-output", at } }),
    );
    writeFileSync(
      files + ".output.json",
      JSON.stringify({ run: "fixture-first-output" }),
    );
    const chat = owner + "/api/rays/team/chats/" + agent.id;
    const initial = await (await fetch(chat)).text();
    expect(JSON.parse(initial).turns.at(-1).events.at(-1)).toMatchObject({
      id: "run",
      title: "Read a file",
    });
    expect(initial).not.toContain(args.command);
    expect(initial).not.toContain("fixture-first-output");

    let reads = 0;
    const page = await browser.newPage();
    await page.setViewport({ width: 1360, height: 900 });
    await page.setRequestInterception(true);
    page.on("request", (request) => {
      if (request.url() === `${chat}/turns/${id}?tool=run` && ++reads === 1) {
        void request.respond({
          status: 503,
          contentType: "application/json",
          body: '{"error":"Temporarily unavailable"}',
        });
      } else void request.continue();
    });
    await page.goto(owner + "/board/p/team", { waitUntil: "domcontentloaded" });
    await page.locator(".page-tools:not([open]) > summary").click();
    await page.locator("[data-open-list=messages]").click();
    const row = `#turn-${id} [data-read-tool="tool:run"]`;
    await page.waitForSelector(row, { timeout: 15000 });
    expect(await page.$eval(row, (e) => e.textContent)).toContain(
      "Read a file",
    );
    expect(reads).toBe(0);
    await page.$eval(row, (e) => (e as HTMLElement).click());
    await page.waitForFunction(
      () =>
        document
          .querySelector("#pbody [role=status]")
          ?.textContent?.includes("Temporarily unavailable"),
      { timeout: 8000 },
    );
    await page.$eval("#pbody button", (e) => (e as HTMLElement).click());
    const output = (text: string) =>
      page.waitForFunction(
        (text) =>
          document
            .querySelector("#pbody [data-output]")
            ?.textContent?.includes(text),
        { timeout: 8000 },
        text,
      );
    await output("fixture-first-output");
    expect(await page.$eval("#pbody", (e) => e.textContent)).toContain(
      args.command,
    );
    writeFileSync(
      files + ".output.json",
      JSON.stringify({ run: "fixture-new-output" }),
    );
    await output("fixture-new-output");
    appendFileSync(
      files + ".jsonl",
      JSON.stringify({
        kind: "end",
        id: "run",
        output: "fixture-final-output",
        failed: false,
        at,
        durationMs: 10,
      }) + "\n",
    );
    await output("fixture-final-output");
    expect(reads).toBeGreaterThanOrEqual(4);
    expect(await page.$eval("#pbody [data-clock]", (e) => e.textContent)).toBe(
      "Completed",
    );
  });
}, 60_000);
