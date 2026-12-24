/** Owner 22 Dec: pictures and pages a document embeds show in its Read tab and its PDF, and an embedded document's title
 * shows once. Runs the board's own document routes on a throwaway workspace in headless Chrome. */
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { findChrome } from "./check-lib.ts";
import { handleDocSources } from "./doc-embeds.ts";

test("a document's Read tab and PDF load its pictures, show an embedded document's title once and an embedded page itself", async () => {
  const puppeteer = (await import("puppeteer-core")).default;
  const browser = await puppeteer.launch({ executablePath: findChrome(), headless: true, args: ["--no-sandbox"] });
  const rays = mkdtempSync(path.join(os.tmpdir(), "book-pictures-"));
  let port = 0;
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: async req => (await handleDocSources(req, { rays }, ["ws"], false, port)) ?? new Response("not found", { status: 404 }) });
  port = server.port!;
  try {
    const page = await browser.newPage();
    const picture = async (type: string, colour: string) => Buffer.from(await page.evaluate((t: string, colour: string) => {
      const c = document.createElement("canvas"); c.width = 40; c.height = 30;
      const x = c.getContext("2d")!; x.fillStyle = colour; x.fillRect(0, 0, 40, 30);
      return c.toDataURL(t).split(",")[1]!;
    }, type, colour), "base64");
    const docs = path.join(rays, "ws", "docs");
    mkdirSync(path.join(docs, "sub"), { recursive: true }); mkdirSync(path.join(docs, "site"), { recursive: true });
    writeFileSync(path.join(docs, "photo.jpg"), await picture("image/jpeg", "#c33"));
    writeFileSync(path.join(docs, "pic.png"), await picture("image/png", "#3c3"));
    writeFileSync(path.join(docs, "sub", "inner.png"), await picture("image/png", "#33c"));
    writeFileSync(path.join(docs, "site", "slide.png"), await picture("image/png", "#cc3"));
    writeFileSync(path.join(docs, "site", "index.html"), '<!doctype html>\n<html><body style="margin:0"><img id=slide src="slide.png" style="width:100%"></body></html>\n');
    writeFileSync(path.join(docs, "part.md"), "# Part title\n\nPart text.\n\n![Inner](sub/inner.png)\n");
    writeFileSync(path.join(docs, "main.md"), "# Main\n\n![[photo.jpg]]\n\n![A picture](pic.png)\n\n![[part.md]]\n\n![[site/index.html]]\n\n![[site/index.html#L1-L1]]\n");
    const book = "http://127.0.0.1:" + port + "/api/rays/ws/book?ref=" + encodeURIComponent("rays:ws/docs/main.md");
    const lines: string[] = [];
    for (const print of [false, true]) {
      if (print) await page.goto(book + "&print=1", { waitUntil: "networkidle0" });
      else {
        const { html } = await (await fetch(book)).json() as { html: string };
        await page.goto("http://127.0.0.1:" + port + "/");
        await page.evaluate((body: string) => { document.body.innerHTML = body; }, html);
        await page.waitForNetworkIdle();
      }
      const seen = await page.evaluate(() => ({
        pictures: [...document.images].map(i => i.complete ? i.naturalWidth : 0),
        raw: document.body.textContent!.includes("![["),
        titles: [...document.querySelectorAll(".book-embed header, .book-embed h1, .reader-embed summary > span, .reader-embed h1")].filter(e => e.textContent === "Part title").length,
        code: [...document.querySelectorAll(".book-embed pre, .reader-embed pre")].some(p => p.textContent!.includes("<!doctype html>")),
      }));
      const frame = page.frames().find(f => f.url().includes("/page/"));
      const slide = frame ? await frame.waitForFunction(() => (document.getElementById("slide") as HTMLImageElement | null)?.naturalWidth || 0, { timeout: 8000 }).then(h => h.jsonValue() as Promise<number>, () => 0) : -1;
      lines.push((print ? "PDF page" : "Read tab") + ": pictures " + seen.pictures.join(", ") + " px wide, embedded page's picture " + slide + " px, 'Part title' shown " + seen.titles + "×, page code " + (seen.code ? "shown" : "missing"));
      expect(seen.pictures).toEqual([40, 40, 40]);
      expect(slide).toBe(40);
      expect(seen.titles).toBe(1);
      expect(seen.code).toBe(true);
      expect(seen.raw).toBe(false);
    }
    const pdf = Buffer.from(await (await fetch("http://127.0.0.1:" + port + "/api/rays/ws/pdf?ref=" + encodeURIComponent("rays:ws/docs/main.md"))).arrayBuffer()).toString("latin1");
    const images = (pdf.match(/\/Subtype\s*\/Image/g) || []).length;
    lines.push("PDF file: " + images + " pictures");
    console.log(lines.join("\n"));
    expect(images).toBeGreaterThanOrEqual(4);
  } finally {
    server.stop(true);
    await browser.close().catch(() => {});
    rmSync(rays, { recursive: true, force: true });
  }
}, 40_000);
