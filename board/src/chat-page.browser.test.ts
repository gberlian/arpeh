import { injectSidebar } from "./personal-sidebar.ts";
/** Owner 10 Dec: the chat behaviours the owner sees, checked in a real browser. The page is this checkout's, its data
 * comes from the running board (skipped when no board or no Chrome is on this machine). Nothing is sent or saved. */
import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { projectPage, projectsPage } from "./projects-page.ts";

import { buildBoardClients } from "./client-entry.ts";
import { messageBox } from "./personal-agent-fixture.ts";
import { openLog } from "./shared-chat-fixture.ts";
import { readingHtml } from "./doc-book.ts";
const clientBundles = buildBoardClients();

const PORT = process.env.APETOWN_BOARD_PORT || "5197",
  RAY = process.env.APETOWN_BOARD_WORKSPACE || "arpeh";
/** Owner 18 Dec: /board/p/<workspace> opens the workspace view; these tests work on one project's page. */
const base = "http://127.0.0.1:" + PORT + "/board/p/" + RAY;
const listed: any[] = await fetch(
  "http://127.0.0.1:" + PORT + "/api/rays/" + RAY + "/projects",
  { signal: AbortSignal.timeout(8000) },
)
  .then(
    (r) => (r.ok ? r.json() : {}),
    () => ({}),
  )
  .then((d: any) => d.projects || []);
// A project whose agent is not answering right now (a finished last message), with the most requirement cards.
const PROJECT =
  process.env.APETOWN_BOARD_PROJECT ||
  [...listed].sort(
    (a, b) =>
      Number(!!a.agentWorking) - Number(!!b.agentWorking) ||
      (b.tasks?.length || 0) - (a.tasks?.length || 0),
  )[0]?.id ||
  "";
const url = base + (PROJECT ? "?project=" + encodeURIComponent(PROJECT) : "");
// A document of the opened project's repository, for the document-link test.
const docOf = (item: any) =>
  ["docs/onboarding.md", "README.md", "docs/how-it-works.md"].find(
    (file) => item?.repository && existsSync(item.repository + "/" + file),
  );
const DOC_PROJECT =
  (
    listed.find((item) => item.id === PROJECT && docOf(item)) ||
    listed.find((item) => !item.agentWorking && docOf(item)) ||
    listed.find(docOf)
  )?.id || PROJECT;
const DOC =
  docOf(listed.find((item) => item.id === DOC_PROJECT)) || "docs/onboarding.md";
const CHROME =
  process.env.HARNESS_CHROME ||
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const at = (s: number) => new Date(Date.now() - s * 1000).toISOString();
/** A test's own answers for some requests (return true when it answered). */
let intercept: null | ((r: any, u: string) => Promise<boolean> | boolean) =
  null;
const FAKE_EVENTS = [
  {
    kind: "say",
    id: "say:0",
    step: 0,
    at: at(50),
    text: "PROBE comment before step one",
  },
  {
    kind: "start",
    id: "p1",
    step: 0,
    at: at(49),
    name: "run",
    title: "Probe tool one",
    input: { command: "echo probe-secret-output" },
  },
  {
    kind: "end",
    id: "p1",
    at: at(48),
    durationMs: 900,
    output: "probe-secret-output",
    size: 19,
  },
  {
    kind: "start",
    id: "p2",
    step: 0,
    at: at(49),
    name: "run",
    title: "Probe tool two",
    input: { command: "echo probe-secret-output" },
  },
  {
    kind: "end",
    id: "p2",
    at: at(47),
    durationMs: 1900,
    output: "probe-secret-output",
    size: 19,
  },
  {
    kind: "say",
    id: "say:1",
    step: 1,
    at: at(40),
    text: "PROBE comment before step two",
  },
  {
    kind: "start",
    id: "p3",
    step: 1,
    at: at(39),
    name: "run",
    title: "Probe tool three",
    input: { command: "echo probe-secret-output" },
  },
  {
    kind: "end",
    id: "p3",
    at: at(38),
    durationMs: 700,
    output: "probe-secret-output",
    size: 19,
  },
];

/** Opens the board page in headless Chrome; with `running`, the open chat looks like a turn in progress. */
/** Documents stand on the workspace page, not on a project's. */
async function openWorkspace(page: any) {
  await page.waitForSelector(".workspace-home-link", { timeout: 20000 });
  await page.evaluate('document.querySelector(".workspace-home-link").click()');
  await page.waitForFunction(
    'document.body.classList.contains("workspace-view")',
    { timeout: 10000 },
  );
}
async function withPage(
  running: boolean,
  work: (page: any, browser: any, reopen: () => Promise<void>) => Promise<void>,
) {
  const live = await fetch(url, { signal: AbortSignal.timeout(4000) }).then(
    (r) => (r.ok ? r.text() : ""),
    () => "",
  );
  if (!live || !existsSync(CHROME)) {
    console.log("skipped: no running board or no Chrome on this machine");
    return;
  }
  const json = /id="board-page-data">([^<]*)</.exec(live)?.[1];
  const token = json
    ? JSON.parse(json).token
    : JSON.parse(/let DECISION_TOKEN = ("[^"]*")/.exec(live)?.[1] || '""');
  const bundles = await clientBundles;
  const puppeteer = (await import("puppeteer-core")).default;
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--no-sandbox"],
  });
  try {
    const page = await browser.newPage();
    page.on("pageerror", (error: unknown) =>
      console.error(
        "Browser error:",
        error instanceof Error ? error.message : error,
      ),
    );
    await page.setViewport({ width: 1920, height: 1000 });
    // The page opens the first project listed; the tests need the one with cards and turns (10 Dec: a new empty project came first).
    const listed = await fetch(new URL("/api/rays/" + RAY + "/projects", url), {
      signal: AbortSignal.timeout(8000),
    })
      .then((r) => r.json())
      .then(
        (d) => d.projects || [],
        () => [],
      );
    const busiest = [...listed].sort(
      (x: any, y: any) => (y.tasks?.length || 0) - (x.tasks?.length || 0),
    )[0];
    if (busiest)
      await page.evaluateOnNewDocument(
        (k: string, v: string) => {
          try {
            sessionStorage.setItem(k, v);
          } catch {}
        },
        "board-project-" + RAY,
        busiest.id,
      );
    await page.setRequestInterception(true);
    page.on("request", async (r: any) => {
      try {
        const u = r.url().split("#")[0];
        if (r.isNavigationRequest() && u.split("?")[0] === base)
          return r.respond({
            status: 200,
            contentType: "text/html; charset=utf-8",
            body: injectSidebar(projectPage(RAY, token), {
              guest: false,
              name: "Tester",
              workspace: null,
            }),
          });
        if (
          r.isNavigationRequest() &&
          u === new URL("/board/projects", url).href
        )
          return r.respond({
            status: 200,
            contentType: "text/html; charset=utf-8",
            body: projectsPage(token),
          });
        const bundle = bundles.get(new URL(u).pathname);
        if (bundle)
          return r.respond({
            status: 200,
            contentType: "text/javascript",
            body: await bundle.text(),
          });
        if (intercept && (await intercept(r, u))) return;
        // The Read tab's page comes from this checkout's code, over the running board's documents.
        if (new URL(u).pathname.endsWith("/book")) {
          const docs = await Promise.all(
            new URL(u).searchParams
              .getAll("ref")
              .map((ref) =>
                fetch(
                  new URL(
                    "/api/rays/" +
                      RAY +
                      "/source?" +
                      new URLSearchParams({ ref }),
                    url,
                  ),
                ).then((res) => res.json()),
              ),
          );
          return r.respond({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
              title: docs[0].title,
              html: readingHtml(
                docs,
                RAY,
                () => null,
                () => ({ error: "not read in this test" }),
              ),
            }),
          });
        }
        if (
          r.method() !== "GET" &&
          r.method() !== "HEAD" &&
          !/\/(source|doc|turns)\b/.test(u) &&
          !(/\/context$/.test(u) && (r.postData() || "{}") === "{}") &&
          !u.includes("token") &&
          // Opens the personal conversation; no message goes with it.
          new URL(u).pathname !== "/api/personal"
        )
          return r.respond({
            status: 400,
            contentType: "application/json",
            body: '{"error":"test: nothing is sent"}',
          });
        const asked =
          running && /\/turns\/[^/?]+\?/.test(u)
            ? new URL(u).searchParams.get("tool")
            : null;
        if (asked) {
          const start = (FAKE_EVENTS as any[]).find(
              (e) => e.kind === "start" && e.id === asked,
            ),
            end = (FAKE_EVENTS as any[]).find(
              (e) => e.kind === "end" && e.id === asked,
            );
          return r.respond({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
              input: start?.input,
              result: end?.output,
              ok: end ? !end.failed : null,
            }),
          });
        }
        if (
          running &&
          r.method() === "GET" &&
          /\/chats\/[^/?]+(\?|$)/.test(u)
        ) {
          const res = await fetch(u, { headers: r.headers() });
          let body = await res.text();
          try {
            const d = JSON.parse(body);
            if (d && Array.isArray(d.turns) && d.turns.length) {
              const t = d.turns.at(-1);
              d.busy = true;
              delete d.preparing;
              t.auth = "chatgpt-plan";
              t.events = FAKE_EVENTS.map(({ input, output, ...row }) => row);
              t.answer = undefined;
              t.error = undefined;
              t.live = {
                model: {
                  thinking: 2300,
                  chars: 20,
                },
              };
              body = JSON.stringify(d);
            }
          } catch {
            /* not the chat's JSON */
          }
          return r.respond({
            status: res.status,
            contentType: res.headers.get("content-type") || "application/json",
            body,
          });
        }
        r.continue();
      } catch {
        try {
          r.continue();
        } catch {}
      }
    });
    const reopen = async () => {
      await page.goto(url, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("#chat-text", { timeout: 20000 });
      await page.waitForSelector("#parallel-log .ex, #parallel-log p", {
        timeout: 20000,
      });
      await sleep(1500);
    };
    await reopen();
    await work(page, browser, reopen);
  } finally {
    await browser.close();
  }
}

/** The log of the project's own chat; its page has no link to it. */
async function openMessages(page: any) {
  await openLog(page);
  await page.waitForSelector("#parallel-log .ex", {
    visible: true,
    timeout: 15000,
  });
}

test("an unsent message is still in the message box after leaving the page and coming back, and gone once emptied", async () => {
  await withPage(false, async (page, _browser, reopen) => {
    let agent = await messageBox(page);
    await agent.type("#chat-text", "unsent probe message");
    await sleep(300);
    await reopen();
    agent = await messageBox(page);
    expect(
      await agent.evaluate('document.getElementById("chat-text").value'),
    ).toBe("unsent probe message");
    // Owner 10 Dec: a message of several lines is shown whole after switching to another project and back.
    const long = [
      "line one",
      "line two",
      "line three",
      "line four",
      "line five",
      "line six",
      "line seven",
    ].join(String.fromCharCode(10));
    const type = (text: string) =>
      agent.evaluate(
        '(text => { const t = document.getElementById("chat-text"); t.value = text; t.dispatchEvent(new Event("input", { bubbles:true })); })(' +
          JSON.stringify(text) +
          ")",
      );
    const box = () =>
      agent.evaluate(
        '(() => { const t = document.getElementById("chat-text"); return { value:t.value, shown:t.clientHeight, needed:t.scrollHeight }; })()',
      ) as Promise<any>;
    const go = (id: string) =>
      page.evaluate(
        "document.querySelector(" +
          JSON.stringify('[data-board-project="' + id + '"]') +
          ").click()",
      );
    const home = (await page.evaluate(
      'document.querySelector("[data-board-project][aria-pressed=true]")?.dataset.boardProject || ""',
    )) as string;
    const away = (await page.evaluate(
      '[...document.querySelectorAll("[data-board-project]")].find(b => b.getAttribute("aria-pressed") !== "true")?.dataset.boardProject || ""',
    )) as string;
    if (home && away) {
      await type(long);
      await sleep(300);
      const before = await box();
      await go(away);
      await sleep(1500);
      const there = await box();
      await go(home);
      await sleep(1500);
      const back = await box();
      console.log(
        "message box:",
        JSON.stringify({
          before: { shown: before.shown, needed: before.needed },
          there: { chars: there.value.length, shown: there.shown },
          back: {
            chars: back.value.length,
            shown: back.shown,
            needed: back.needed,
          },
        }),
      );
      expect(back.value).toBe(long);
      expect(back.shown).toBeGreaterThanOrEqual(back.needed - 2);
    } else
      console.log(
        "skipped the project switch: this workspace shows one project",
      );
    await type("");
    await reopen();
    agent = await messageBox(page);
    expect(
      await agent.evaluate('document.getElementById("chat-text").value'),
    ).toBe("");
  });
}, 90000);

test("a document link in a chat reply opens the document window, not a new tab", async () => {
  await withPage(false, async (page, browser) => {
    if (DOC_PROJECT !== PROJECT) {
      await page.goto(base + "?project=" + encodeURIComponent(DOC_PROJECT), {
        waitUntil: "domcontentloaded",
      });
      await page.waitForSelector("#parallel-log .ex, #parallel-log p", {
        timeout: 20000,
      });
      await sleep(1500);
    }
    const tabs = (await browser.pages()).length;
    await page.evaluate(
      '(() => { const a = document.createElement("a"); a.id = "probe-doc-link"; a.setAttribute("href", ' +
        JSON.stringify(DOC) +
        '); a.target = "_blank"; a.textContent = ' +
        JSON.stringify(DOC) +
        '; document.getElementById("parallel-log").prepend(a); a.click(); })()',
    );
    await page.waitForFunction(
      '!document.getElementById("panel").hidden && (document.querySelector("#pbody .reader-text")?.textContent || "").length > 40',
      { timeout: 15000 },
    );
    expect((await browser.pages()).length).toBe(tabs);
    expect(
      String(
        await page.evaluate(
          'document.querySelector("#pbody .reader-text").textContent',
        ),
      ).length,
    ).toBeGreaterThan(40);
  });
}, 60000);

test("a running turn shows a tree of steps: the agent's comment, then one row per tool, no output inline, a row opens its details", async () => {
  await withPage(true, async (page) => {
    await page.waitForSelector("#parallel-log .ex:last-child .tstep", {
      timeout: 15000,
    });
    const seen = (await page.evaluate(
      '(() => { const turn = document.querySelector("#parallel-log .ex:last-child"); const steps = [...turn.querySelectorAll(".tstep")]; return { steps:steps.map(s => ({ say:s.querySelector(".tsay")?.textContent, rows:s.querySelectorAll(".trow").length })), text:turn.querySelector(".tool-activity").textContent }; })()',
    )) as any;
    expect(seen.steps).toEqual([
      { say: "PROBE comment before step one", rows: 2 },
      { say: "PROBE comment before step two", rows: 1 },
    ]);
    expect(seen.text).toContain("Probe tool two");
    expect(seen.text).not.toContain("GPT response");
    expect(seen.text).not.toContain("probe-secret-output");
    await page.evaluate(
      'document.querySelector("#parallel-log .ex:last-child .trow").click()',
    );
    await page.waitForFunction(
      '!document.getElementById("panel").hidden && !document.getElementById("pbody").textContent.includes("Loading")',
      { timeout: 8000 },
    );
    expect(
      await page.evaluate('document.getElementById("pbody").textContent'),
    ).toContain("probe-secret-output");
  });
}, 60000);

test("while the model thinks, the status line shows the time and the tokens produced so far as plain text", async () => {
  await withPage(true, async (page) => {
    await page.waitForSelector("#sidebar-agent-state .live-model", {
      timeout: 15000,
    });
    const line = (await page.evaluate(
      '(() => { const s = document.querySelector("#sidebar-agent-state .working"); return { text:s.textContent, buttons:s.querySelectorAll("button").length }; })()',
    )) as any;
    expect(line.text).toMatch(/Thinking \u00B7 .* \u00B7 2[.]3k tokens/);
    expect(line.text).not.toMatch(/thought|wrote/);
    expect(line.buttons).toBe(0);
  });
}, 60000);

test("the turn details, context and subscription usage windows open with their content and their switches work", async () => {
  await withPage(false, async (page) => {
    await page.evaluate(
      'document.querySelector("#parallel-log button[data-chat-turn]").click()',
    );
    await page.waitForFunction(
      '!!document.querySelector("#pbody .pcard.trace .trace-main #copy-ref")',
      { timeout: 15000 },
    );
    const trace = (await page.evaluate(
      '(() => { const b = document.getElementById("pbody"); const sw = b.querySelector("[data-trace-switch]"); const raw = b.querySelector("[data-trace-raw]"); const before = raw ? raw.hidden : null; if (sw) sw.click(); return { title:b.querySelector("h2").textContent, input:!!b.querySelector(".trace-payload"), before, after:raw ? raw.hidden : null }; })()',
    )) as any;
    expect(trace.title).toBe("Turn details");
    expect(trace.input).toBe(true);
    if (trace.before !== null) {
      expect(trace.before).toBe(true);
      expect(trace.after).toBe(false);
    }
    await page.evaluate('document.getElementById("parallel-context").click()');
    await page.waitForFunction(
      '(document.querySelector("#pbody [data-context-rendered]")?.textContent || "").length > 100',
      { timeout: 20000 },
    );
    const context = (await page.evaluate(
      '(() => { const b = document.getElementById("pbody"); const tab = b.querySelector("[data-request-tab=tools]"); if (!tab) return null; tab.click(); return { tools:b.querySelector("[data-request-part=tools]").hidden, context:b.querySelector("[data-request-part=context]").hidden, defs:b.querySelectorAll(".tool-defs details").length, area:b.querySelector("textarea[name=context]").value.length }; })()',
    )) as any;
    if (context) {
      expect(context.tools).toBe(false);
      expect(context.context).toBe(true);
      expect(context.defs).toBeGreaterThan(5);
      expect(context.area).toBeGreaterThan(100);
    }
    const quota = await page.evaluate(
      '(() => { const q = document.getElementById("subscription-quota"); if (!q || q.hidden) return false; q.click(); return true; })()',
    );
    if (quota) {
      await page.waitForFunction(
        'document.getElementById("subscription-window").open && !!document.querySelector("#subscription-limits .big") && !!document.querySelector("#workspace-subscriptions .subscription-row")',
        { timeout: 20000 },
      );
      expect(
        await page.evaluate(
          'document.getElementById("subscription-limits").textContent',
        ),
      ).toContain("% used");
    }
    console.log("windows:", JSON.stringify({ trace, context, quota }));
  });
}, 90000);

/** Owner 27 Dec: the page stands beside the chat; a narrow screen has a switch between the two. */
async function openOverview(page: any) {
  await page.waitForFunction(
    '[...document.querySelectorAll("[data-project-board],.delivery-project,.ws-board")].some(e => e.getClientRects().length > 0)',
    { timeout: 15000 },
  );
  await page.evaluate(
    'document.querySelector(".page-tools:not([open]) > summary")?.click()',
  );
}

test("the requirement board draws its lanes and cards, and a card opens its window with the check and its output", async () => {
  await withPage(false, async (page, _browser, reopen) => {
    const errors: string[] = [];
    page.on("pageerror", (e: any) => errors.push(String(e?.message || e)));
    await reopen();
    await openOverview(page);
    await page.waitForSelector(".board-task-card", { timeout: 15000 });
    const board = await page.evaluate(() => ({
      cards: document.querySelectorAll(".board-task-card").length,
      // Passing cards whose line is what their check printed, not a test count.
      ownResults: [
        ...document.querySelectorAll(
          ".task-lane.passing .board-task-card small",
        ),
      ]
        .map((x) => x.textContent || "")
        .filter((line) => line && !/tests? pass(es)?$/.test(line)).length,
      lanes: [
        ...document.querySelectorAll(
          ".task-lane h3, .task-inbox > .task-heading h3",
        ),
      ].map((x) => x.textContent),
      tabs: document.querySelectorAll("[data-board-project]").length,
      title: document.querySelector(".delivery-heading h1")?.textContent || "",
      preview: !!document.querySelector(".delivery-preview"),
      menu: document.querySelectorAll("#board-tree a[data-tree]").length,
    }));
    await page.click(".task-lane.passing .board-task-card .task-card-title");
    // Owner 31 Dec: the script and the run history open in a window from the branch's page.
    await page.locator(".branch-head [data-open-check]").click();
    await page.waitForSelector(".task-detail [data-run-output] .check-log", {
      timeout: 8000,
    });
    const detail = await page.evaluate(() => ({
      title: document.querySelector(".task-detail h2")?.textContent || "",
      state:
        document.querySelector(".task-detail .task-result strong")
          ?.textContent || "",
      coloured: document.querySelectorAll(
        '.task-detail [data-scroll-key="task-script"].hl span[class^="hljs-"]',
      ).length,
      output: (
        document.querySelector(".task-detail [data-run-output] .check-log")
          ?.textContent || ""
      ).length,
      runs: document.querySelectorAll(".task-detail [data-run-index]").length,
      menuRef:
        document
          .querySelector(
            '.board-task-card .card-menu [data-card-action="copy"]',
          )
          ?.getAttribute("data-card-ref") || "",
    }));
    // Copy reference in the page's menu: the button answers the click (the clipboard itself may be closed to a headless page).
    await page.click("#pclose");
    await page.waitForSelector("#panel", { hidden: true });
    await page.locator(".branch-actions .row-menu > summary").click();
    await page.locator(".branch-head [data-copy-task-ref]").click();
    await page.waitForFunction(
      '/^Cop/.test(document.querySelector(".task-detail [data-copy-task-ref]")?.textContent || "") && document.querySelector(".task-detail [data-copy-task-ref]").textContent !== "Copy reference"',
      { timeout: 5000 },
    );
    const copied = await page.evaluate(
      () =>
        document.querySelector(".task-detail [data-copy-task-ref]")
          ?.textContent || "",
    );
    console.log(
      "card reference:",
      detail.menuRef,
      "| window button after click:",
      copied,
    );
    expect(detail.menuRef).toMatch(/^requirement [0-9a-f-]{36} in \S+ ".+"$/);
    console.log(
      "board:",
      JSON.stringify(board),
      "card window:",
      JSON.stringify(detail),
      "errors:",
      JSON.stringify(errors.slice(0, 4)),
    );
    expect(errors).toEqual([]);
    expect(board.cards).toBeGreaterThan(5);
    expect(board.ownResults).toBeGreaterThan(0);
    expect(board.lanes[0]).toBe("Branches");
    // The lists keep one order; the two in the middle show only when they hold a card.
    const order = ["Does not work", "Not built yet", "Not known", "Works"];
    expect(board.lanes.slice(1)).toEqual(
      order.filter((word) => board.lanes.includes(word)),
    );
    expect(board.lanes).toContain("Works");
    expect(board.tabs).toBeGreaterThan(0);
    expect(board.title.length).toBeGreaterThan(0);
    expect(board.preview).toBe(false);
    expect(detail.title.length).toBeGreaterThan(10);
    expect(detail.state).toBe("Works");
    expect(detail.coloured).toBeGreaterThan(0);
    expect(detail.output).toBeGreaterThan(0);
  });
}, 60000);

test("hovering a requirement card shows its check script and latest output", async () => {
  await withPage(false, async (page, _browser, reopen) => {
    await reopen();
    await openOverview(page);
    await page.waitForSelector(".task-lane.passing .board-task-card", {
      timeout: 15000,
    });
    await page.hover(".task-lane.passing .board-task-card .task-card-title");
    await page.waitForSelector(".card-hover pre.check-log", { timeout: 5000 });
    const seen = await page.evaluate(() => ({
      script:
        document.querySelector(".card-hover [data-hover-script]")
          ?.textContent || "",
      meta:
        document.querySelector(".card-hover .card-hover-meta")?.textContent ||
        "",
      output: (
        document.querySelector(".card-hover [data-hover-output]")
          ?.textContent || ""
      ).length,
      window: !!document.querySelector(".task-detail"),
      lanes: [
        ...document.querySelectorAll(".task-inbox, .task-lane.passing"),
      ].map((x) => Math.round(x.getBoundingClientRect().left)),
    }));
    await page.mouse.move(2, 2);
    await page.waitForFunction('!document.querySelector(".card-hover")', {
      timeout: 5000,
    });
    console.log(
      "hover preview:",
      JSON.stringify({ ...seen, script: seen.script.slice(0, 90) }),
    );
    expect(seen.script.length).toBeGreaterThan(5);
    expect(seen.meta).toMatch(/^Passed/);
    expect(seen.output).toBeGreaterThan(0);
    expect(seen.window).toBe(false);
    // The box for a new requirement takes the row; Works starts at the same edge, or in the second column.
    expect(seen.lanes[0]).toBeLessThanOrEqual(seen.lanes[1]!);
  });
}, 60000);

test("every requirement list shows all its cards and the left side scrolls as one page", async () => {
  await withPage(false, async (page, _browser, reopen) => {
    const sized: any = page;
    await (sized.setViewport
      ? sized.setViewport({ width: 1600, height: 900 })
      : sized.setViewportSize({ width: 1600, height: 900 }));
    await reopen();
    await openOverview(page);
    await page.waitForSelector(".task-lane.passing .board-task-card", {
      timeout: 15000,
    });
    const seen = await page.evaluate(() => {
      const lists = [
        ...document.querySelectorAll(".project-work .task-items"),
      ].filter((x) => x.children.length);
      return {
        lists: lists.length,
        cards: document.querySelectorAll(".project-work .board-task-card")
          .length,
        clipped: lists.filter(
          (x) =>
            x.scrollHeight > x.clientHeight + 1 ||
            /auto|scroll/.test(getComputedStyle(x).overflowY),
        ).length,
      };
    });
    console.log("requirement lists:", JSON.stringify(seen));
    expect(seen.lists).toBeGreaterThan(0);
    expect(seen.clipped).toBe(0);
  });
}, 60000);

const isOpen = (page: any, dialog: string) =>
  page.evaluate(
    'document.getElementById("' + dialog + '").open',
  ) as Promise<boolean>;
const waitOpen = (page: any, dialog: string) =>
  page.waitForFunction('document.getElementById("' + dialog + '").open', {
    timeout: 8000,
  });
async function openWorkspaceSettings(page: any) {
  await page.evaluate(
    'document.getElementById("open-workspace-settings").click()',
  );
  await waitOpen(page, "workspace-settings-dialog");
}
/** Owner 31 Dec: the usage label opens the subscriptions, on a page with a chat and on one without. */
async function openSubscriptionWindow(page: any) {
  await page.waitForSelector("#subscription-quota", { visible: true });
  await page.click("#subscription-quota");
  await waitOpen(page, "subscription-window");
}
async function openSubscriptions(page: any, from: string) {
  await page.evaluate(
    'document.querySelector("#' + from + ' [data-open-subscriptions]").click()',
  );
  await waitOpen(page, "subscriptions-dialog");
}

test("the subscriptions window opens from workspace settings and the home page shows board defaults", async () => {
  await withPage(false, async (page) => {
    const listed = () =>
      page.waitForFunction(
        'document.querySelectorAll("#subscriptions-dialog .subscription-row").length > 0 && /Add a Claude subscription/.test(document.getElementById("board-subscriptions").textContent)',
        { timeout: 30000 },
      );
    await openWorkspaceSettings(page);
    await openSubscriptions(page, "settings");
    await listed();
    await page.evaluate(
      'document.querySelector("#subscriptions-dialog [data-close]").click(); document.getElementById("workspace-settings-dialog").close()',
    );
    expect(await isOpen(page, "subscriptions-dialog")).toBe(false);
    await page.goto(new URL("/board/projects", url).href, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForSelector("#home-settings");
    await page.waitForSelector("#home-subscriptions .subscription-row");
  });
}, 120000);

test("a settings window closes on a click outside it and stays open on a click inside it", async () => {
  await withPage(false, async (page) => {
    const outside = async () => {
      await page.mouse.click(6, 6);
      await sleep(250);
    };
    await openWorkspaceSettings(page);
    const heading = (await page.evaluate(
      '(() => { const r = document.getElementById("workspace-settings-heading").getBoundingClientRect(); return { x:r.left + 5, y:r.top + 5 }; })()',
    )) as any;
    await page.mouse.click(heading.x, heading.y);
    await sleep(250);
    expect(await isOpen(page, "workspace-settings-dialog")).toBe(true);
    await openSubscriptions(page, "settings");
    await outside();
    expect(await isOpen(page, "subscriptions-dialog")).toBe(false);
    expect(await isOpen(page, "workspace-settings-dialog")).toBe(true);
    await outside();
    expect(await isOpen(page, "workspace-settings-dialog")).toBe(false);
    await page.evaluate('document.getElementById("new-chat")?.click()');
    await sleep(800);
    const newChat = await isOpen(page, "new-chat-dialog");
    if (newChat) {
      await outside();
      expect(await isOpen(page, "new-chat-dialog")).toBe(false);
    }
    console.log(
      "closed by an outside click: subscriptions, workspace settings" +
        (newChat ? ", new chat" : " (the new chat window did not open here)"),
    );
  });
}, 120000);

test("switching the subscription clears the quota above the chat, then shows the new subscription's usage", async () => {
  let switched = false;
  const account = (id: string, email: string, active: boolean) => ({
    id,
    provider: "claude",
    own: id === "own",
    signedIn: true,
    email,
    label: email,
    active,
  });
  const list = () =>
    JSON.stringify({
      accounts: [
        account("own", "first@example.test", !switched),
        account("second", "second@example.test", switched),
      ],
      signIn: ["claude"],
    });
  const usage = (p: number) => {
    const w = (key: string, label: string, percent: number) => ({
      key,
      label,
      percent,
      resetsAt: Date.now() + 3600000,
      status: "allowed",
    });
    const windows = [
      w("five_hour", "5-hour", p),
      w("seven_day", "Weekly", p + 1),
    ];
    return JSON.stringify({
      at: Date.now(),
      status: "allowed",
      windows,
      fiveHour: windows[0],
      weekly: windows[1],
      extraUsage: { inUse: false, status: "rejected", reason: null },
    });
  };
  intercept = async (r, u) => {
    if (u.includes("/api/board/subscription-usage")) {
      const was = switched;
      if (was) await sleep(2000);
      r.respond({
        status: 200,
        contentType: "application/json",
        body: usage(was ? 3 : 47),
      });
      return true;
    }
    if (u.includes("/api/board/subscriptions")) {
      if (r.method() === "POST") switched = true;
      r.respond({ status: 200, contentType: "application/json", body: list() });
      return true;
    }
    return false;
  };
  try {
    await withPage(false, async (page) => {
      const label = 'document.getElementById("subscription-quota").textContent';
      await page.waitForFunction(label + '.includes("5h 47%")', {
        timeout: 15000,
      });
      await openWorkspaceSettings(page);
      await openSubscriptions(page, "settings");
      await page.waitForFunction(
        '[...document.querySelectorAll("#board-subscriptions .subscription-row button")].some(b => b.textContent === "Make default")',
        { timeout: 15000 },
      );
      await page.evaluate(
        '[...document.querySelectorAll("#board-subscriptions .subscription-row button")].find(b => b.textContent === "Make default").click()',
      );
      await page.waitForFunction(
        label + ' === "5h \u2026 \u00B7 week \u2026"',
        { timeout: 8000 },
      );
      await page.waitForFunction(label + '.includes("5h 3%")', {
        timeout: 15000,
      });
      expect(await page.evaluate(label)).not.toContain("47%");
    });
  } finally {
    intercept = null;
  }
}, 120000);

test("settings has tabs, and the window under the usage label lists each subscription with its own usage and an Add button", async () => {
  let own = "",
    provider = "claude";
  const sent: any[] = [];
  const account = (id: string, email: string, active: boolean) => ({
    id,
    provider: "claude",
    own: id === "own",
    signedIn: true,
    email,
    label: email,
    active,
    inUse: own ? id === own : active,
  });
  const list = () =>
    JSON.stringify({
      accounts: [
        account("own", "first@example.test", true),
        account("second", "second@example.test", false),
      ],
      signIn: ["claude", "codex"],
      workspace: RAY,
      choice: { claude: own || null },
    });
  intercept = async (r, u) => {
    if (u.endsWith("/chatgpt-plan")) {
      if (r.method() === "POST") {
        sent.push(JSON.parse(r.postData() || "{}"));
      }
      r.respond({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          provider,
          active: provider === "codex",
          local: true,
          connected: true,
          email: "gpt@example.test",
        }),
      });
      return true;
    }
    if (/\/chats\/[^/?]+(\?|$)/.test(u) && r.method() === "GET") {
      const data = await (await fetch(u)).json();
      r.respond({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ...data,
          provider,
          auth: provider === "claude" ? "oauth" : "chatgpt-plan",
          model: provider === "claude" ? "claude-test" : "gpt-test",
          effort: "low",
        }),
      });
      return true;
    }
    if (/\/model$/.test(u)) {
      if (r.method() === "POST") {
        const { model } = JSON.parse(r.postData() || "{}");
        sent.push({ model });
        provider = model.startsWith("claude") ? "claude" : "codex";
      }
      const model = provider === "claude" ? "claude-test" : "gpt-test",
        efforts = ["low", "high"];
      r.respond({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          model,
          effort: "low",
          provider,
          grouped: true,
          saved: "claude-test",
          models: [
            { id: "claude-test", provider: "claude", efforts },
            { id: "gpt-test", provider: "codex", efforts },
          ],
        }),
      });
      return true;
    }
    if (u.includes("/api/board/subscription-usage")) {
      const order = own === "second" ? ["second", "own"] : ["own", "second"],
        asked = (provider === "claude" ? order : ["plan"]).map((id, i) => ({
          id,
          provider,
          state: i ? "next" : "answers",
        }));
      const p = new URL(u).searchParams.get("account") === "second" ? 34 : 12;
      const w = (key: string, percent: number, ms: number) => ({
        key,
        label: key,
        percent,
        resetsAt: Date.now() + ms,
        status: "allowed",
      });
      r.respond({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          at: Date.now(),
          status: "allowed",
          fiveHour: w("five_hour", p, 3600000),
          weekly: w("seven_day", p + 1, 86400000),
          windows: [],
          provider,
          asked,
        }),
      });
      return true;
    }
    if (!u.includes("/api/board/subscriptions")) return false;
    if (r.method() === "POST") {
      const body = JSON.parse(r.postData() || "{}");
      sent.push(body);
      own = body.account;
    }
    r.respond({ status: 200, contentType: "application/json", body: list() });
    return true;
  };
  try {
    await withPage(false, async (page) => {
      await openWorkspaceSettings(page);
      expect(
        await page.evaluate(
          `Array.from(document.querySelectorAll("#workspace-settings-dialog [data-settings-tab]"), b => b.textContent)`,
        ),
      ).toEqual(["General", "Models", "Chat", "Sharing", "People"]);
      expect(
        await page.evaluate(
          `["settings-general", "settings-models", "settings-chat"].map(id => document.getElementById(id).hidden)`,
        ),
      ).toEqual([false, true, true]);
      expect(
        await page.evaluate(
          `document.getElementById("workspace-name-input").tagName + document.querySelectorAll("#settings-general #workspace-reply-language, #settings-general #workspace-interface-language").length`,
        ),
      ).toBe("INPUT1");
      await page.evaluate(
        `document.querySelector("[data-settings-tab=models]").click()`,
      );
      expect(
        await page.evaluate(
          `["settings-general", "settings-models", "settings-chat"].map(id => document.getElementById(id).hidden)`,
        ),
      ).toEqual([true, false, true]);
      await page.evaluate(
        `document.querySelector("#workspace-settings-dialog [data-close]").click()`,
      );
      await openSubscriptionWindow(page);
      expect(
        await page.evaluate(
          `document.querySelectorAll("#workspace-settings-dialog #workspace-subscriptions").length`,
        ),
      ).toBe(0);
      const rows = `Array.from(document.querySelectorAll("#workspace-subscriptions [data-subscription]"), e => e.dataset.subscription + (e.dataset.state === "answers" ? "*" : "")).join(" ")`;
      await page.waitForFunction(
        rows + ` === "claude:own* claude:second chatgpt"`,
        { timeout: 15000 },
      );
      expect(
        await page.evaluate(
          `document.getElementById("workspace-subscriptions").textContent`,
        ),
      ).toContain("gpt@example.test" + "ChatGPT");
      const use = {
        action: "use",
        provider: "claude",
        account: "second",
        workspace: RAY,
      };
      await page.waitForSelector(
        '[data-ask-first="claude:second"]:not([disabled])',
      );
      await page.evaluate(
        `document.querySelector('[data-ask-first="claude:second"]').click()`,
      );
      await page.waitForFunction(
        rows + ` === "claude:second* claude:own chatgpt"`,
        { timeout: 8000 },
      );
      expect(sent).toEqual([use]);
      // Owner 1 Jan: only the model chosen for this chat moves it to GPT.
      await page.waitForSelector("#subscription-model:not([disabled])");
      await page.select("#subscription-model", "gpt-test");
      await page.waitForFunction(
        rows + ` === "chatgpt* claude:own claude:second"`,
        { timeout: 8000 },
      );
      expect(sent).toEqual([use, { model: "gpt-test" }]);
      const tabText = `document.getElementById("workspace-subscriptions").textContent`;
      await page.waitForFunction(
        tabText +
          `.includes("5h 12% used") && ` +
          tabText +
          `.includes("5h 34% used")`,
        { timeout: 15000 },
      );
      expect(
        await page.evaluate(
          `!!document.querySelector("#subscription-window [data-open-subscriptions]")`,
        ),
      ).toBe(false);
      await page.evaluate(
        `document.getElementById("workspace-add-subscription").click()`,
      );
      await page.waitForSelector(
        "#workspace-subscriptions [data-add-provider=claude]",
        { timeout: 8000 },
      );
      console.log(
        "Subscriptions window: " +
          String(await page.evaluate(tabText))
            .replace(/ +/g, " ")
            .slice(0, 300),
      );
    });
  } finally {
    intercept = null;
  }
}, 120000);

test("the People window creates a teammate login without an invite link", async () => {
  const people = [
    {
      id: "a1",
      name: "Anna",
      username: "anna",
      mustChange: false,
      projectId: undefined as string | undefined,
    },
  ];
  let sent: any;
  intercept = (r, u) => {
    if (!/\/api\/rays\/[^/]+\/people$/.test(u)) return false;
    if (r.method() === "POST") {
      sent = JSON.parse(r.postData() || "{}");
      people.push({
        id: "b2",
        name: sent.name,
        username: sent.username,
        mustChange: true,
        projectId: sent.projectId,
      });
    }
    r.respond({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        signIn: "https://team.example.org/sign-in",
        projects: [{ id: "staging", title: "Experimental staging" }],
        requireProject: true,
        people,
      }),
    });
    return true;
  };
  try {
    await withPage(false, async (page) => {
      await page.evaluate(
        'document.getElementById("open-workspace-settings").click(); document.getElementById("settings-people-tab").click()',
      );
      await page.waitForFunction(
        'document.querySelectorAll("#people-list .people-row").length === 1',
        { timeout: 10000 },
      );
      expect(
        await page.evaluate(
          'document.querySelector("#people-list .people-row code").textContent',
        ),
      ).toBe("anna");
      await page.click(".team-account-header button");
      await page.type('.team-account-dialog input[name="name"]', "Boris");
      await page.type('.team-account-dialog input[name="username"]', "boris");
      await page.type(
        '.team-account-dialog input[name="password"]',
        "test temporary password",
      );
      await page.select(
        '.team-account-dialog select[name="projectId"]',
        "staging",
      );
      await page.click('.team-account-dialog button[type="submit"]');
      await page.waitForFunction(
        'document.querySelectorAll("#people-list .people-row").length === 2',
        { timeout: 8000 },
      );
      expect(sent).toEqual({
        action: "add",
        name: "Boris",
        username: "boris",
        password: "test temporary password",
        projectId: "staging",
      });
      expect(
        await page.evaluate(
          'document.querySelectorAll("#people-list .people-row small")[1].textContent',
        ),
      ).toContain("Experimental staging");
      await page.waitForFunction(
        '!document.querySelector(".team-account-dialog input[type=password]")',
        { timeout: 5000 },
      );
    });
  } finally {
    intercept = null;
  }
}, 30000);

test("switches subscription in place and keeps the draft and explicit thinking controls", async () => {
  let provider = "codex",
    effort = "low";
  const json = (r: any, body: unknown) =>
    r.respond({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  intercept = async (r, u) => {
    if (u.includes("/api/board/subscriptions")) {
      await json(r, {
        accounts: [
          {
            id: "own",
            provider: "claude",
            own: true,
            signedIn: true,
            email: "first@example.test",
            label: "first@example.test",
            active: true,
            inUse: true,
          },
        ],
        signIn: ["claude"],
        workspace: RAY,
        choice: {},
      });
      return true;
    }
    if (/\/chatgpt-plan$/.test(u)) {
      if (r.method() === "POST") provider = "claude";
      await json(r, {
        provider,
        active: provider === "codex",
        local: true,
        connected: true,
      });
      return true;
    }
    if (/\/chats\/[^/?]+(\?|$)/.test(u)) {
      const data = await (await fetch(u)).json();
      await json(r, {
        ...data,
        provider,
        auth: provider === "claude" ? "oauth" : "chatgpt-plan",
        model: provider === "claude" ? "claude-test" : "gpt-test",
        effort,
      });
      return true;
    }
    if (/\/model$/.test(u)) {
      if (r.method() === "POST") {
        const body = JSON.parse(r.postData());
        effort = body.effort;
        provider = body.model.startsWith("claude") ? "claude" : "codex";
        await json(r, { model: body.model, effort });
      } else {
        const efforts = ["low", "medium", "high"];
        await json(r, {
          provider,
          auth: provider === "claude" ? "oauth" : "chatgpt-plan",
          grouped: true,
          saved: "gpt-test",
          models: [
            { id: "claude-test", provider: "claude", efforts },
            { id: "gpt-test", provider: "codex", efforts },
          ],
        });
      }
      return true;
    }
    return false;
  };
  try {
    await withPage(false, async (page) => {
      await page.waitForFunction(
        'document.querySelector("#parallel-model").value === "gpt-test"',
      );
      await page.waitForFunction(
        'document.querySelector("#parallel-effort").value === "low"',
      );
      const agent = await messageBox(page);
      await agent.type("#chat-text", "keep this draft");
      await page.evaluate("window.switchProbe = true");
      await openSubscriptionWindow(page);
      await page.waitForSelector(
        '#subscription-model:not([disabled]) option[value="claude-test"]',
      );
      await page.select("#subscription-model", "claude-test");
      await page.waitForFunction(
        'document.querySelector("#parallel-model").value === "claude-test"',
      );
      expect(
        await agent.evaluate(
          'parent.switchProbe && document.getElementById("chat-text").value',
        ),
      ).toBe("keep this draft");
      expect(
        await page.evaluate(
          'document.querySelector("#parallel-log").textContent.length',
        ),
      ).toBeGreaterThan(10);
      expect(
        await page.evaluate(
          'Array.from(document.querySelector("#parallel-effort").options, o => o.textContent)',
        ),
      ).toEqual(["Low", "Medium", "High"]);
      expect(
        await page.evaluate(
          'document.getElementById("workspace-settings-dialog").contains(document.getElementById("chat-dictation-language"))',
        ),
      ).toBe(true);
      await page.click("#subscription-window [data-close]");
      await page.evaluate(
        'new MutationObserver(() => { if (document.querySelector("#chat-status").textContent.includes("Saving model")) window.savingBlink = true; }).observe(document.querySelector("#chat-status"), {subtree:true,childList:true,characterData:true})',
      );
      await page.select("#parallel-effort", "high");
      await page.waitForFunction(
        '!document.querySelector("#parallel-effort").disabled && document.querySelector("#parallel-effort").value === "high"',
      );
      expect(effort).toBe("high");
      expect(await page.evaluate("window.savingBlink")).toBeUndefined();
      expect(
        await agent.evaluate(
          'Array.from(document.querySelector(".compose-bar").children).filter(e => !e.hidden).slice(-4).map(e => e.id)',
        ),
      ).toEqual([
        "chat-attach-image",
        "chat-dictate",
        "chat-talk",
        "chat-send",
      ]);
    });
  } finally {
    intercept = null;
  }
}, 35000);

test("Repo is a tab of its own, Skills opens from the project menu and Settings opens only on the workspace view", async () => {
  intercept = async (r, u) => {
    if (!/\/api\/rays\/[^/]+\/repo(\?|$)/.test(u)) return false;
    r.respond({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        repo: {
          name: "ws",
          path: "/home/ws",
          branch: "main",
          dirty: 2,
          remote: "",
          commits: [
            {
              hash: "abc1234",
              at: "2026-12-10T00:00:00Z",
              subject: "Add the plan",
            },
          ],
          more: false,
        },
      }),
    });
    return true;
  };
  try {
    await withPage(false, async (page) => {
      expect(
        await page.evaluate(
          'document.getElementById("workspace-location").tagName',
        ),
      ).toBe("BUTTON");
      expect(
        await page.evaluate(
          'getComputedStyle(document.getElementById("open-workspace-settings")).display',
        ),
      ).toBe("none");
      await openOverview(page);
      await page.waitForSelector(".page-facts [data-open-list=code]", {
        timeout: 15000,
      });
      // Decisions, Files and Services stand only where there is something in them, so this test holds with and without them.
      expect(
        (
          (await page.evaluate(
            'Array.from(document.querySelectorAll(".page-facts [data-open-list]")).map(e => e.dataset.openList)',
          )) as string[]
        ).filter((tab) => !["decisions", "files", "services"].includes(tab)),
      ).toEqual(["code"]);
      await page.evaluate(
        'document.querySelector("[data-open-list=code]").click()',
      );
      await page.waitForFunction(
        '!!document.querySelector("#project-details .repo-facts")',
        { timeout: 15000 },
      );
      await page.evaluate(
        'document.getElementById("open-project-skills").click()',
      );
      await page.waitForFunction(
        '!!document.querySelector("#list-window[data-list=skills]:not([hidden])")',
        { timeout: 15000 },
      );
      await page.evaluate(
        'document.querySelector(".workspace-home-link").click()',
      );
      await page.waitForFunction(
        'document.body.classList.contains("workspace-view")',
        { timeout: 10000 },
      );
      expect(
        await page.evaluate(
          'getComputedStyle(document.getElementById("open-workspace-settings")).display',
        ),
      ).not.toBe("none");
      await openOverview(page);
      await page.waitForSelector(".workspace-contents [data-open-list=code]");
      await page.evaluate(
        'document.querySelector("[data-open-list=code]").click()',
      );
      await page.waitForFunction(
        'document.querySelector("#project-details a[data-project-commit]")?.textContent === "Add the plan"',
        { timeout: 15000 },
      );
      expect(
        await page.evaluate(
          'document.querySelectorAll("#project-details [data-open-project-repo]").length',
        ),
      ).toBeGreaterThan(0);
      await page.evaluate(
        'document.querySelector("#project-details a[data-project-commit]").click()',
      );
      await page.waitForFunction(
        '!document.getElementById("panel").hidden && !!document.querySelector("#panel iframe.commit-diff-frame")',
        { timeout: 10000 },
      );
      expect(
        await page.evaluate('document.querySelectorAll("dialog[open]").length'),
      ).toBe(0);
      await page.evaluate('document.getElementById("pclose").click()');
      await page.evaluate(
        'document.getElementById("open-workspace-settings").click()',
      );
      await waitOpen(page, "workspace-settings-dialog");
      expect(
        await page.evaluate(
          'Array.from(document.querySelectorAll("#workspace-settings-dialog [role=tab]"), e => e.textContent)',
        ),
      ).toEqual(["General", "Models", "Chat", "Sharing", "People"]);
      await page.evaluate(
        'document.querySelector("#workspace-settings-dialog [data-close]").click()',
      );
    });
  } finally {
    intercept = null;
  }
}, 120000);

test("the project has no inline artifact, but an existing Result address still opens Preview, Edit and Open in new tab", async () => {
  await withPage(false, async (page) => {
    await page.waitForSelector(".delivery-project", { visible: true });
    expect(await page.$(".delivery-preview")).toBeNull();
    await page.goto(url + "&pane=result", { waitUntil: "domcontentloaded" });
    await page.waitForSelector('#result-preview-tab[aria-selected="true"]');
    expect(await page.$eval(".summary-tabs a", (n: any) => n.textContent)).toBe(
      "Open in new tab",
    );
    await page.click("#result-edit-tab");
    await page.waitForSelector(
      '#result-panel-content textarea[aria-label="Result source"]',
    );
    expect(
      await page.$eval("#result-edit-tab", (n: any) =>
        n.getAttribute("aria-selected"),
      ),
    ).toBe("true");
  });
}, 34000);

test("the personal sidebar is hidden until its arrow is clicked and holds the name, personal settings and links", async () => {
  await withPage(false, async (page) => {
    expect(
      await page.evaluate('document.getElementById("personal-sidebar").hidden'),
    ).toBe(true);
    await page.evaluate(
      'document.getElementById("personal-sidebar-toggle").click()',
    );
    expect(
      await page.evaluate('document.getElementById("personal-sidebar").hidden'),
    ).toBe(false);
    const text = await page.evaluate(
      'document.getElementById("personal-sidebar").textContent',
    );
    for (const word of [
      "Tester",
      "Theme",
      "Interface language",
      "Document line spacing",
      "Your stats",
      "All workspaces",
    ])
      expect(text).toContain(word);
    await page.evaluate(
      '(() => { const s = document.querySelector("#personal-sidebar [data-ps=line]"); s.value = "1.9"; s.dispatchEvent(new Event("change")); })()',
    );
    expect(
      await page.evaluate(
        'document.documentElement.style.getPropertyValue("--document-line-height")',
      ),
    ).toBe("1.9");
    await page.evaluate("document.body.click()");
    expect(
      await page.evaluate('document.getElementById("personal-sidebar").hidden'),
    ).toBe(true);
    console.log(
      "sidebar: hidden by default, opens on the arrow, name + theme + language + line spacing + stats + all workspaces",
    );
  });
}, 120000);

test("a finished message keeps Delete in a three-dot menu on its row, hidden until the row is hovered", async () => {
  await withPage(false, async (page) => {
    await openMessages(page);
    await page.waitForFunction(
      '!!document.querySelector("#parallel-log .agent-turn-activity")',
      { timeout: 15000 },
    );
    const menu = "#parallel-log .agent-turn-activity details.turn-menu";
    const summary = menu + " summary";
    const remove = menu + " [data-delete-turn]";
    await page.mouse.move(1, 1);
    const hover = await page.evaluate(
      () => matchMedia("(hover: hover)").matches,
    );
    const opacity = () =>
      page.$eval(summary, (el: Element) => getComputedStyle(el).opacity);
    expect(
      await page.$("#parallel-log .turn.session > [data-delete-turn]"),
    ).toBeNull();
    // On devices without hover the menu must stay discoverable.
    expect(await opacity()).toBe(hover ? "0" : "1");
    await page.hover(summary);
    expect(await opacity()).toBe("1");
    await page.click(summary);
    await page.waitForSelector(remove, { visible: true, timeout: 3000 });
    await page.mouse.move(1, 1);
    expect(await opacity()).toBe("1");
  });
}, 60000);

test("a click on a project's Purpose opens its edit field", async () => {
  await withPage(false, async (page) => {
    await openOverview(page);
    await page.waitForSelector(".delivery-project [data-brief-field=purpose]", {
      timeout: 20000,
    });
    await page.click(".delivery-project [data-brief-field=purpose]");
    await sleep(300);
    expect(
      await page.evaluate(() =>
        document
          .querySelector(".delivery-project .inline-input")
          ?.getAttribute("aria-label"),
      ),
    ).toBe("Edit purpose");
  });
}, 60000);

import { rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";

test("the documents list sorts by date by default and by size on request", async () => {
  await withPage(false, async (page) => {
    const items = [
      {
        kind: "document",
        title: "PROBE small new",
        path: RAY + "/docs/probe-a.md",
        date: "2026-12-10",
        mtime: Date.now() - 1000,
        preview: "",
        size: 100,
      },
      {
        kind: "document",
        title: "PROBE big old",
        path: RAY + "/docs/probe-b.md",
        date: "2026-12-01",
        mtime: Date.now() - 9e8,
        preview: "",
        size: 50000,
      },
    ];
    intercept = (r, u) =>
      u.endsWith("/api/rays/" + RAY + "/docs")
        ? (r.respond({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ items }),
          }),
          true)
        : false;
    try {
      await page.evaluate(
        'document.querySelector("#places a[data-place=docs]").click()',
      );
      await page.waitForFunction(
        'document.querySelectorAll("#workspace-library a.fold").length === 2',
        { timeout: 15000 },
      );
      const titles = () =>
        page.evaluate(
          '[...document.querySelectorAll("#workspace-library a.fold .ft")].map(e => e.textContent)',
        );
      expect(await titles()).toEqual(["PROBE small new", "PROBE big old"]);
      expect(
        await page.evaluate(
          'document.querySelector("#workspace-library [data-docs-sort=date]").getAttribute("aria-pressed")',
        ),
      ).toBe("true");
      await page.evaluate(
        'document.querySelector("#workspace-library [data-docs-sort=size]").click()',
      );
      await sleep(300);
      expect(await titles()).toEqual(["PROBE big old", "PROBE small new"]);
      const text = await page.evaluate(
        'document.getElementById("workspace-library").textContent',
      );
      expect(text).toContain("49 KB");
      expect(text).toContain("100 B");
      console.log(
        "documents: newest first by default, largest first on request, sizes shown",
      );
    } finally {
      intercept = null;
    }
  });
}, 60000);

test("the Add note window imports a chosen file into its fields", async () => {
  await withPage(false, async (page) => {
    const file = nodePath.join(tmpdir(), "probe-import-" + Date.now() + ".md");
    writeFileSync(
      file,
      ["# PROBE imported title", "", "PROBE imported body.", ""].join(
        String.fromCharCode(10),
      ),
    );
    try {
      await openWorkspace(page);
      await openOverview(page);
      await page.waitForSelector("[data-open-list=documents]", {
        timeout: 20000,
      });
      await page.evaluate(
        'document.querySelector("[data-open-list=documents]").click()',
      );
      await page.waitForSelector("[data-project-create=note]", {
        timeout: 10000,
      });
      await page.evaluate(
        'document.querySelector("[data-project-create=note]").click()',
      );
      await page.waitForSelector("#pbody form.note-form [data-note-import]", {
        timeout: 10000,
      });
      expect(
        await page.evaluate(
          '[...document.querySelectorAll("#pbody .note-form [name]")].map(e => e.name + ":" + e.tagName)',
        ),
      ).toEqual(["title:INPUT", "text:TEXTAREA"]);
      expect(
        await page.evaluate(
          'document.querySelector("#pbody .note-import").textContent',
        ),
      ).toBe("Import files");
      const input = await page.$("#pbody [data-note-import]");
      await input.uploadFile(file);
      await page.waitForFunction(
        'document.querySelector("#pbody .note-form [name=title]").value === "PROBE imported title"',
        { timeout: 10000 },
      );
      expect(
        await page.evaluate(
          'document.querySelector("#pbody .note-form [name=text]").value',
        ),
      ).toContain("PROBE imported body.");
      await page.screenshot({ path: "/tmp/shot-note.png" });
      console.log(
        "note window: title, large text field, Import files; a chosen file fills both fields",
      );
    } finally {
      rmSync(file, { force: true });
    }
  });
}, 60000);

test("the History tab lists a document's changes with their added and removed lines", async () => {
  await withPage(false, async (page) => {
    const commits = [
      {
        hash: "a".repeat(40),
        at: "2026-12-10T10:00:00Z",
        author: "Tester",
        subject: "PROBE change",
        added: 1,
        removed: 1,
        diff: "@@ -1 +1 @@\n-old line\n+new line",
      },
    ];
    intercept = (r, u) =>
      u.includes("/history?")
        ? (r.respond({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ commits }),
          }),
          true)
        : u.includes("/source?")
          ? (r.respond({
              status: 200,
              contentType: "application/json",
              body: JSON.stringify({
                title: "Probe document",
                text: "Hello\n",
                editable: true,
                version: "v",
              }),
            }),
            true)
          : false;
    try {
      await page.evaluate(
        '(() => { const a = document.createElement("a"); a.setAttribute("href", "docs/onboarding.md"); a.target = "_blank"; a.textContent = "docs/onboarding.md"; document.getElementById("parallel-log").prepend(a); a.click(); })()',
      );
      await page.waitForSelector("#pbody [data-doc-tab=history]", {
        timeout: 15000,
      });
      expect(
        await page.evaluate(
          '[...document.querySelectorAll("#pbody [data-doc-tab]")].map(b => b.textContent).join("|")',
        ),
      ).toContain("Read|History");
      await page.evaluate(
        'document.querySelector("#pbody [data-doc-tab=history]").click()',
      );
      await page.waitForFunction(
        '!!document.querySelector("#pbody .doc-history .doc-change pre")',
        { timeout: 10000 },
      );
      const seen = (await page.evaluate(
        '(() => { const c = document.querySelector("#pbody .doc-history .doc-change"); return { subject:c.querySelector("b").textContent, add:c.querySelector("pre .add").textContent, del:c.querySelector("pre .del").textContent, facts:c.querySelector(".doc-change-facts").textContent }; })()',
      )) as any;
      expect(seen.subject).toBe("PROBE change");
      expect(seen.add).toBe("+new line");
      expect(seen.del).toBe("-old line");
      expect(seen.facts).toContain("Tester");
      expect(seen.facts).toContain("+1 −1");
      console.log(
        "history tab: one page of changes, each with date, author, message and its added and removed lines",
      );
    } finally {
      intercept = null;
    }
  });
}, 60000);

test("opening a document does not request a PDF; only Download PDF asks for one", async () => {
  await withPage(false, async (page) => {
    let pdfRequests = 0;
    intercept = (request, url) => {
      const json = (body: object) =>
        void request.respond({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(body),
        });
      if (url.includes("/pdf?")) {
        pdfRequests++;
        json({});
      } else if (url.includes("/book?"))
        json({
          title: "Probe",
          html: '<section data-ref="rays:probe.md"><p>PROBE text</p></section>',
        });
      else if (url.includes("/source?"))
        json({ title: "Probe", text: "Hello", editable: true, version: "v" });
      else return false;
      return true;
    };
    try {
      await page.evaluate(() => {
        const link = document.createElement("a");
        link.setAttribute("href", "docs/probe.md");
        document.getElementById("parallel-log")!.prepend(link);
        link.click();
      });
      await page.waitForFunction(
        () =>
          document.querySelector(".reader-page")?.textContent === "PROBE text",
        { timeout: 10000 },
      );
      expect(pdfRequests).toBe(0);
      expect(
        await page.$("[data-doc-tab=pdf], [data-doc-tab=book]"),
      ).toBeNull();
      expect(
        await page.$eval("[data-download=pdf]", (link: HTMLAnchorElement) =>
          new URL(link.href).searchParams.get("download"),
        ),
      ).toBe("1");
    } finally {
      intercept = null;
    }
  });
}, 60_000);

test("Connect AI opens the workspace ChatGPT choice without a previous provider", async () => {
  let connected = false;
  const actions: string[] = [];
  intercept = async (r, u) => {
    const respond = (data: object) =>
      r.respond({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(data),
      });
    if (u.endsWith("/chatgpt-plan")) {
      if (r.method() === "POST") {
        actions.push(JSON.parse(r.postData()).action);
        if (!connected) {
          await respond({ url: "#fixture-authorization" });
          return true;
        }
      }
      await respond({
        local: true,
        connected,
        active: actions.includes("direct"),
        provider: actions.includes("direct") ? "codex" : undefined,
      });
      return true;
    }
    if (u.includes("/api/board/subscriptions")) {
      await respond({ accounts: [] });
      return true;
    }
    return false;
  };
  try {
    await withPage(false, async (page) => {
      const row = '#workspace-subscriptions [data-subscription="chatgpt"]';
      const press = async (text: string) => {
        await page.evaluate(
          'document.getElementById("project-connect").click()',
        );
        const button = await page.waitForFunction(
          (row: string, text: string) =>
            [
              ...document.querySelectorAll<HTMLButtonElement>(row + " button"),
            ].find((b) => b.textContent === text && !b.disabled),
          { timeout: 5000 },
          row,
          text,
        );
        await button.click();
      };
      await press("Sign in");
      await page.waitForFunction('location.hash === "#fixture-authorization"', {
        timeout: 5000,
      });
      connected = true;
      await page.evaluate(
        'document.getElementById("subscription-window").close()',
      );
      await press("Start with this");
      await page.waitForFunction(
        'document.getElementById("workspace-subscriptions-status").textContent.includes("answers this workspace")',
        { timeout: 5000 },
      );
      expect(actions).toEqual(["connect", "direct"]);
    });
  } finally {
    intercept = null;
  }
}, 30000);
test("project activity lights", async () => {
  let active = true;
  intercept = async (r, u) => {
    if (new URL(u).pathname !== `/api/rays/${RAY}/projects`) return false;
    const data = await (await fetch(u)).json();
    data.projects.forEach(
      (p: any, i: number) => (p.agentWorking = active && i === 1),
    );
    await r.respond({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(data),
    });
    return true;
  };
  try {
    await withPage(false, async (page) => {
      const selector = ".delivery-project-nav button:nth-child(2) .dot.running";
      await page.waitForSelector(selector, { timeout: 5000 });
      expect(
        await page.$$eval(
          ".delivery-project-nav .running",
          (nodes: Element[]) => nodes.length,
        ),
      ).toBe(1);
      active = false;
      await page.waitForSelector(selector, { hidden: true, timeout: 12000 });
    });
  } finally {
    intercept = null;
  }
}, 25000);

test("Context shows shared access rules", async () => {
  const { handleProjectChats } = await import("./project-chat-routes.ts");
  const { OWNER_WORK_LINE } = await import("./harness/project-chat-prompt.ts");
  intercept = async (r, u) => {
    if (!u.endsWith("/context")) return false;
    const res = await handleProjectChats(
      new Request(u, { method: "POST", body: "{}" }),
      process.env.APETOWN_BOARD_ROOT || `${process.env.HOME}/Workspaces`,
      [RAY],
      true,
      true,
    );
    await r.respond({
      status: res.status,
      contentType: "application/json",
      body: await res.text(),
    });
    return true;
  };
  try {
    await withPage(false, async (page) => {
      await page.evaluate(
        'document.getElementById("parallel-context").click()',
      );
      await page.waitForSelector("[data-context-access]", {
        visible: true,
        timeout: 8000,
      });
      expect(
        await page.$eval(
          "[data-context-access]",
          (el: Element) => (el as HTMLElement).innerText,
        ),
      ).toContain(OWNER_WORK_LINE);
      await page.click("[data-request-tab=instructions]");
      expect(
        await page.$eval(
          "[data-request-part=instructions]",
          (el: Element) => (el as HTMLElement).innerText,
        ),
      ).toContain(OWNER_WORK_LINE);
    });
  } finally {
    intercept = null;
  }
}, 20000);

test("the documents of a project sort by date by default and by size on request", async () => {
  // Set before the page opens, so the first project listing already carries the probe sizes.
  intercept = async (r, u) => {
    if (
      r.method() !== "GET" ||
      new URL(u).pathname !== "/api/rays/" + RAY + "/projects"
    )
      return false;
    const headers = { ...r.headers() };
    delete headers["if-none-match"];
    const data = await fetch(u, { headers }).then((x) => x.json());
    for (const project of data.projects || []) {
      let i = 0;
      for (const file of project.previews || [])
        if (/\.md$/i.test(file.name)) {
          i++;
          file.size = i * 100000;
          file.mtime = Date.now() - i * 1000;
        }
    }
    await r.respond({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(data),
    });
    return true;
  };
  await withPage(false, async (page) => {
    try {
      await openWorkspace(page);
      await openOverview(page);
      await page.waitForSelector("[data-open-list=documents]", {
        timeout: 20000,
      });
      await page.evaluate(
        'document.querySelector("[data-open-list=documents]").click()',
      );
      await page.waitForSelector("#project-details [data-docs-sort=size]", {
        timeout: 20000,
      });
      const times = () =>
        page.$$eval(
          '#project-details [data-group-project="' +
            PROJECT +
            '"] .project-document-row time',
          (all: Element[]) => all.map((e) => e.textContent),
        ) as Promise<string[]>;
      const bytes = (text: string) => {
        const m = /([\d.]+) (B|KB|MB)$/.exec(text);
        return m
          ? Number(m[1]) * (m[2] === "B" ? 1 : m[2] === "KB" ? 1024 : 1048576)
          : 0;
      };
      expect(
        await page.evaluate(
          'document.querySelector("#project-details [data-docs-sort=date]").getAttribute("aria-pressed")',
        ),
      ).toBe("true");
      const byDate = await times();
      expect(byDate.length).toBeGreaterThan(1);
      expect(byDate[0]).toContain("98 KB");
      await page.evaluate(
        'document.querySelector("#project-details [data-docs-sort=size]").click()',
      );
      await sleep(400);
      const bySize = (await times()).map(bytes);
      expect(bySize[0]).toBeGreaterThan(bySize.at(-1)!);
      expect(bySize).toEqual([...bySize].sort((a, b) => b - a));
      await page.screenshot({ path: "/tmp/shot-project-docs-sort.png" });
      console.log(
        "project documents tab: newest first by default, largest first on request, sizes shown: " +
          (await times()).slice(0, 3).join(" | "),
      );
      await page.evaluate(
        'document.querySelector("#project-details [data-docs-sort=date]").click()',
      );
    } finally {
      intercept = null;
    }
  });
}, 60000);

import { readFileSync as readStyleFile } from "node:fs";

test("the turn details window lists every step as a chapter that jumps to it", async () => {
  intercept = async (r: any, u: string) => {
    if (!u.includes("/turns/")) return false;
    await r.respond({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(
        ((probe: any) => ({ ...probe, turn: probe }))({
          at: at(60),
          ms: 42000,
          model: "probe-model",
          inputMessage: "PROBE input",
          reply: "PROBE final reply",
          steps: [
            {
              ms: 3000,
              responseText: "PROBE comment before step one",
              tools: [
                {
                  name: "run",
                  title: "Probe tool one",
                  command: "echo probe-secret-output",
                  out: "probe-secret-output",
                  ms: 900,
                  startedMs: 0,
                },
                {
                  name: "run",
                  title: "Probe tool two",
                  command: "echo two",
                  out: "two",
                  ms: 1900,
                  startedMs: 1000,
                },
              ],
            },
            { ms: 2000, responseText: "PROBE final reply", tools: [] },
          ],
        }),
      ),
    });
    return true;
  };
  try {
    await withPage(false, async (page) => {
      await page.evaluate(
        'document.querySelector("#parallel-log button[data-chat-turn]").click()',
      );
      await page.waitForFunction(
        '!!document.querySelector("#pbody .pcard.trace .trace-step")',
        { timeout: 15000 },
      );
      const seen = (await page.evaluate(
        '(() => { const b = document.getElementById("pbody"); return { folds:b.querySelectorAll(".trace-step details, details.trace-step").length, expand:!!b.querySelector("[data-trace-expand]"), steps:[...b.querySelectorAll(".trace-step")].map(s => s.innerText) }; })()',
      )) as any;
      expect(seen.folds).toBe(0);
      expect(seen.expand).toBe(false);
      expect(seen.steps.length).toBe(2);
      for (const word of [
        "Step 1",
        "2 tool calls",
        "PROBE comment before step one",
        "Probe tool one",
        "echo probe-secret-output",
        "Probe tool two",
      ])
        expect(seen.steps[0]).toContain(word);
      expect(seen.steps[1]).toContain("PROBE final reply");
      const nav = (await page.evaluate(
        '(() => { const n = document.querySelector("#pbody .trace-chapters"); return n ? [...n.querySelectorAll("[data-trace-jump]")].map(b => b.innerText).join(" | ") : null; })()',
      )) as any;
      for (const word of [
        "Step 1 · 2 tools",
        "PROBE comment before step one",
        "Probe tool one",
        "Probe tool two",
        "Step 2",
      ])
        expect(nav).toContain(word);
      await page.evaluate(
        'document.querySelector("#pbody .trace-chapters [data-trace-jump=trace-step-1]").click()',
      );
      // The step jumped to is flashed and in view (a short turn already fits the window).
      await page.waitForFunction(
        '(() => { const s = document.getElementById("trace-step-1"), p = document.getElementById("panel").getBoundingClientRect(), r = s.getBoundingClientRect(); return s.classList.contains("trace-flash") && r.top >= p.top - 1 && r.top < p.bottom - 20; })()',
        { timeout: 5000 },
      );
      if (process.env.SHOT_DIR) {
        await applyTheme(page, "Dark");
        await page.screenshot({
          path: process.env.SHOT_DIR + "/turn-details.png",
        });
      }
    });
  } finally {
    intercept = null;
  }
}, 60000);

/** A turn of eight steps whose first comment and tool title are far longer than the chapter list is wide. */
const LONG_SAY =
  "PROBE long comment " +
  "that keeps going past the edge of the chapter list ".repeat(4) +
  "END-OF-COMMENT";
const longTurn = (r: any, u: string) => {
  if (!u.includes("/turns/")) return false;
  const steps = Array.from({ length: 8 }, (_, i) => ({
    ms: 1000,
    responseText: i === 0 ? LONG_SAY : "PROBE step " + (i + 1),
    tools:
      i === 7
        ? []
        : [
            {
              name: "run",
              title:
                i === 0
                  ? "Probe tool " +
                    "with a very long title ".repeat(6) +
                    "END-OF-TITLE"
                  : "Probe tool " + i,
              command: "echo " + i,
              out: Array.from({ length: 30 }, (_, n) => "line " + n).join("\n"),
              ms: 500,
              startedMs: i * 1000,
            },
          ],
  }));
  const probe = {
    at: at(60),
    ms: 8000,
    model: "probe-model",
    inputMessage: "PROBE input",
    reply: "PROBE step 8",
    steps,
  };
  return r
    .respond({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ...probe, turn: probe }),
    })
    .then(() => true);
};
const openLongTurn = async (page: any) => {
  await page.evaluate(
    'document.querySelector("#parallel-log button[data-chat-turn]").click()',
  );
  await page.waitForFunction(
    'document.querySelectorAll("#pbody .pcard.trace .trace-step").length === 8',
    { timeout: 15000 },
  );
};

test("turn details wraps long step comments and tool titles in full, with no stripe on the steps", async () => {
  intercept = longTurn;
  try {
    await withPage(false, async (page) => {
      await openLongTurn(page);
      const seen =
        (await page.evaluate(`(() => { const b = document.getElementById("pbody"), say = b.querySelector(".trace-chapters .chap-say"), tool = b.querySelector(".trace-chapters .chap-tool"), head = b.querySelector(".trace-tool-head .tt");
        const clipped = el => el.scrollWidth > el.clientWidth + 1 || getComputedStyle(el).textOverflow === "ellipsis";
        const stripe = el => { const s = getComputedStyle(el); return parseFloat(s.borderLeftWidth) > 0 || s.boxShadow.includes("inset"); };
        return { say:say.innerText, sayLines:say.getBoundingClientRect().height / (parseFloat(getComputedStyle(say).fontSize) * 1.2), tool:tool.innerText, clipped:[say, tool, head].filter(clipped).length,
          stripes:[...b.querySelectorAll(".trace-step, .trace-chapters li, .trace-chapters button")].filter(stripe).length }; })()`)) as any;
      console.log("wrap:", JSON.stringify(seen));
      expect(seen.say).toContain("END-OF-COMMENT");
      expect(seen.tool).toContain("END-OF-TITLE");
      expect(seen.sayLines).toBeGreaterThan(1.5);
      expect(seen.clipped).toBe(0);
      expect(seen.stripes).toBe(0);
    });
  } finally {
    intercept = null;
  }
}, 60000);

test("clicking the last step in turn details jumps there at once and marks that step", async () => {
  intercept = longTurn;
  try {
    await withPage(false, async (page) => {
      await openLongTurn(page);
      await page.evaluate(
        'document.querySelector("#pbody .trace-chapters [data-trace-jump=trace-step-7]").click()',
      );
      await sleep(150);
      const seen = (await page.evaluate(
        '(() => { const p = document.getElementById("panel"), box = p.getBoundingClientRect(), r = document.getElementById("trace-step-7").getBoundingClientRect(); return { inView:r.top >= box.top - 1 && r.top < box.bottom - 20, current:[...document.querySelectorAll("#pbody .trace-chapters li[aria-current]")].map(li => li.dataset.chapter), scrolled:p.scrollTop }; })()',
      )) as any;
      console.log("last step:", JSON.stringify(seen));
      expect(seen.scrolled).toBeGreaterThan(0);
      expect(seen.inView).toBe(true);
      expect(seen.current).toEqual(["trace-step-7"]);
      await page.evaluate(
        'document.querySelector("#pbody .trace-chapters [data-trace-jump=trace-step-6]").click()',
      );
      await sleep(150);
      expect(
        await page.evaluate(
          '[...document.querySelectorAll("#pbody .trace-chapters li[aria-current]")].map(li => li.dataset.chapter)',
        ),
      ).toEqual(["trace-step-6"]);
    });
  } finally {
    intercept = null;
  }
}, 60000);

// Owner 20 Dec: "!Chat tab" in a reply; a picture shows when its file exists, otherwise its words, never a "!" or a dead link.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
test("a picture in a reply shows when its file exists and as its words when it does not", async () => {
  intercept = async (r: any, u: string) => {
    if (u.includes("pic-real.png"))
      return r
        .respond(
          u.includes("/api/decisions/image")
            ? { status: 200, contentType: "image/png", body: PNG }
            : { status: 404, contentType: "text/plain", body: "missing" },
        )
        .then(() => true);
    if (u.includes("pic-missing.png"))
      return r
        .respond({ status: 404, contentType: "text/plain", body: "missing" })
        .then(() => true);
    if (r.method() !== "GET" || !/\/chats\/[^/?]+(\?|$)/.test(u)) return false;
    const res = await fetch(u, { headers: r.headers() });
    const d: any = await res.json().catch(() => null);
    if (d?.turns?.length) {
      const t = d.turns.at(-1);
      t.answer =
        "PROBE pictures\n\n![Real pic](.apetown/decision-images/pic-real.png)\n\n![Missing pic](docs/pic-missing.png)";
      t.error = undefined;
    }
    await r.respond({
      status: res.status,
      contentType: "application/json",
      body: JSON.stringify(d),
    });
    return true;
  };
  try {
    await withPage(false, async (page) => {
      await openMessages(page);
      await page.waitForFunction(
        '(() => { const log = document.getElementById("parallel-log"), img = log.querySelector("img.md-image"); return !!(img && img.complete && img.naturalWidth > 0 && log.querySelector(".md-image-alt")); })()',
        { timeout: 15000 },
      );
      const seen =
        (await page.evaluate(`(() => { const log = document.getElementById("parallel-log"), img = log.querySelector("img.md-image");
        return { real:img?.alt, src:img?.getAttribute("src"), words:[...log.querySelectorAll(".md-image-alt")].map(s => s.textContent),
          bang:/!\s*(Real|Missing) pic/.test(log.innerText), links:[...log.querySelectorAll("a")].filter(a => /(Real|Missing) pic/.test(a.textContent)).length }; })()`)) as any;
      console.log("pictures:", JSON.stringify(seen));
      expect(seen.real).toBe("Real pic");
      expect(seen.src).toContain("/api/decisions/image");
      expect(seen.words).toEqual(["Missing pic"]);
      expect(seen.bang).toBe(false);
      expect(seen.links).toBe(0);
    });
  } finally {
    intercept = null;
  }
}, 60000);

// Owner 20 Dec: a picture a tool returned shows in its step of turn details; a click shows it full size.
test("turn details shows a picture a tool returned and opens it full size", async () => {
  intercept = (r: any, u: string) => {
    if (!u.includes("/turns/")) return false;
    const src = "data:image/png;base64," + PNG.toString("base64");
    const steps = [
      {
        ms: 1000,
        responseText: "PROBE looked at the screenshot",
        tools: [
          {
            name: "view_image",
            title: "Look at shot.png",
            args: '{"path":"shot.png"}',
            out: "image shot.png (1 KB) attached",
            ms: 20,
            startedMs: 0,
            images: [{ src, name: "shot.png" }],
          },
        ],
      },
    ];
    const probe = {
      at: at(60),
      ms: 2000,
      model: "probe-model",
      inputMessage: "PROBE input",
      reply: "PROBE done",
      steps,
    };
    return r
      .respond({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ...probe, turn: probe }),
      })
      .then(() => true);
  };
  try {
    await withPage(false, async (page) => {
      await page.evaluate(
        'document.querySelector("#parallel-log button[data-chat-turn]").click()',
      );
      await page.waitForFunction(
        '(() => { const img = document.querySelector("#pbody .trace-image img"); return !!(img && img.complete && img.naturalWidth > 0); })()',
        { timeout: 15000 },
      );
      if (process.env.SHOT_DIR)
        await page.screenshot({
          path: process.env.SHOT_DIR + "/trace-image.png",
        });
      await page.evaluate(
        'document.querySelector("#pbody .trace-image").click()',
      );
      await sleep(150);
      const seen = (await page.evaluate(
        '(() => { const d = document.querySelector("dialog.image-full"), img = d && d.querySelector("img"); return { open:!!(d && d.open), alt:img ? img.alt : "", width:img ? img.naturalWidth : 0 }; })()',
      )) as any;
      console.log("full size:", JSON.stringify(seen));
      expect(seen).toEqual({ open: true, alt: "shot.png", width: 1 });
      await page.evaluate(
        'document.querySelector("dialog.image-full").click()',
      );
      await sleep(150);
      expect(
        await page.evaluate(
          '!document.querySelector("dialog.image-full") && !!document.querySelector("#pbody .trace-image")',
        ),
      ).toBe(true);
    });
  } finally {
    intercept = null;
  }
}, 60000);

// Owner 20 Dec: under a reply, the documents its turn changed and the requests it sent to other projects, each a link.
test("a reply lists the documents its turn changed and the requests it sent to other projects", async () => {
  const target = listed.find((p: any) => p.id !== PROJECT) || listed[0];
  const sent = "11111111-2222-4333-8444-555555555555";
  intercept = async (r: any, u: string) => {
    if (r.method() !== "GET" || !/\/chats\/[^/?]+(\?|$)/.test(u)) return false;
    const res = await fetch(u, { headers: r.headers() });
    const d: any = await res.json().catch(() => null);
    if (d?.turns?.length) {
      const t = d.turns.at(-1);
      d.busy = false;
      d.waiting = [];
      t.answer = "PROBE produced";
      t.error = undefined;
      t.produced = [
        {
          kind: "document",
          ref: "repo:" + DOC_PROJECT + "/" + DOC,
          name: DOC,
          change: "edited",
          from: "1111111",
          to: "2222222",
        },
        {
          kind: "message",
          project: target?.title,
          projectId: target?.id,
          turn: sent,
        },
      ];
    }
    await r.respond({
      status: res.status,
      contentType: "application/json",
      body: JSON.stringify(d),
    });
    return true;
  };
  try {
    await withPage(false, async (page) => {
      await page.waitForFunction(
        'document.querySelectorAll("#parallel-log .ex:last-child .turn-produced a").length === 2',
        { timeout: 15000 },
      );
      if (process.env.SHOT_DIR)
        await page.screenshot({
          path: process.env.SHOT_DIR + "/turn-produced.png",
        });
      const links = (await page.evaluate(
        '[...document.querySelectorAll("#parallel-log .ex:last-child .turn-produced a")].map(a => ({ text:a.innerText, href:a.getAttribute("href") }))',
      )) as any;
      console.log("produced:", JSON.stringify(links));
      expect(links[0].text).toContain(DOC);
      expect(links[1].text).toContain(String(target?.title));
      expect(links[1].href).toContain(
        "project=" + target?.id + "#turn-" + sent,
      );
      const here = await page.evaluate("location.href");
      await page.evaluate(
        'document.querySelector("#parallel-log .ex:last-child .turn-produced a[data-produced-doc]").click()',
      );
      await page.waitForFunction(
        '(() => { const d = document.querySelector("#pbody .reader-text"); return !!d && d.textContent.length > 20; })()',
        { timeout: 15000 },
      );
      await page.waitForSelector(
        "#pbody [data-doc-tab=read][aria-selected=true]",
      );
      const history = page.waitForRequest((r: { url(): string }) =>
        r.url().includes("/history?"),
      );
      await page.click("#pbody [data-doc-tab=history]");
      const params = new URL((await history).url()).searchParams;
      expect(params.get("from")).toBe("1111111");
      expect(params.get("to")).toBe("2222222");
      await page.evaluate(
        'document.querySelector("#parallel-log .ex:last-child .turn-produced a[data-produced-turn]").click()',
      );
      // The details open over this page; this made-up turn does not exist, and the window says so.
      await page.waitForFunction(
        'document.getElementById("pbody").textContent.includes("This request is no longer there.")',
        { timeout: 15000 },
      );
      expect(await page.evaluate("location.href")).toBe(here);
    });
  } finally {
    intercept = null;
  }
}, 60000);

// Owner 10 Dec: the workspace switcher's light pulses while an agent in that workspace is responding.
test("in the tree a workspace whose agent is responding has a pulsing light and an idle one has none", async () => {
  intercept = async (r: any, u: string) => {
    if (r.method() !== "GET" || new URL(u).pathname !== "/api/board/tree")
      return false;
    const d: any = await (await fetch(u)).json();
    const busy = "busy-bakery";
    d.workspaces.push({ ray: busy, name: busy, projects: [] });
    for (const w of d.workspaces) w.working = w.ray === busy || undefined;
    await r.respond({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(d),
    });
    return true;
  };
  try {
    await withPage(false, async (page) => {
      await page.waitForSelector(".tree-level-1 .dot.running", {
        timeout: 15000,
      });
      const rows = (await page.evaluate(() =>
        [...document.querySelectorAll(".tree-level-1")].map((row) => {
          const dot = row.querySelector(".dot");
          return {
            name: row.querySelector(".tree-name")?.textContent,
            light: dot ? getComputedStyle(dot).animationName : "",
          };
        }),
      )) as any[];
      console.log("tree lights:", JSON.stringify(rows));
      expect(rows.length).toBeGreaterThan(1);
      expect(rows.map((row) => row.light).filter(Boolean)).toEqual(["beat"]);
    });
  } finally {
    intercept = null;
  }
}, 60000);

// Owner 21 Dec: hovering "Sent to" under a reply shows the request that was sent, like a card's preview.
test("hovering a Sent to link under a reply shows the request that was sent", async () => {
  const target = listed.find((p: any) => p.id !== PROJECT) || listed[0];
  const request =
    "PROBE request: deploy the new theme to the server board and confirm the velenie page loads with it.";
  intercept = async (r: any, u: string) => {
    if (r.method() !== "GET" || !/\/chats\/[^/?]+(\?|$)/.test(u)) return false;
    const res = await fetch(u, { headers: r.headers() });
    const d: any = await res.json().catch(() => null);
    if (d?.turns?.length) {
      const t = d.turns.at(-1);
      d.busy = false;
      d.waiting = [];
      t.answer = "PROBE sent";
      t.error = undefined;
      t.produced = [
        {
          kind: "message",
          project: target?.title,
          projectId: target?.id,
          turn: "11111111-2222-4333-8444-555555555556",
          text: request,
        },
      ];
    }
    await r.respond({
      status: res.status,
      contentType: "application/json",
      body: JSON.stringify(d),
    });
    return true;
  };
  try {
    await withPage(false, async (page) => {
      await openMessages(page);
      const link =
        "#parallel-log .ex:last-child .turn-produced a[data-produced-text]";
      await page.waitForSelector(link, { timeout: 15000 });
      // A link that moves under a resting cursor opens nothing; the first real movement does.
      await page.mouse.move(700, 300);
      await page.$eval(link, (e: HTMLElement) => {
        e.style.cssText =
          "position:fixed;left:680px;top:280px;width:60px;height:40px;z-index:9999";
      });
      await new Promise((r) => setTimeout(r, 900));
      expect(await page.$("[data-sent-preview]")).toBeNull();
      await page.mouse.move(704, 302);
      await page.waitForSelector("[data-sent-preview]", { timeout: 5000 });
      await page.$eval(link, (e: HTMLElement) => e.removeAttribute("style"));
      await page.mouse.move(5, 5, { steps: 4 });
      await page.waitForFunction(
        '!document.querySelector("[data-sent-preview]")',
        { timeout: 5000 },
      );
      await page.hover(link);
      await page.waitForSelector("[data-sent-preview]", { timeout: 5000 });
      const shown = (await page.evaluate(
        'document.querySelector("[data-sent-preview]").innerText',
      )) as string;
      console.log("preview:", shown.slice(0, 120));
      expect(shown).toContain(request);
      if (process.env.SHOT_DIR)
        await page.screenshot({
          path: process.env.SHOT_DIR + "/sent-hover.png",
        });
    });
  } finally {
    intercept = null;
  }
}, 60000);

// Owner 22 Dec: a long badge tooltip stays while the cursor moves onto it, scrolls without moving the chat, then closes.
test("a long tooltip under a reply scrolls to its end, leaves the chat still and closes after the cursor leaves", async () => {
  const target = listed.find((p: any) => p.id !== PROJECT) || listed[0];
  const request = Array.from(
    { length: 150 },
    (_, i) => "PROBE line " + i + " of a long request",
  ).join("\n");
  intercept = async (r: any, u: string) => {
    if (r.method() !== "GET" || !/\/chats\/[^/?]+(\?|$)/.test(u)) return false;
    const res = await fetch(u, { headers: r.headers() });
    const d: any = await res.json().catch(() => null);
    if (d?.turns?.length) {
      const t = d.turns.at(-1);
      d.busy = false;
      d.waiting = [];
      t.answer = "PROBE sent";
      t.error = undefined;
      t.produced = [
        {
          kind: "message",
          project: target?.title,
          projectId: target?.id,
          turn: "11111111-2222-4333-8444-555555555557",
          text: request,
        },
      ];
    }
    await r.respond({
      status: res.status,
      contentType: "application/json",
      body: JSON.stringify(d),
    });
    return true;
  };
  try {
    await withPage(false, async (page) => {
      await openMessages(page);
      const link =
        "#parallel-log .ex:last-child .turn-produced a[data-produced-text]";
      await page.waitForSelector(link, { timeout: 15000 });
      await page.hover(link);
      await page.waitForSelector("[data-sent-preview]", { timeout: 5000 });
      const box = (await page.evaluate(
        '(() => { const r = document.querySelector("[data-sent-preview]").getBoundingClientRect(); return { x:r.x + r.width / 2, y:r.y + r.height / 2 }; })()',
      )) as any;
      await page.mouse.move(box.x, box.y, { steps: 8 });
      await new Promise((r) => setTimeout(r, 500));
      const before = (await page.evaluate(
        'document.querySelector("#parallel-log").scrollTop',
      )) as number;
      for (let i = 0; i < 40; i++) await page.mouse.wheel({ deltaY: 400 });
      await new Promise((r) => setTimeout(r, 300));
      const st = (await page.evaluate(
        '(() => { const b = document.querySelector("[data-sent-preview]"); return b ? { end:b.scrollTop + b.clientHeight >= b.scrollHeight - 2, top:b.scrollTop, log:document.querySelector("#parallel-log").scrollTop, inside:b.getBoundingClientRect().bottom <= innerHeight } : null; })()',
      )) as any;
      if (process.env.SHOT_DIR)
        await page.screenshot({
          path: process.env.SHOT_DIR + "/tooltip-end.png",
        });
      expect(st).not.toBeNull();
      expect(st.top).toBeGreaterThan(0);
      expect(st.end).toBe(true);
      expect(st.inside).toBe(true);
      expect(st.log).toBe(before);
      const at = (await page.evaluate(
        'document.querySelector("[data-sent-preview]").scrollTop',
      )) as number;
      await page.evaluate(
        '(() => { const l = document.querySelector("#parallel-log a[data-produced-text]"); l.replaceWith(l.cloneNode(true)); })()',
      );
      await new Promise((r) => setTimeout(r, 600));
      expect(
        await page.evaluate(
          'document.querySelector("[data-sent-preview]")?.scrollTop ?? -1',
        ),
      ).toBe(at);
      for (let i = 0; i < 60; i++) await page.mouse.wheel({ deltaY: -400 });
      await new Promise((r) => setTimeout(r, 300));
      expect(
        await page.evaluate(
          'document.querySelector("[data-sent-preview]").scrollTop',
        ),
      ).toBe(0);
      expect(
        await page.evaluate(
          'document.querySelector("#parallel-log").scrollTop',
        ),
      ).toBe(before);
      await page.mouse.move(5, 5, { steps: 4 });
      await page.waitForFunction(
        '!document.querySelector("[data-sent-preview]")',
        { timeout: 5000 },
      );
    });
  } finally {
    intercept = null;
  }
}, 60000);

// Owner 21 Dec: a Result file link under a reply (rays:<ws>/.apetown/results/<project>/<file>) opens the file in the
// document window with code colouring, never "outside what the board may open".
test("a Result file link under a reply opens that file with its code coloured", async () => {
  const api = "http://127.0.0.1:" + PORT + "/api/rays/" + RAY;
  const refOf = (id: string) =>
    "rays:" + RAY + "/.apetown/results/" + id + "/index.tsx";
  if (!listed.length) {
    console.log("skipped: no running board or no Chrome on this machine");
    return;
  }
  let ref = "";
  for (const p of listed)
    if (
      (await fetch(api + "/download?ref=" + encodeURIComponent(refOf(p.id))))
        .status !== 404
    ) {
      ref = refOf(p.id);
      break;
    }
  expect(ref).not.toBe("");
  const direct = await fetch(api + "/source?ref=" + encodeURIComponent(ref));
  const body: any = await direct.json();
  console.log("result source:", direct.status, ref);
  expect(direct.status).toBe(200);
  expect(String(body.text).length).toBeGreaterThan(20);
  intercept = async (r: any, u: string) => {
    if (r.method() !== "GET" || !/\/chats\/[^/?]+(\?|$)/.test(u)) return false;
    const res = await fetch(u, { headers: r.headers() });
    const d: any = await res.json().catch(() => null);
    if (d?.turns?.length) {
      const t = d.turns.at(-1);
      d.busy = false;
      d.waiting = [];
      t.answer = "PROBE result";
      t.error = undefined;
      t.produced = [{ kind: "document", ref, name: "index.tsx", result: true }];
    }
    await r.respond({
      status: res.status,
      contentType: "application/json",
      body: JSON.stringify(d),
    });
    return true;
  };
  try {
    await withPage(false, async (page) => {
      await page.waitForFunction(
        'document.querySelectorAll("#parallel-log .ex:last-child .turn-produced a[data-produced-doc]").length === 1',
        { timeout: 15000 },
      );
      expect(
        await page.evaluate(
          'document.querySelector("#parallel-log .ex:last-child .turn-produced a").innerText',
        ),
      ).toContain("Result");
      await page.evaluate(
        'document.querySelector("#parallel-log .ex:last-child .turn-produced a[data-produced-doc]").click()',
      );
      await page.waitForFunction(
        '!!document.querySelector("#pbody .board-document pre.source-lines [class^=hljs-]")',
        { timeout: 15000 },
      );
      const shown = (await page.evaluate(
        'document.querySelector("#pbody .board-document").innerText',
      )) as string;
      if (process.env.SHOT_DIR)
        await page.screenshot({
          path: process.env.SHOT_DIR + "/result-link.png",
        });
      expect(shown).not.toContain("outside what the board may open");
      expect(shown).toContain(
        String(body.text)
          .split("\n")
          .find((l: string) => l.trim().length > 8)!
          .trim(),
      );
    });
  } finally {
    intercept = null;
  }
}, 60000);

test("personal settings change the document font, text size and width", async () => {
  const apetown = readStyleFile(
    new URL("./apetown-theme.css", import.meta.url),
    "utf8",
  );
  await withPage(false, async (page) => {
    await page.evaluate(
      'document.getElementById("personal-sidebar-toggle").click()',
    );
    const text = await page.evaluate(
      'document.getElementById("personal-sidebar").textContent',
    );
    for (const word of [
      "Document font",
      "Document text size",
      "Document line spacing",
      "Document width",
    ])
      expect(text).toContain(word);
    await page.evaluate((css: string) => {
      const doc = document.createElement("article");
      doc.className = "board-document";
      doc.id = "probe-doc";
      doc.innerHTML = "<h1>Title</h1><p>Body text</p>";
      document.body.appendChild(doc);
      if (!document.getElementById("apetown-theme")) {
        const style = document.createElement("style");
        style.id = "apetown-theme";
        style.textContent = css;
        document.body.appendChild(style);
      }
    }, apetown);
    const pick = (name: string, value: string) =>
      page.evaluate(
        (n: string, v: string) => {
          const s: any = document.querySelector(
            '#personal-sidebar [data-ps="' + n + '"]',
          );
          s.value = v;
          s.dispatchEvent(new Event("change"));
        },
        name,
        value,
      );
    const read =
      '(() => { const d = document.getElementById("probe-doc"), s = getComputedStyle(d); return { family:s.fontFamily, heading:getComputedStyle(d.querySelector("h1")).fontFamily, size:parseFloat(s.fontSize), line:parseFloat(s.lineHeight) / parseFloat(s.fontSize), width:s.maxWidth }; })()';
    for (const kind of ["board-document", "reader-text"])
      for (const layout of ["not all", "all"]) {
        await page.evaluate((kind: string) => {
          document.getElementById("probe-doc")!.className = kind;
        }, kind);
        await page.evaluate((media: string) => {
          const style: any = document.getElementById("apetown-theme");
          style.media = media;
        }, layout);
        for (const name of ["font", "size", "line", "width"])
          await pick(name, "");
        const base = (await page.evaluate(read)) as any;
        await pick("font", "mono");
        await pick("size", "1.3");
        await pick("line", "1.9");
        await pick("width", "full");
        const mine = (await page.evaluate(read)) as any;
        console.log(
          kind +
            " settings, " +
            (layout === "all" ? "Apetown" : "other themes") +
            ":",
          JSON.stringify({ base, mine }),
        );
        expect(base.family).not.toContain("Menlo");
        expect(base.width).not.toBe("none");
        expect(mine.family).toContain("Menlo");
        expect(mine.heading).toContain("Menlo");
        expect(mine.size / base.size).toBeCloseTo(1.3, 1);
        expect(mine.line).toBeCloseTo(1.9, 1);
        expect(mine.width).toBe("none");
      }
  });
}, 120000);

import { builtins as themeBuiltins } from "./themes.ts";
function applyTheme(page: any, name: string) {
  return page.evaluate(
    (tokens: any) => {
      for (const k in tokens)
        document.documentElement.style.setProperty("--" + k, tokens[k]);
    },
    themeBuiltins.find((t) => t.name === name)!.tokens,
  );
}

test("the document window draws headings larger than the text around them and colours links", async () => {
  const apetown = readStyleFile(
    new URL("./apetown-theme.css", import.meta.url),
    "utf8",
  );
  await withPage(false, async (page) => {
    await applyTheme(page, "Dark");
    for (const layout of ["not all", "all"]) {
      const seen = (await page.evaluate(
        (css: string, media: string) => {
          let style: any = document.getElementById("apetown-theme");
          if (!style) {
            style = document.createElement("style");
            style.id = "apetown-theme";
            style.textContent = css;
            document.body.appendChild(style);
          }
          style.media = media;
          const card = document.createElement("div");
          card.className = "pcard";
          card.innerHTML =
            '<div class="board-document"><h1>One</h1><p>Body <a href="https://example.com">link</a></p><h2>Two</h2><h3>Three</h3><h4>Four</h4></div>';
          document.getElementById("pbody")!.appendChild(card);
          const look = (s: string) => getComputedStyle(card.querySelector(s)!);
          const px = (s: string) => parseFloat(look(s).fontSize);
          const out = {
            h1: px("h1"),
            h2: px("h2"),
            h3: px("h3"),
            h4: px("h4"),
            p: px("p"),
            heading: look("h1").color,
            sub: look("h3").color,
            link: look("a").color,
            body: look("p").color,
            gap: parseFloat(look("h2").marginTop),
          };
          card.remove();
          return out;
        },
        apetown,
        layout,
      )) as any;
      console.log(
        "document headings, " +
          (layout === "all" ? "Apetown" : "other themes") +
          ":",
        JSON.stringify(seen),
      );
      expect(seen.h1).toBeGreaterThan(seen.h2);
      expect(seen.h2).toBeGreaterThan(seen.h3);
      expect(seen.h3).toBeGreaterThan(seen.p);
      expect(seen.h4).toBeGreaterThanOrEqual(seen.p);
      expect(seen.sub).toBe(seen.heading);
      expect(seen.link).not.toBe(seen.body);
      expect(seen.gap).toBeGreaterThan(16);
    }
    if (process.env.SHOT_DIR && process.env.SHOT_DOC) {
      await page
        .goto(url + process.env.SHOT_DOC, {
          waitUntil: "networkidle2",
          timeout: 20000,
        })
        .catch(() => {});
      await applyTheme(page, "Dark");
      await page
        .waitForSelector("#pbody .board-document h2", { timeout: 15000 })
        .catch(() => {});
      await sleep(1500);
      const real = await page.evaluate(
        '(() => { const look = tag => { const el = document.querySelector("#pbody .board-document " + tag); if (!el) return null; const chain = []; for (let e = el; e && e.id !== "pbody"; e = e.parentElement) chain.push(e.tagName.toLowerCase() + (e.className ? "." + String(e.className).split(" ").join(".") : "")); const c = getComputedStyle(el); return { size:c.fontSize, top:c.marginTop, color:c.color, chain:chain.join(" < ") }; }; return { h1:look("h1"), h2:look("h2"), h3:look("h3"), p:look("p") }; })()',
      );
      console.log("real document:", JSON.stringify(real, null, 1));
      await page.screenshot({ path: process.env.SHOT_DIR + "/doc-after.png" });
    }
  });
}, 120000);

// Owner 17 Dec: on a slow connection a sent message appeared only after the board had answered twice.
test("a sent message is in the chat at once, before the board has answered", async () => {
  let posted = 0;
  intercept = async (r, u) => {
    if (!/\/chats\/[^/?]+$/.test(u)) return false;
    if (r.method() === "POST") {
      posted++;
      const id = JSON.parse(r.postData() || "{}").id;
      await sleep(4000);
      r.respond({
        status: 202,
        contentType: "application/json",
        body: JSON.stringify({ id }),
      });
      return true;
    }
    if (r.method() !== "GET") return false;
    const headers = { ...r.headers() };
    delete headers["if-none-match"];
    const res = await fetch(u, { headers });
    let body = await res.text();
    try {
      const d = JSON.parse(body);
      if (d && Array.isArray(d.turns)) {
        d.busy = false;
        delete d.preparing;
        body = JSON.stringify(d);
      }
    } catch {
      /* not the chat's JSON */
    }
    r.respond({ status: res.status, contentType: "application/json", body });
    return true;
  };
  try {
    await withPage(false, async (page) => {
      await page.waitForFunction(
        'document.getElementById("parallel-log").children.length > 0',
        { timeout: 15000 },
      );
      await page.evaluate(
        '(() => { const t = document.getElementById("chat-text"); t.value = "PROBE instant message"; t.dispatchEvent(new Event("input", { bubbles:true })); })()',
      );
      await page.waitForFunction(
        '!document.getElementById("chat-send").disabled',
        { timeout: 15000 },
      );
      await page.evaluate(
        'document.getElementById("chat-compose").requestSubmit()',
      );
      const began = Date.now();
      await page.waitForFunction(
        'document.getElementById("parallel-log").textContent.includes("PROBE instant message")',
        { timeout: 1500 },
      );
      console.log(
        "sent message shown after",
        Date.now() - began,
        "ms; board answered:",
        posted ? "not yet (held 4 s)" : "never asked",
      );
      expect(posted).toBe(1);
      await page.evaluate(
        '(() => { const t = document.getElementById("chat-text"); t.value = ""; t.dispatchEvent(new Event("input", { bubbles:true })); })()',
      );
    });
  } finally {
    intercept = null;
  }
}, 60000);

test("the workspace page lists every project with its last activity", async () => {
  await withPage(false, async (page) => {
    await page.evaluate(
      'document.querySelector(".workspace-home-link").click()',
    );
    await openOverview(page);
    await page.waitForSelector(".project-row", { timeout: 10000 });
    const cards = (await page.$$eval(".project-row", (nodes: any[]) =>
      nodes.map((n) => n.textContent),
    )) as string[];
    expect(cards.length).toBe(listed.length);
    expect(cards.some((text) => / ago|working now|just now/.test(text))).toBe(
      true,
    );
    if (process.env.APETOWN_SHOT) {
      await sleep(1500);
      await page.screenshot({ path: process.env.APETOWN_SHOT });
    }
  });
}, 60000);

// Owner 20 Dec: the owner can send while the agent works; the message shows as waiting and the reply goes on.
test("a message sent while the agent works shows as waiting and the box stays usable", async () => {
  let posted: any = null;
  intercept = async (r: any, u: string) => {
    if (r.method() !== "POST" || !/\/chats\/[^/?]+(\?|$)/.test(u)) return false;
    posted = JSON.parse(r.postData() || "{}");
    await r.respond({
      status: 202,
      contentType: "application/json",
      body: JSON.stringify({ id: posted.id, queued: true }),
    });
    return true;
  };
  try {
    await withPage(true, async (page) => {
      await page.waitForSelector("#parallel-log .ex:last-child .tstep", {
        timeout: 15000,
      });
      await page.evaluate(
        '(t => { t.value = "queued while working"; t.dispatchEvent(new Event("input", { bubbles:true })); })(document.getElementById("chat-text"))',
      );
      await sleep(300);
      expect(
        await page.evaluate('document.getElementById("chat-send").disabled'),
      ).toBe(false);
      await page.evaluate('document.getElementById("chat-send").click()');
      await page.waitForSelector("#parallel-log [data-waiting-turn]", {
        timeout: 8000,
      });
      await sleep(2500);
      const seen = (await page.evaluate(
        '(() => { const w = document.querySelector("#parallel-log [data-waiting-turn]"); return { text:w?.textContent || "", box:document.getElementById("chat-text").value, working:!!document.querySelector("#parallel-log .ex:not([data-waiting-turn]) .tstep") }; })()',
      )) as any;
      console.log("waiting:", JSON.stringify(seen));
      expect(seen.text).toContain("queued while working");
      expect(seen.text).toContain("queued");
      expect(seen.box).toBe("");
      expect(seen.working).toBe(true);
      expect(posted?.text).toBe("queued while working");
    });
  } finally {
    intercept = null;
  }
}, 60000);

test("the document window's Download .md saves the document's Markdown file exactly as stored, under its own name", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "apetown-md-download-"));
  try {
    await withPage(false, async (page, browser) => {
      if (DOC_PROJECT !== PROJECT) {
        await page.goto(base + "?project=" + encodeURIComponent(DOC_PROJECT), {
          waitUntil: "domcontentloaded",
        });
        await page.waitForSelector("#parallel-log .ex, #parallel-log p", {
          timeout: 20000,
        });
        await sleep(1500);
      }
      const repo = listed.find((item) => item.id === DOC_PROJECT)?.repository,
        name = DOC.split("/").at(-1)!;
      await page.evaluate(
        '(() => { const a = document.createElement("a"); a.setAttribute("href", ' +
          JSON.stringify(DOC) +
          '); document.getElementById("parallel-log").prepend(a); a.click(); })()',
      );
      await page.waitForSelector("[data-download=md]", { timeout: 15000 });
      // Reachable from every tab: it sits in the window's action row, beside Download PDF.
      await page.click("[data-doc-tab=history]");
      const link = await page.$eval(
        "[data-download=md]",
        (a: HTMLAnchorElement) => ({
          text: a.textContent,
          visible: a.offsetParent !== null,
          pdfBeside: a.nextElementSibling?.getAttribute("data-download"),
        }),
      );
      expect(link).toEqual({
        text: "Download .md",
        visible: true,
        pdfBeside: "pdf",
      });
      const cdp = await browser.target().createCDPSession();
      await cdp.send("Browser.setDownloadBehavior", {
        behavior: "allow",
        downloadPath: dir,
      });
      await page.click("[data-download=md]");
      for (let i = 0; i < 50 && !readdirSync(dir).includes(name); i++)
        await sleep(200);
      console.log("downloaded:", readdirSync(dir).join(", "));
      expect(readdirSync(dir)).toContain(name);
      expect(
        readFileSync(path.join(dir, name)).equals(
          readFileSync(repo + "/" + DOC),
        ),
      ).toBe(true);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 60000);

test("the folder path opens a file explorer of that repository", async () => {
  await withPage(false, async (page) => {
    const folder = await page.evaluate(
      'document.getElementById("workspace-location").textContent',
    );
    await page.evaluate(
      'document.getElementById("workspace-location").click()',
    );
    await page.waitForFunction(
      '!!document.getElementById("file-explorer-dialog")?.open',
      { timeout: 10000 },
    );
    expect(
      await page.evaluate(
        'document.querySelector("#file-explorer-dialog .fx-title").textContent',
      ),
    ).toBe(folder);
    await page.waitForSelector(
      "#file-explorer-dialog [data-fx-dir], #file-explorer-dialog [data-fx-file]",
      { timeout: 15000 },
    );
    const top: string[] = await page.evaluate(
      'Array.from(document.querySelectorAll("#file-explorer-dialog .fx-name"), e => e.textContent)',
    );
    expect(top.filter((n) => n === ".git" || n === "node_modules")).toEqual([]);
    const rank = (d: string) => {
      const i = ["board", "src", "lib"].indexOf(d);
      return i < 0 ? 9 : i;
    };
    const dirs: string[] = (
      (await page.evaluate(
        'Array.from(document.querySelectorAll("#file-explorer-dialog [data-fx-dir]"), e => e.dataset.fxDir)',
      )) as string[]
    ).sort((a, b) => rank(a) - rank(b));
    const row = (d: string) =>
      'Array.from(document.querySelectorAll("#file-explorer-dialog [data-fx-dir]")).find(e => e.dataset.fxDir === ' +
      JSON.stringify(d) +
      ")";
    let file = "";
    for (const dir of dirs.slice(0, 8)) {
      await page.evaluate(row(dir) + ".click()");
      await page.waitForFunction(
        "(() => { const r = " +
          row(dir) +
          '; return r?.getAttribute("aria-expanded") === "true" && !r.parentElement.querySelector(".fx-loading"); })()',
        { timeout: 15000 },
      );
      file = await page.evaluate(
        'Array.from(document.querySelectorAll("#file-explorer-dialog [data-fx-file]"), e => e.dataset.fxFile).find(f => f.startsWith(' +
          JSON.stringify(dir + "/") +
          ') && /\\.(tsx?|js|json)$/.test(f)) || ""',
      );
      if (file) break;
    }
    expect(file).not.toBe("");
    await page.evaluate(
      'Array.from(document.querySelectorAll("#file-explorer-dialog [data-fx-file]")).find(e => e.dataset.fxFile === ' +
        JSON.stringify(file) +
        ").click()",
    );
    await page.waitForFunction(
      '!!document.querySelector("#file-explorer-dialog .fx-code .fx-line [class^=hljs-]")',
      { timeout: 15000 },
    );
    expect(
      await page.evaluate(
        'document.querySelector("#file-explorer-dialog .fx-file-path").textContent',
      ),
    ).toBe(file);
    expect(
      await page.evaluate(
        'document.querySelector("#file-explorer-dialog .fx-line").dataset.n',
      ),
    ).toBe("1");
    if (process.env.SHOT_DIR)
      await page.screenshot({
        path: process.env.SHOT_DIR + "/file-explorer.png",
      });
    await page.mouse.click(8, 8);
    await page.waitForFunction(
      '!document.getElementById("file-explorer-dialog").open',
      { timeout: 5000 },
    );
    // On the workspace view the path is the workspace folder, and it opens that folder's explorer.
    await page.evaluate(
      'document.querySelector(".workspace-home-link").click()',
    );
    await page.waitForFunction(
      'document.body.classList.contains("workspace-view")',
      { timeout: 10000 },
    );
    await page.waitForFunction(
      'document.getElementById("workspace-location").textContent !== ' +
        JSON.stringify(folder),
      { timeout: 10000 },
    );
    const wsFolder = await page.evaluate(
      'document.getElementById("workspace-location").textContent',
    );
    await page.evaluate(
      'document.getElementById("workspace-location").click()',
    );
    await page.waitForFunction(
      '!!document.getElementById("file-explorer-dialog")?.open && document.querySelector("#file-explorer-dialog .fx-title").textContent === ' +
        JSON.stringify(wsFolder),
      { timeout: 10000 },
    );
    await page.waitForSelector(
      "#file-explorer-dialog [data-fx-dir], #file-explorer-dialog [data-fx-file]",
      { timeout: 15000 },
    );
    expect(
      await page.evaluate(
        'Array.from(document.querySelectorAll("#file-explorer-dialog .fx-name"), e => e.textContent).includes(".git")',
      ),
    ).toBe(false);
  });
}, 120000);
