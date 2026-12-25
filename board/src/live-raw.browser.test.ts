import { test, expect } from "bun:test";
import { fakeRelay, freshBoard } from "./custom-url-fixture.ts";
import puppeteer from "puppeteer-core";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

// Only the Responses endpoint is scripted. The second model request stays open while the owner opens Raw.
test("failed job → what → deferred draft → diagnostic tool, with a live sanitized Responses step", async () => {
  const key = crypto.randomUUID(),
    relay = fakeRelay(key, ["gpt-6.3-astra"]),
    b = await freshBoard();
  const browser = await puppeteer.launch({
    executablePath:
      process.env.HARNESS_CHROME ||
      (process.platform === "darwin"
        ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
        : "/usr/bin/chromium"),
    args: ["--no-sandbox"],
  });
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let requests = 0;
  const proxy = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      const forward = () =>
        fetch(relay.url + url.pathname, {
          method: req.method,
          headers: req.headers,
          body: req.body,
        });
      if (url.pathname != "/v1/responses") return forward();
      const body = (await req.clone().json()) as any;
      if (!body.tools) return forward();
      const n = ++requests;
      if (n === 3) {
        if (!JSON.stringify(body.input).includes("read-only tool now"))
          return new Response("missing reminder", { status: 400 });
        await gate;
      }
      const text =
        n === 1
          ? "Automation failed. No invitations sent."
          : n === 2
            ? "I need to fix the automation."
            : JSON.stringify(body.input).includes("DIAGNOSED-42")
              ? "I inspected the log. The invite form is missing."
              : "Missing diagnostic";
      const output =
        n === 3
          ? [
              {
                type: "function_call",
                name: "run",
                namespace: "apetown",
                call_id: "read-once",
                arguments: JSON.stringify({
                  description: "Read failure log",
                  command: "printf DIAGNOSED-%s 42",
                }),
              },
            ]
          : [
              {
                type: "message",
                role: "assistant",
                content: [{ type: "output_text", text }],
              },
            ];
      return new Response(
        "data: " +
          JSON.stringify({
            type: "response.completed",
            response: {
              status: "completed",
              output,
              headers: { authorization: "fixture-private" },
              usage: { input_tokens: 15, output_tokens: 4 },
            },
          }) +
          "\n\n",
        { headers: { "content-type": "text/event-stream" } },
      );
    },
  });
  try {
    const project = crypto.randomUUID(),
      id = crypto.randomUUID();
    expect(
      (
        await b.post("/api/board/subscriptions", {
          action: "custom-add",
          name: "Fixture",
          key,
          url: `http://127.0.0.1:${proxy.port}`,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await b.post("/api/projects/create", {
          name: "fresh",
          mission: "Sample",
          purpose: "",
          provider: "codex",
          auth: "oauth",
          replyLanguage: "en",
        })
      ).status,
    ).toBe(200);
    const route = "/api/rays/fresh/projects";
    expect(
      (
        await b.post(route, {
          id: project,
          title: "Sample",
          repository: { kind: "new" },
        })
      ).status,
    ).toBe(201);
    const ask = (id: string, text: string) =>
      b.post(route + "/" + project + "/chat", { id, text });
    const turn = (id: string) =>
      path.join(
        b.root,
        "fresh",
        ".board",
        "harness",
        "chats",
        project,
        "turns",
        id + ".json",
      );
    const wait = async (check: () => boolean) => {
      for (let i = 0; i < 100; i++) {
        if (check()) return;
        await Bun.sleep(100);
      }
      throw Error(
        "No worker progress at " +
          requests +
          " requests: " +
          b.logs().slice(-300),
      );
    };
    const first = crypto.randomUUID();
    expect((await ask(first, "Add the owner")).status).toBe(202);
    await wait(
      () =>
        existsSync(turn(first)) &&
        !!JSON.parse(readFileSync(turn(first), "utf8")).answer,
    );
    expect((await ask(id, "what")).status).toBe(202);
    await wait(() => requests === 3);
    const page = await browser.newPage();
    await page.setViewport({ width: 1320, height: 900 });
    const raw: number[] = [];
    page.on("request", (r) => {
      if (r.url().endsWith("/turns/" + id) && r.postData()) {
        const i = JSON.parse(r.postData()!).raw;
        if (i != null) raw.push(i);
      }
    });
    await page.goto(b.origin + "/board/p/fresh?project=" + project, {
      waitUntil: "domcontentloaded",
    });
    const button = `#turn-${id} button[data-chat-turn]`;
    await page.waitForSelector(button, { timeout: 10000 });
    await page.$eval(button, (e) => (e as HTMLElement).click());
    const jump = "[data-trace-jump=trace-step-1]";
    await page.waitForSelector(jump, { timeout: 5000 });
    expect(raw).toEqual([]);
    await page.click(jump);
    const toggle = () =>
      page.$eval("[data-trace-switch]", (e) => (e as HTMLElement).click());
    await toggle();
    const shows = (s: string) =>
      page.waitForFunction(
        (t) => document.getElementById("trace-step-1")?.innerText.includes(t),
        { timeout: 8000 },
        s,
      );
    await shows("Responses API request");
    await shows("Waiting for response");
    await shows("read-only tool now");
    expect(raw).toContain(1);
    const selected = () =>
      page.$eval("[data-chapter][aria-current]", (e) =>
        e.getAttribute("data-chapter"),
      );
    expect(await selected()).toBe("trace-step-1");
    await toggle();
    expect(await selected()).toBe("trace-step-1");
    await toggle();
    if (process.env.SHOT_DIR)
      await page.screenshot({
        path: `${process.env.SHOT_DIR}/raw-pending.png`,
      });
    release();
    await shows("DIAGNOSED-42");
    await page.waitForSelector("#delete-turn", { timeout: 10000 });
    expect(await selected()).toBe("trace-step-1");
    const shown = await page.$eval("#pbody", (e) => e.textContent);
    expect(shown).not.toContain("fixture-private");
    expect(shown).not.toContain(key);
    expect(shown).not.toContain("not captured");
    expect(JSON.parse(readFileSync(turn(id), "utf8")).answer).toContain(
      "invite form is missing",
    );
    expect(requests).toBe(4);
    if (process.env.SHOT_DIR)
      await page.screenshot({ path: `${process.env.SHOT_DIR}/raw-ready.png` });
  } finally {
    release();
    await browser.close();
    proxy.stop(true);
    relay.stop();
    await b.stop();
  }
}, 60000);
