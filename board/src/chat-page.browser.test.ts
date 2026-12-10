/** Owner 10 Dec: the chat behaviours the owner sees, checked in a real browser. The page is this checkout's, its data
 * comes from the running board (skipped when no board or no Chrome is on this machine). Nothing is sent or saved. */
import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { projectPage } from "./projects-page.ts";

const PORT = process.env.APETOWN_BOARD_PORT || "5197", RAY = process.env.APETOWN_BOARD_WORKSPACE || "arpeh";
const url = "http://127.0.0.1:" + PORT + "/board/p/" + RAY;
const CHROME = process.env.HARNESS_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const at = (s: number) => new Date(Date.now() - s * 1000).toISOString();
const FAKE_EVENTS = [
  { kind:"say", id:"say:0", step:0, at:at(50), text:"PROBE comment before step one" },
  { kind:"start", id:"p1", step:0, at:at(49), name:"run", title:"Probe tool one", input:{ command:"echo probe-secret-output" } },
  { kind:"end", id:"p1", at:at(48), durationMs:900, output:"probe-secret-output", size:19 },
  { kind:"start", id:"p2", step:0, at:at(49), name:"run", title:"Probe tool two", input:{ command:"echo probe-secret-output" } },
  { kind:"end", id:"p2", at:at(47), durationMs:1900, output:"probe-secret-output", size:19 },
  { kind:"say", id:"say:1", step:1, at:at(40), text:"PROBE comment before step two" },
  { kind:"start", id:"p3", step:1, at:at(39), name:"run", title:"Probe tool three", input:{ command:"echo probe-secret-output" } },
  { kind:"end", id:"p3", at:at(38), durationMs:700, output:"probe-secret-output", size:19 },
];

/** Opens the board page in headless Chrome; with `running`, the open chat looks like a turn in progress. */
async function withPage(running: boolean, work: (page: any, browser: any, reopen: () => Promise<void>) => Promise<void>) {
  const live = await fetch(url, { signal:AbortSignal.timeout(4000) }).then(r => r.ok ? r.text() : "", () => "");
  if (!live || !existsSync(CHROME)) { console.log("skipped: no running board or no Chrome on this machine"); return; }
  const token = JSON.parse(/let DECISION_TOKEN = ("[^"]*")/.exec(live)?.[1] || '""');
  const puppeteer = (await import("puppeteer-core")).default;
  const browser = await puppeteer.launch({ executablePath:CHROME, headless:true, args:["--no-sandbox"] });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width:1400, height:1000 });
    await page.setRequestInterception(true);
    page.on("request", async (r: any) => {
      try {
        const u = r.url().split("#")[0];
        if (r.isNavigationRequest() && u.split("?")[0] === url) return r.respond({ status:200, contentType:"text/html; charset=utf-8", body:projectPage(RAY, token) });
        if (r.method() !== "GET" && r.method() !== "HEAD" && !/\/(source|doc|turns)\b/.test(u) && !(/\/context$/.test(u) && (r.postData() || "{}") === "{}") && !u.includes("token")) return r.respond({ status:400, contentType:"application/json", body:'{"error":"test: nothing is sent"}' });
        if (running && r.method() === "GET" && /\/chats\/[^/?]+(\?|$)/.test(u)) {
          const res = await fetch(u, { headers:r.headers() });
          let body = await res.text();
          try {
            const d = JSON.parse(body);
            if (d && Array.isArray(d.turns) && d.turns.length) {
              const t = d.turns.at(-1);
              d.busy = true; delete d.preparing; t.events = FAKE_EVENTS; t.answer = undefined; t.error = undefined;
              t.live = { model:{ tail:"PROBE written so far", thinking:2300, chars:20 } };
              body = JSON.stringify(d);
            }
          } catch { /* not the chat's JSON */ }
          return r.respond({ status:res.status, contentType:res.headers.get("content-type") || "application/json", body });
        }
        r.continue();
      } catch { try { r.continue(); } catch {} }
    });
    const reopen = async () => { await page.goto(url, { waitUntil:"domcontentloaded" }); await page.waitForSelector("#chat-text", { timeout:20000 }); await page.waitForSelector("#parallel-log .ex, #parallel-log p", { timeout:20000 }); await sleep(1500); };
    await reopen();
    await work(page, browser, reopen);
  } finally { await browser.close(); }
}

test("an unsent message is still in the message box after leaving the page and coming back, and gone once emptied", async () => {
  await withPage(false, async (page, _browser, reopen) => {
    await page.focus("#chat-text");
    await page.keyboard.type("unsent probe message");
    await sleep(300);
    await reopen();
    expect(await page.evaluate('document.getElementById("chat-text").value')).toBe("unsent probe message");
    await page.evaluate('(() => { const t = document.getElementById("chat-text"); t.value = ""; t.dispatchEvent(new Event("input", { bubbles:true })); })()');
    await reopen();
    expect(await page.evaluate('document.getElementById("chat-text").value')).toBe("");
  });
}, 60000);

test("a document link in a chat reply opens the document window, not a new tab", async () => {
  await withPage(false, async (page, browser) => {
    const tabs = (await browser.pages()).length;
    await page.evaluate('(() => { const a = document.createElement("a"); a.id = "probe-doc-link"; a.setAttribute("href", "docs/onboarding.md"); a.target = "_blank"; a.textContent = "docs/onboarding.md"; document.getElementById("parallel-log").prepend(a); a.click(); })()');
    await page.waitForFunction('!document.getElementById("panel").hidden && (document.querySelector("#pbody .board-document")?.textContent || "").length > 40', { timeout:15000 });
    expect((await browser.pages()).length).toBe(tabs);
    expect(await page.evaluate('document.querySelector("#pbody .board-document").textContent')).toContain("onboarding");
  });
}, 60000);

test("a running turn shows a tree of steps: the agent's comment, then one row per tool, no output inline, a row opens its details", async () => {
  await withPage(true, async (page) => {
    await page.waitForSelector("#parallel-log .ex:last-child .tstep", { timeout:15000 });
    const seen = await page.evaluate('(() => { const turn = document.querySelector("#parallel-log .ex:last-child"); const steps = [...turn.querySelectorAll(".tstep")]; return { steps:steps.map(s => ({ say:s.querySelector(".tsay")?.textContent, rows:s.querySelectorAll(".trow").length })), text:turn.querySelector(".tool-activity").textContent }; })()') as any;
    expect(seen.steps).toEqual([{ say:"PROBE comment before step one", rows:2 }, { say:"PROBE comment before step two", rows:1 }]);
    expect(seen.text).toContain("Probe tool two");
    expect(seen.text).not.toContain("probe-secret-output");
    await page.evaluate('document.querySelector("#parallel-log .ex:last-child .trow").click()');
    await page.waitForFunction('!document.getElementById("panel").hidden', { timeout:8000 });
    expect(await page.evaluate('document.getElementById("pbody").textContent')).toContain("probe-secret-output");
  });
}, 60000);

test("while the model thinks, the status line shows growing progress and opens what it has written so far", async () => {
  await withPage(true, async (page) => {
    await page.waitForSelector("#sidebar-agent-state [data-live-model]", { timeout:15000 });
    expect(await page.evaluate('document.getElementById("sidebar-agent-state").textContent')).toMatch(/Thinking · .* · thought 2\.3k tokens · wrote 20 characters/);
    await page.evaluate('document.querySelector("[data-live-model]").click()');
    await page.waitForFunction('!document.getElementById("panel").hidden', { timeout:8000 });
    expect(await page.evaluate('document.getElementById("pbody").textContent')).toContain("PROBE written so far");
  });
}, 60000);

test("the turn details, context and subscription usage windows open with their content and their switches work", async () => {
  await withPage(false, async (page) => {
    await page.evaluate('document.querySelector("#parallel-log button[data-chat-turn]").click()');
    await page.waitForFunction('!!document.querySelector("#pbody .pcard.trace #copy-ref")', { timeout:15000 });
    const trace = await page.evaluate('(() => { const b = document.getElementById("pbody"); const sw = b.querySelector("[data-trace-switch]"); const raw = b.querySelector("[data-trace-raw]"); const before = raw ? raw.hidden : null; if (sw) sw.click(); return { title:b.querySelector("h2").textContent, input:!!b.querySelector(".trace-payload"), before, after:raw ? raw.hidden : null }; })()') as any;
    expect(trace.title).toBe("Turn details");
    expect(trace.input).toBe(true);
    if (trace.before !== null) { expect(trace.before).toBe(true); expect(trace.after).toBe(false); }
    await page.evaluate('document.getElementById("parallel-context").click()');
    await page.waitForFunction('(document.querySelector("#pbody [data-context-rendered]")?.textContent || "").length > 100', { timeout:20000 });
    const context = await page.evaluate('(() => { const b = document.getElementById("pbody"); const tab = b.querySelector("[data-request-tab=tools]"); if (!tab) return null; tab.click(); return { tools:b.querySelector("[data-request-part=tools]").hidden, context:b.querySelector("[data-request-part=context]").hidden, defs:b.querySelectorAll(".tool-defs details").length, area:b.querySelector("textarea[name=context]").value.length }; })()') as any;
    if (context) { expect(context.tools).toBe(false); expect(context.context).toBe(true); expect(context.defs).toBeGreaterThan(5); expect(context.area).toBeGreaterThan(100); }
    const quota = await page.evaluate('(() => { const q = document.getElementById("subscription-quota"); if (!q || q.hidden) return false; q.click(); return true; })()');
    if (quota) {
      await page.waitForFunction('!!document.querySelector("#pbody .pcard.usage [data-quota-refresh]")', { timeout:20000 });
      expect(await page.evaluate('document.getElementById("pbody").textContent')).toContain("% used");
    }
    console.log("windows:", JSON.stringify({ trace, context, quota }));
  });
}, 90000);

test("the requirement board draws its lanes and cards, and a card opens its window with the check and its output", async () => {
  await withPage(false, async (page, _browser, reopen) => {
    const errors: string[] = [];
    page.on("pageerror", (e: any) => errors.push(String(e?.message || e)));
    await reopen();
    await page.waitForSelector(".board-task-card", { timeout:15000 });
    const board = await page.evaluate(() => ({
      cards:document.querySelectorAll(".board-task-card").length,
      lanes:[...document.querySelectorAll(".task-lane h3, .task-inbox > .task-heading h3")].map(x => x.textContent),
      tabs:document.querySelectorAll("[data-board-project]").length,
      title:document.querySelector(".delivery-heading h1")?.textContent || "",
      preview:!!document.querySelector(".delivery-preview"),
      menu:document.querySelectorAll("#pick-menu a").length,
    }));
    await page.click(".task-lane.passing .board-task-card .task-card-title");
    await page.waitForSelector(".task-detail [data-run-output] .check-log", { timeout:8000 });
    const detail = await page.evaluate(() => ({
      title:document.querySelector(".task-detail h2")?.textContent || "",
      state:document.querySelector(".task-detail .task-result strong")?.textContent || "",
      coloured:document.querySelectorAll('.task-detail [data-scroll-key="task-script"].hl span[class^="hljs-"]').length,
      output:(document.querySelector(".task-detail [data-run-output] .check-log")?.textContent || "").length,
      runs:document.querySelectorAll(".task-detail [data-run-index]").length,
    }));
    console.log("board:", JSON.stringify(board), "card window:", JSON.stringify(detail), "errors:", JSON.stringify(errors.slice(0, 4)));
    expect(errors).toEqual([]);
    expect(board.cards).toBeGreaterThan(5);
    expect(board.lanes).toEqual(["Inbox", "Failing", "Passing"]);
    expect(board.tabs).toBeGreaterThan(0);
    expect(board.title.length).toBeGreaterThan(0);
    expect(board.preview).toBe(true);
    expect(detail.title.length).toBeGreaterThan(10);
    expect(detail.state).toBe("Passing");
    expect(detail.coloured).toBeGreaterThan(0);
    expect(detail.output).toBeGreaterThan(0);
  });
}, 60000);
