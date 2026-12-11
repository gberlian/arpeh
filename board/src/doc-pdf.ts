import { findChrome } from "./check-lib.ts";

/** Owner 11 Dec: documents stay Markdown; the PDF is printed from the rendered page on request, never stored. */
export async function documentPdf(input: string | { html: string }): Promise<Uint8Array> {
  const puppeteer = (await import("puppeteer-core")).default;
  const browser = await puppeteer.launch({ executablePath: findChrome(), headless: true, args: ["--no-first-run", "--no-default-browser-check", "--disable-gpu"] });
  try {
    const page = await browser.newPage();
    if (typeof input === "string") await page.goto(input, { waitUntil: "networkidle2", timeout: 25_000 });
    else {
      // Never let a teammate's print job fetch as the owner from loopback (or from the host's network).
      await page.setJavaScriptEnabled(false);
      await page.setRequestInterception(true);
      page.on("request", request => void request.abort());
      await page.setContent(input.html, { waitUntil: "load", timeout: 25_000 });
    }
    return await page.pdf({ format: "A4", printBackground: true, margin: { top: "16mm", bottom: "16mm", left: "14mm", right: "14mm" } });
  } finally { await browser.close().catch(() => {}); }
}
