/** Owner 29 Dec: a document opened at one commit shows in its own text what that commit removed (crossed out) and added
 * (green), and the reader steps from version to version. Real commits on a disposable board in Chrome. */
import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import type { Page } from "puppeteer-core";
import { withTeam } from "./shared-chat-fixture.ts";

const filler = (name: string) =>
  Array.from(
    { length: 7 },
    (_, i) =>
      `Note ${i + 1} on ${name}. ` +
      "The beds stay covered until the last frost has passed. ".repeat(4),
  ).join("\n\n");
const plan = (o: { trees: string; elm: string; tools: string; last: string }) =>
  `# Garden plan

Plant **${o.trees}** trees in March.

| Tree | Count |
|---|---|
| Oak | 4 |
| Elm | ${o.elm} |

## Tools

${o.tools}

${filler("tools")}

## Watering

${filler("watering")}

## Harvest

${o.last}

${filler("harvest")}
`;

const state = (page: Page) =>
  page.evaluate(() => {
    const root = document.querySelector(".doc-version")!;
    const texts = (selector: string) =>
      [...root.querySelectorAll(selector)].map((e) => e.textContent!.trim());
    const button = (name: string) =>
      root.querySelector<HTMLButtonElement>(`button[data-version=${name}]`);
    return {
      place: root.querySelector("output[data-version=place]")!.textContent,
      subject: root.querySelector(".doc-change-summary")!.textContent,
      removed: texts(".doc-del"),
      added: texts(".doc-ins"),
      older: !button("older")!.disabled,
      newer: !button("newer")!.disabled,
      tab: document.querySelector("[data-doc-tab][aria-selected=true]")!
        .textContent,
    };
  });
const ready = (page: Page, place: string) =>
  page.waitForFunction(
    (place) =>
      document.querySelector(".doc-version output[data-version=place]")
        ?.textContent === place &&
      !!document.querySelector(".doc-version:not([aria-busy]) .reader-page"),
    {},
    place,
  );
const inView = (page: Page, selector: string, text: string) =>
  page.evaluate(
    (selector, text) => {
      const view = document
        .querySelector(".doc-version .reader-scroll")!
        .getBoundingClientRect();
      return [...document.querySelectorAll(".doc-version " + selector)].some(
        (e) => {
          const box = e.getBoundingClientRect();
          return (
            e.textContent!.includes(text) &&
            box.top >= view.top &&
            box.bottom <= view.bottom
          );
        },
      );
    },
    selector,
    text,
  );
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR)
    await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` });
};

test("a document opened at a commit shows its changes in the text, and Older and Newer step through its versions", async () => {
  await withTeam(async ({ owner, browser, project }) => {
    const { projects } = (await (
      await fetch(owner + "/api/rays/team/projects")
    ).json()) as { projects: { id: string; repository: string }[] };
    const repo = projects.find((item) => item.id === project)!.repository;
    mkdirSync(repo + "/docs", { recursive: true });
    const first = {
      trees: "ten",
      elm: "5",
      tools: "- spade\n- rake\n- hose",
      last: "Pick in August.",
    };
    const second = {
      trees: "twelve",
      elm: "7",
      tools: "- spade\n- hose\n- gloves",
      last: "Pick in September.",
    };
    const third = {
      ...second,
      last: "Pick in September.\n\nStore the apples in the cellar.",
    };
    for (const [version, message] of [
      [first, "Start the garden plan"],
      [second, "Plant more trees"],
      [third, "Say where apples go"],
    ] as const) {
      writeFileSync(repo + "/docs/garden.md", plan(version));
      for (const args of [
        ["add", "docs/garden.md"],
        ["commit", "-qm", message],
      ])
        execFileSync("git", [
          "-C",
          repo,
          "-c",
          "user.name=Test",
          "-c",
          "user.email=tests@localhost",
          ...args,
        ]);
    }
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) =>
      errors.push(error instanceof Error ? error.message : String(error)),
    );
    page.setDefaultTimeout(9000);
    await page.setViewport({ width: 1440, height: 900 });
    await page.goto(
      owner +
        "/board/p/team?doc=" +
        encodeURIComponent(`repo:${project}/docs/garden.md`),
      { waitUntil: "domcontentloaded" },
    );
    await page.waitForSelector(".document-reader .reader-page");
    await page.click("[data-doc-tab=history]");
    await page.waitForSelector(".doc-change [data-open-version]");
    await shot(page, "history");
    expect(await page.$$eval(".doc-change", (all) => all.length)).toBe(3);
    await page.click(".doc-change:nth-child(2) [data-open-version]");
    await ready(page, "2 / 3");
    await shot(page, "version-2");
    const middle = await state(page);
    console.log("version 2:", JSON.stringify(middle));
    expect(middle).toEqual({
      place: "2 / 3",
      subject: "Plant more trees",
      removed: ["ten", "5", "rake", "August."],
      added: ["twelve", "7", "gloves", "September."],
      older: true,
      newer: true,
      tab: "History",
    });
    // The whole document is there, not only the changed lines; a later version's text is not.
    const text = await page.$eval(
      ".doc-version .reader-text",
      (e) => e.textContent!,
    );
    expect(text).toContain("Note 7 on watering.");
    expect(text).not.toContain("cellar");
    const look = await page.evaluate(() => {
      const style = (name: string) =>
        getComputedStyle(document.querySelector(".doc-version " + name)!);
      return {
        removed: style(".doc-del").textDecorationLine,
        added: style(".doc-ins").textDecorationLine,
        green: style(".doc-ins").backgroundColor,
      };
    });
    expect(look).toEqual({
      removed: "line-through",
      added: "none",
      green: "rgba(46, 160, 67, 0.22)",
    });
    expect(await inView(page, ".doc-del", "ten")).toBe(true);
    expect(await inView(page, ".doc-ins", "September.")).toBe(false);
    await page.click("[data-version=next-change]");
    expect(await inView(page, ".doc-ins", "September.")).toBe(true);
    await shot(page, "version-2-next-change");
    await page.click("button[data-version=newer]");
    await ready(page, "3 / 3");
    const newest = await state(page);
    expect([newest.removed, newest.added, newest.newer]).toEqual([
      [],
      ["Store the apples in the cellar."],
      false,
    ]);
    // It opens where its first change is, far down the text.
    expect(await inView(page, ".doc-ins", "cellar")).toBe(true);
    await shot(page, "version-3");
    await page.click("button[data-version=older]");
    await ready(page, "2 / 3");
    await page.click("button[data-version=older]");
    await ready(page, "1 / 3");
    const oldest = await state(page);
    expect([oldest.removed, oldest.older, oldest.subject]).toEqual([
      [],
      false,
      "Start the garden plan",
    ]);
    expect(oldest.added[0]).toBe("Garden plan");
    await shot(page, "version-1");
    await page.click("[data-version=list]");
    await page.waitForSelector(".doc-history .doc-change", { visible: true });
    expect(await page.$(".doc-version .reader-page")).toBeNull();
    await page.setViewport({ width: 390, height: 844 });
    await page.click(".doc-change:nth-child(2) [data-open-version]");
    await ready(page, "2 / 3");
    await shot(page, "version-2-phone");
    expect(
      await page.evaluate(() => {
        const text = document
          .querySelector(".doc-version .reader-scroll")!
          .getBoundingClientRect();
        return {
          wide: document.documentElement.scrollWidth <= innerWidth,
          room: text.height > 400,
        };
      }),
    ).toEqual({ wide: true, room: true });
    expect(errors).toEqual([]);
  });
}, 90_000);
