// Owner 21 Dec: other open pages of a workspace take up a theme change without a reload.
import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { injectTheme, themeFor } from "./themes.ts";

const CHROME = process.env.HARNESS_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

test("an open page of a workspace takes up the theme someone else chose there, without a reload", async () => {
  if (!existsSync(CHROME)) { console.log("skipped: no Chrome on this machine"); return; }
  const dir = mkdtempSync(path.join(tmpdir(), "arpeh-theme-follow-"));
  const state = themeFor(dir, dir);
  let shared = state.active;
  const html = injectTheme("<html><head></head><body><p>velenie</p></body></html>", state, true, false, "velenie");
  const puppeteer = (await import("puppeteer-core")).default;
  const browser = await puppeteer.launch({ executablePath:CHROME, headless:true, args:["--no-sandbox"] });
  try {
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on("request", (r: any) => {
      const u = new URL(r.url());
      if (u.pathname === "/board/p/velenie") return r.respond({ status:200, contentType:"text/html", body:html });
      if (u.pathname === "/api/rays/velenie/theme") return r.respond({ status:200, contentType:"application/json", body:JSON.stringify({ ...state, active:shared }) });
      return r.respond({ status:404, body:"" });
    });
    await page.goto("http://board.test/board/p/velenie");
    const before = await page.evaluate("document.documentElement.dataset.boardTheme");
    expect(before).toBe(state.active);
    // Someone else in velenie picks Light; this page, never reloaded, follows.
    shared = state.active === "Light" ? "Dark" : "Light";
    const started = Date.now();
    await page.waitForFunction("document.documentElement.dataset.boardTheme === " + JSON.stringify(shared), { timeout:12000 });
    console.log("open page went from", before, "to", shared, "in", Math.round((Date.now() - started) / 100) / 10, "s without a reload");
  } finally { await browser.close(); rmSync(dir, { recursive: true, force: true }); }
}, 30000);
