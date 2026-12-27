/** Owner 24 Dec: the document window reads a document in one Read tab. Opens real documents on a disposable board in
 * Chrome that reaches no other host, so the reading font must come from the board itself. */
import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Page } from "puppeteer-core";
import { withTeam } from "./shared-chat-fixture.ts";

const filler = (name: string) =>
  Array.from(
    { length: 8 },
    (_, i) =>
      `Paragraph ${i + 1} of ${name}. ` +
      "Every page of the document is already in the window, so the next one shows at once. ".repeat(
        3,
      ),
  ).join("\n\n");
const GUIDE = `# Guide

A short start.

![A picture](pic.svg)

## First

${filler("First")}

## Embeds

Two lines, one under the other:
![[part.md]]
![[part.md#Small part]]

${filler("Embeds")}

### Detail

${filler("Detail")}

## Links

[Other document](other.md) and [back to First](#first)

${filler("Links")}

## Last

${filler("Last")}
`;

async function withGuide(work: (page: Page) => Promise<void>) {
  await withTeam(async ({ browser, owner, dir }) => {
    const docs = path.join(dir, "workspaces", "team", "docs");
    mkdirSync(docs, { recursive: true });
    writeFileSync(
      path.join(docs, "pic.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="#3a8"/></svg>',
    );
    writeFileSync(
      path.join(docs, "part.md"),
      "# Whole part\n\nPart text.\n\n![Inner](pic.svg)\n\n## Small part\n\nSmall text.\n",
    );
    writeFileSync(path.join(docs, "other.md"), "# Other\n\nOther text.\n");
    writeFileSync(path.join(docs, "guide.md"), GUIDE);
    const page = await browser.newPage();
    page.on("pageerror", (error) =>
      console.error(
        "Browser error:",
        error instanceof Error ? error.message : error,
      ),
    );
    await page.setViewport({ width: 1440, height: 900 });
    await page.goto(
      owner +
        "/board/p/team?doc=" +
        encodeURIComponent("rays:team/docs/guide.md"),
      { waitUntil: "domcontentloaded" },
    );
    await page.waitForSelector(".document-reader .reader-page", {
      timeout: 15_000,
    });
    await work(page);
  });
}
const look = (page: Page) =>
  page.evaluate(() => {
    const pages = [...document.querySelectorAll(".reader-page")],
      place = document.querySelector("[data-reader=place]")?.textContent;
    return {
      shown: pages.filter(
        (page) => !page.hasAttribute("hidden") && page.getClientRects().length,
      ).length,
      title:
        pages[parseInt(place ?? "1") - 1]?.querySelector("h1,h2")?.textContent,
      place,
      marked: document.querySelector(".reader-nav a[aria-current]")?.lastChild
        ?.textContent,
    };
  });
const jump = (page: Page, name: string) =>
  page.evaluate((name) => {
    const link = [
      ...document.querySelectorAll<HTMLElement>(".reader-nav a"),
    ].find((a) => a.lastChild?.textContent === name);
    if (!link) throw Error("not in the list: " + name);
    link.click();
  }, name);
/** How far below the top of the reading area a heading of the page in view is. */
const below = (page: Page, name: string) =>
  page.evaluate((name) => {
    const heading = [
      ...document.querySelectorAll(".reader-page:not([hidden]) :is(h1,h2,h3)"),
    ].find((e) => e.textContent === name);
    return heading
      ? Math.round(
          heading.getBoundingClientRect().top -
            document.querySelector(".reader-scroll")!.getBoundingClientRect()
              .top,
        )
      : -1;
  }, name);
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR)
    await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` });
};
const embeds = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLDetailsElement>(".reader-embed")].map(
      (e) => ({
        name: e.querySelector("summary > span")!.textContent!,
        open: e.open,
        border: getComputedStyle(e).borderTopStyle,
        scroll: getComputedStyle(e.querySelector(".reader-embed-body")!)
          .overflowY,
        text: e.querySelector(".reader-embed-body")!.textContent!.trim(),
      }),
    ),
  );
const clickEmbed = (page: Page, at: number, part: string) =>
  page.evaluate(
    (at, part) =>
      document
        .querySelectorAll(".reader-embed")
        [at]!.querySelector<HTMLElement>("summary > " + part)!
        .click(),
    at,
    part,
  );

test("one Read tab turns pages at once, lists pages and headings, uses the reading font and shows embeds and pictures", async () => {
  await withGuide(async (page) => {
    expect(
      await page.$$eval("[data-doc-tab]", (tabs) =>
        tabs.map((tab) => tab.textContent),
      ),
    ).toEqual(["Read", "History", "Markdown source"]);
    expect(
      await page.$$eval("[data-download]", (links) =>
        links.map((link) => link.textContent),
      ),
    ).toEqual(["Download .md", "Download PDF"]);
    expect(
      await page.$$eval(".reader-nav a", (links) =>
        links.map((link) => link.textContent),
      ),
    ).toEqual([
      "1Guide",
      "First",
      "2Embeds",
      "Whole part",
      "Detail",
      "3Links",
      "4Last",
    ]);
    const seen = await page.evaluate(async () => {
      await document.fonts.ready;
      const size = (s: string) =>
        parseFloat(
          getComputedStyle(document.querySelector(".reader-page " + s)!)
            .fontSize,
        );
      return {
        pictures: [
          ...document.querySelectorAll<HTMLImageElement>(".reader-text img"),
        ].map((i) => i.naturalWidth),
        raw: document
          .querySelector(".reader-text")!
          .textContent!.includes("![["),
        sizes: ["h1", "h2", "h3", "p"].map(size),
        family: getComputedStyle(document.querySelector(".reader-text")!)
          .fontFamily,
        loaded: [...document.fonts].some(
          (f) => f.family.includes("Source Serif 4") && f.status === "loaded",
        ),
      };
    });
    console.log("reading", JSON.stringify(seen));
    expect(seen.pictures).toEqual([40, 40]);
    expect(seen.raw).toBe(false);
    expect(seen.loaded).toBe(true);
    expect(seen.family).toContain("Source Serif 4");
    for (let i = 1; i < 4; i++)
      expect(seen.sizes[i - 1]!).toBeGreaterThan(seen.sizes[i]!);
    await shot(page, "read-desktop");

    const loads: string[] = [];
    page.on("request", (request) => {
      if (/[/](book|source|embed|pdf|doc)[?]/.test(request.url()))
        loads.push(request.url());
    });
    expect(await look(page)).toEqual({
      shown: 4,
      title: "Guide",
      place: "1 / 4",
      marked: "Guide",
    });
    const turns = await page.evaluate(async () => {
      const ms: number[] = [];
      for (;;) {
        const next =
          document.querySelector<HTMLButtonElement>("[data-reader=next]")!;
        if (next.disabled) return ms;
        const start = performance.now();
        next.click();
        void document.body.offsetHeight;
        ms.push(Math.round(performance.now() - start));
        await new Promise(requestAnimationFrame);
      }
    });
    console.log(
      "page turns took",
      turns.join(", "),
      "ms and loaded",
      loads.length,
      "addresses",
    );
    expect(turns.length).toBe(3);
    expect(Math.max(...turns)).toBeLessThan(100);
    expect(await look(page)).toEqual({
      shown: 4,
      title: "Last",
      place: "4 / 4",
      marked: "Last",
    });
    await page.keyboard.press("ArrowLeft");
    expect((await look(page)).title).toBe("Links");
    // One text: scrolling alone goes through every page, and the place under it follows.
    const scrolled = await page.evaluate(async () => {
      const scroller = document.querySelector(".reader-scroll")!,
        seen: string[] = [];
      for (scroller.scrollTop = 0; ; scroller.scrollTop += 200) {
        await new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        );
        const place = document.querySelector(
          "[data-reader=place]",
        )!.textContent!;
        if (seen.at(-1) !== place) seen.push(place);
        if (
          scroller.scrollTop + scroller.clientHeight >=
          scroller.scrollHeight - 2
        )
          return seen;
      }
    });
    expect(scrolled).toEqual(["1 / 4", "2 / 4", "3 / 4", "4 / 4"]);
    await jump(page, "Detail");
    expect((await look(page)).title).toBe("Embeds");
    const detail = await below(page, "Detail");
    expect(detail).toBeGreaterThanOrEqual(0);
    expect(detail).toBeLessThan(60);
    expect((await look(page)).marked).toBe("Detail");
    await jump(page, "Links");
    await page.$eval(".reader-text a[href$=first]", (a) =>
      (a as HTMLElement).click(),
    );
    const first = await below(page, "First");
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThan(60);
    expect(loads).toEqual([]);

    const style = () =>
      page.evaluate(() => {
        const s = getComputedStyle(document.querySelector(".reader-text")!);
        return {
          family: s.fontFamily,
          size: parseFloat(s.fontSize),
          width: s.maxWidth,
        };
      });
    const before = await style();
    await page.evaluate(() => {
      for (const [name, value] of [
        ["font", "mono"],
        ["size", "1.3"],
        ["width", "full"],
      ]) {
        const s = document.querySelector<HTMLSelectElement>(
          `#personal-sidebar [data-ps=${name}]`,
        )!;
        s.value = value!;
        s.dispatchEvent(new Event("change"));
      }
    });
    const mine = await style();
    expect(mine.family).toContain("Menlo");
    expect(mine.size / before.size).toBeCloseTo(1.3, 1);
    expect([before.width === "none", mine.width]).toEqual([false, "none"]);
    await page.evaluate(() => {
      for (const name of ["font", "size", "width"]) {
        const s = document.querySelector<HTMLSelectElement>(
          `#personal-sidebar [data-ps=${name}]`,
        )!;
        s.value = "";
        s.dispatchEvent(new Event("change"));
      }
    });

    await page.setViewport({ width: 390, height: 844 });
    const listed = () =>
      page.$eval(
        ".reader-nav",
        (nav) => (nav as HTMLElement).offsetParent !== null,
      );
    expect(await listed()).toBe(false);
    await page.click("[data-reader=contents]");
    expect(await listed()).toBe(true);
    await shot(page, "read-phone-contents");
    await jump(page, "Embeds");
    expect([await listed(), (await look(page)).title]).toEqual([
      false,
      "Embeds",
    ]);
    expect(
      await page.$eval(".reader-scroll", (e) => e.scrollWidth - e.clientWidth),
    ).toBe(0);
    await shot(page, "read-phone");
    await page.setViewport({ width: 1440, height: 900 });
    await jump(page, "Links");
    await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>(".reader-text a")]
        .find((a) => a.textContent === "Other document")!
        .click(),
    );
    await page.waitForFunction(
      () =>
        document
          .querySelector(".reader-text")
          ?.textContent?.includes("Other text."),
      { timeout: 8000 },
    );
  });
}, 60_000);

test("a transclusion is a framed container that folds and unfolds", async () => {
  await withGuide(async (page) => {
    await jump(page, "Embeds");
    const part = async () => (await embeds(page))[1]!;
    const start = await part();
    console.log("transclusion", JSON.stringify(start));
    expect(start.name).toContain("Small part");
    expect([start.open, start.border]).toEqual([true, "solid"]);
    expect(start.text).toContain("Small text.");
    await clickEmbed(page, 1, "span");
    expect((await part()).open).toBe(false);
    await clickEmbed(page, 1, "span");
    expect((await part()).open).toBe(true);
    await clickEmbed(page, 1, "a");
    await page.waitForFunction(
      () =>
        document.querySelector("#pbody h2")?.textContent === "Whole part" &&
        document.querySelector(".reader-text .hit")?.textContent ===
          "Small text.",
      { timeout: 8000 },
    );
  });
}, 60_000);

test("a whole-document transclusion starts folded and opens in a scrollable frame", async () => {
  await withGuide(async (page) => {
    await jump(page, "Embeds");
    const whole = async () => (await embeds(page))[0]!;
    const start = await whole();
    console.log("whole document", JSON.stringify(start));
    expect([start.name, start.open, start.scroll]).toEqual([
      "Whole part",
      false,
      "auto",
    ]);
    await clickEmbed(page, 0, "span");
    expect((await whole()).open).toBe(true);
    expect((await whole()).text).toContain("Part text.");
    await shot(page, "read-embeds");
  });
}, 60_000);
