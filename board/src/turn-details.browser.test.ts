import { processBirth } from "./process-identity.ts";
import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { withTeam } from "./shared-chat-fixture.ts";

// Owner 23 Dec: "why that turn details loading takes so long and then signal timed out shows and i dont see button to copy reference until its loaded".
test("turn details copies its reference at once, loads steps in parts and offers Retry", async () => {
  await withTeam(async ({ agent, owner, browser, board }) => {
    const turns = path.join(board, "harness", "chats", agent.id, "turns"),
      id = crypto.randomUUID(),
      began = Date.now() - 600_000;
    const at = (s: number) => new Date(began + s * 1000).toISOString();
    mkdirSync(turns, { recursive: true });
    const steps = Array.from({ length: 23 }, (_, i) => ({
      index: i,
      ms: 2000,
      modelMs: 900,
      modelStartedMs: i * 3000,
      responseText: "comment-" + i,
      capture: {
        request: "raw-request-" + i + "-" + "x".repeat(200_000),
        response: "{}",
      },
    }));
    writeFileSync(
      path.join(turns, id + ".trace.json"),
      JSON.stringify({
        provider: "claude",
        auth: "oauth",
        model: "claude-opus-5-6",
        ms: 90_000,
        steps,
      }),
    );
    writeFileSync(
      path.join(turns, id + ".jsonl"),
      steps
        .flatMap(({ index: i }) => [
          {
            kind: "start",
            id: "t" + i,
            step: i,
            at: at(i * 3),
            name: "run",
            title: "Tool title " + i,
            input: { command: "echo " + i },
          },
          {
            kind: "end",
            id: "t" + i,
            at: at(i * 3 + 1),
            output:
              Array.from({ length: 30 }, (_, n) => "line " + n).join("\n") +
              "\noutput-" +
              i +
              "-end",
            failed: false,
          },
        ])
        .map((e) => JSON.stringify(e))
        .join("\n") + "\n",
    );
    writeFileSync(
      path.join(turns, id + ".json"),
      JSON.stringify({
        id,
        at: at(0),
        text: "A long request",
        answer: "All done",
        model: "claude-opus-5-6",
        provider: "claude",
        auth: "oauth",
        endedAt: at(90),
      }),
    );

    const tab = await browser.newPage(),
      errors: string[] = [],
      asked: string[] = [],
      sizes: number[] = [];
    tab.on("pageerror", (e) => errors.push(String(e)));
    await tab.setViewport({ width: 1280, height: 800 });
    await tab.evaluateOnNewDocument(() => {
      const real = AbortSignal.timeout.bind(AbortSignal);
      AbortSignal.timeout = (ms) => real(ms === 20000 ? 1500 : ms);
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (text: string) => {
            (window as any).copied = text;
          },
        },
      });
    });
    let hold = true,
      breakPage = true;
    await tab.setRequestInterception(true);
    tab.on("request", (r) => {
      if (r.method() !== "POST" || !r.url().includes("/turns/"))
        return void r.continue();
      const body = r.postData() ?? "";
      asked.push(body);
      if (hold) return; // The board never answers.
      if (breakPage && body.includes('"from":10')) {
        breakPage = false;
        return void r.abort("connectionreset");
      }
      void r.continue();
    });
    tab.on("response", async (r) => {
      if (r.request().method() === "POST" && r.url().includes("/turns/"))
        sizes.push((await r.text().catch(() => "")).length);
    });
    const text = () => tab.$eval("#pbody", (e) => e.textContent ?? "");
    const shows = (want: string) =>
      tab.waitForFunction(
        (t) =>
          (document.getElementById("pbody")?.textContent ?? "").includes(t),
        { timeout: 10_000, polling: 100 },
        want,
      );
    await tab.goto(owner + "/board/p/team", { waitUntil: "domcontentloaded" });
    await tab
      .waitForSelector("#turn-" + id + " button[data-chat-turn]", {
        timeout: 20_000,
      })
      .catch(async (error) => {
        console.log(
          "page:",
          await tab.evaluate(
            () =>
              location.href +
              " " +
              (
                document.getElementById("parallel-log")?.innerText ?? "no chat"
              ).slice(0, 600),
          ),
          errors,
        );
        throw error;
      });
    await tab.click("#turn-" + id + " button[data-chat-turn]");
    await tab.waitForSelector("#copy-ref", { timeout: 1000 });
    expect(await text()).toContain("Loading");
    await tab.click("#copy-ref");
    expect(await tab.evaluate(() => (window as any).copied)).toEndWith(
      "#turn-" + id,
    );
    await shows("The board is taking too long to answer.");
    expect(await text()).not.toContain("timed out");
    const shots = process.env.SHOT_DIR;
    if (shots) {
      mkdirSync(shots, { recursive: true });
      await tab.screenshot({ path: shots + "/retry.png" });
    }

    hold = false;
    await tab.click("[data-retry]");
    await tab.waitForFunction(
      () => document.querySelectorAll("#pbody .trace-step").length === 23,
      { timeout: 10_000 },
    );
    await shows("output-0-end");
    expect(await text()).toContain("Tool title 22");
    // Every row of the step list is as tall as its text, so no comment is covered by the row below.
    expect(
      await tab.$$eval(
        "#pbody .trace-chapters button",
        (rows) =>
          rows.filter((row) => row.scrollHeight > row.clientHeight + 1).length,
      ),
    ).toBe(0);
    expect(await text()).not.toContain("output-22-end");
    if (shots) await tab.screenshot({ path: shots + "/desktop.png" });
    // Steps that load scroll the window a little; the step list stays where the reader scrolled it.
    const list = await tab.evaluate(async () => {
      const nav = document.querySelector("#pbody .trace-chapters")!,
        panel = document.getElementById("panel")!;
      nav.scrollTop = nav.scrollHeight;
      const before = nav.scrollTop;
      panel.dispatchEvent(new Event("scroll"));
      await new Promise((done) => setTimeout(done, 100));
      return { before, after: nav.scrollTop };
    });
    expect(list.before).toBeGreaterThan(0);
    expect(list.after).toBe(list.before);
    await tab.click("[data-trace-jump=trace-step-22]");
    await shows("output-22-end");
    await Bun.sleep(500);
    expect(
      await tab.evaluate(() => {
        const p = document.getElementById("panel")!.getBoundingClientRect(),
          r = document.getElementById("trace-step-22")!.getBoundingClientRect();
        return r.bottom > p.top && r.top < p.bottom;
      }),
    ).toBe(true);

    // One part that fails keeps the rest and loads after Retry.
    await tab.click("[data-trace-jump=trace-step-12]");
    await shows("The board could not be reached.");
    await tab.click("#trace-step-12 [data-retry]");
    await shows("output-12-end");

    // Raw data is asked for one step at a time, only when shown.
    expect(asked.some((body) => body.includes("raw"))).toBe(false);
    await tab.evaluate(() =>
      (document.querySelector("[data-trace-switch]") as HTMLElement).click(),
    );
    await shows("raw-request-");
    expect(asked.filter((body) => body.includes("raw")).length).toBeLessThan(
      23,
    );
    console.log(
      "answers KB",
      sizes.map((n) => Math.round(n / 1024)).join(" "),
      "whole record KB",
      Math.round(JSON.stringify(steps).length / 1024),
    );
    expect(sizes[0]).toBeLessThan(40_000);

    await tab.setViewport({ width: 390, height: 844 });
    await tab.evaluate(() => {
      (document.querySelector("[data-trace-switch]") as HTMLElement).click();
      document.getElementById("panel")!.scrollTop = 0;
    });
    await Bun.sleep(300);
    if (shots) await tab.screenshot({ path: shots + "/phone.png" });
    expect(errors).toEqual([]);
  });
}, 120_000);

// Owner 23 Dec: 82 "Context was getting full" lines, "Subscription changed" and "The agent is working" on an old message confused the chat.
test("the chat leaves out shortening and subscription lines, and a stopped message says plainly what is going on", async () => {
  await withTeam(async ({ agent, owner, browser, board }) => {
    const turns = path.join(board, "harness", "chats", agent.id, "turns"),
      began = Date.now() - 600_000;
    const [old, stopped, next, running] = Array.from({ length: 4 }, () =>
      crypto.randomUUID(),
    ) as [string, string, string, string];
    const at = (s: number) => new Date(began + s * 1000).toISOString();
    mkdirSync(turns, { recursive: true });
    const save = (id: string, s: number, more: object) =>
      writeFileSync(
        path.join(turns, id + ".json"),
        JSON.stringify({
          id,
          at: at(s),
          text: "Question " + s,
          model: "gpt-6.3-astra",
          provider: "codex",
          auth: "chatgpt-plan",
          ...more,
        }),
      );
    save(old, 0, { error: "It broke off.", endedAt: at(5) });
    save(stopped, 10, { error: "It broke off.", endedAt: at(15) });
    save(next, 20, {
      continuedFrom: stopped,
      originTurn: stopped,
      answer: "Finished",
      endedAt: at(90),
      switchReason: "Subscription changed · previous unavailable",
    });
    save(running, 100, { pid: process.pid, birth: processBirth() });
    writeFileSync(
      path.join(turns, next + ".jsonl"),
      Array.from({ length: 41 }, (_, i) => [
        {
          kind: "start",
          id: "r" + i,
          step: i,
          at: at(20 + i),
          name: "run",
          title: "Tool " + i,
          input: { command: "echo" },
        },
        {
          kind: "end",
          id: "r" + i,
          at: at(20 + i),
          output: "ok",
          failed: false,
        },
        {
          kind: "start",
          id: "fold-" + i,
          step: i,
          at: at(20 + i),
          name: "context_fold",
          title: "Context was getting full (636,986 tokens)",
          input: {},
        },
        {
          kind: "end",
          id: "fold-" + i,
          at: at(20 + i),
          output: "x",
          failed: false,
        },
      ])
        .flat()
        .map((e) => JSON.stringify(e))
        .join("\n") + "\n",
    );
    const tab = await browser.newPage(),
      errors: string[] = [];
    tab.on("pageerror", (e) => errors.push(String(e)));
    await tab.setViewport({ width: 1280, height: 800 });
    await tab.goto(owner + "/board/p/team", { waitUntil: "domcontentloaded" });
    await tab.waitForSelector("#turn-" + next, { timeout: 20_000 });
    const chat = await tab.$eval("#parallel-log", (e) => e.textContent ?? "");
    expect(chat).not.toMatch(
      /getting full|Subscription changed|Wait for its reply/,
    );
    expect(
      await tab.$eval(
        "#turn-" + old + " [data-resume-note]",
        (e) => e.textContent,
      ),
    ).toContain("now working on a newer message");
    expect(await tab.$("#turn-" + stopped + " [data-resume-note]")).toBeNull();
    expect(
      await tab.$("#turn-" + stopped + " [data-continue-turn]"),
    ).toBeNull();
    if (process.env.SHOT_DIR)
      await tab.screenshot({ path: process.env.SHOT_DIR + "/chat-lines.png" });
    await tab.click("#turn-" + next + " button[data-chat-turn]");
    await tab.waitForSelector('#pbody [data-context-folds="41"]', {
      timeout: 10_000,
    });
    const details = await tab.$eval("#pbody", (e) => e.textContent ?? "");
    expect(details.split("Earlier tool output was shortened").length).toBe(2);
    expect(details).not.toContain("getting full");
    expect(details).toContain("no longer available, so another one answered");
    if (process.env.SHOT_DIR)
      await tab.screenshot({
        path: process.env.SHOT_DIR + "/plain-details.png",
      });
    expect(errors).toEqual([]);
  });
}, 60_000);
