import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { withTeam } from "./shared-chat-fixture.ts";

const gap = String.fromCharCode(10, 10);
const long = Array(12)
  .fill("Every part of the guide is in one text. ".repeat(8))
  .join(gap);

// Owner 31 Dec: the workspace's page has no chat, so a document stands on its right side; without room there it opens in the window.
test("a document opens beside the workspace's page, or in a window where there is no room, and unsaved words are kept", async () => {
  await withTeam(async ({ owner, browser, dir }) => {
    const docs = dir + "/workspaces/team/docs/";
    mkdirSync(docs, { recursive: true });
    writeFileSync(
      docs + "guide.md",
      ["# Guide", long, "## Last", long].join(gap),
    );
    const page = await browser.newPage();
    page.setDefaultTimeout(30000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    await page.setViewport({ width: 1440, height: 900 });
    const address = owner + "/board/p/team?doc=rays%3Ateam%2Fdocs%2Fguide.md";
    for (const [width, height] of [
      [390, 844],
      [1000, 800],
      [1440, 900],
    ] as const) {
      await page.setViewport({ width, height });
      await page.goto(address, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(".document-reader .reader-page", {
        visible: true,
      });
      const seen = await page.evaluate(() => {
        const box = document.getElementById("panel")!.getBoundingClientRect();
        return {
          left: Math.round(box.left),
          right: Math.round(innerWidth - box.right),
          veil: !document.getElementById("pveil")!.hidden,
          modal: document.getElementById("panel")!.getAttribute("aria-modal"),
          page: Math.round(
            document.getElementById("rpm")!.getBoundingClientRect().right,
          ),
        };
      });
      console.log(width + " px wide:", JSON.stringify(seen));
      const beside = width === 1440;
      expect([seen.veil, seen.modal]).toEqual([!beside, String(!beside)]);
      if (beside) {
        expect(seen.right).toBe(0);
        expect(Math.abs(seen.left - seen.page)).toBeLessThan(3);
      } else expect(Math.abs(seen.left - seen.right)).toBeLessThan(3);
      // The keyboard belongs to the text at once: an arrow goes to the next page without a click.
      await page.waitForFunction(() =>
        document.activeElement?.classList.contains("reader-scroll"),
      );
      await page.keyboard.press("ArrowRight");
      expect(
        await page.$eval("[data-reader=place]", (place) => place.textContent),
      ).toBe("2 / 2");
      await page.keyboard.press("Escape");
      await page.waitForFunction(
        () =>
          document.getElementById("panel")!.hidden &&
          !location.search.includes("doc="),
      );
    }
    // Expanded it fills the page under an address of its own, which a reload keeps.
    await page.goto(address, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".document-reader .reader-page");
    await page.click("#pexpand");
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector(".document-reader .reader-page");
    expect(
      await page.evaluate(() => [
        document.body.classList.contains("docked-full"),
        new URLSearchParams(location.search).get("page"),
      ]),
    ).toEqual([true, "1"]);
    // Unsaved changes are never dropped without asking.
    let leave = false;
    const asked: string[] = [];
    page.on("dialog", (dialog) => {
      asked.push(dialog.message());
      void (leave ? dialog.accept() : dialog.dismiss());
    });
    await page.goto(address, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".document-reader .reader-page");
    await page.click("[data-doc-tab=source]");
    await page.waitForSelector(".document-edit textarea", { visible: true });
    await page.type(".document-edit textarea", "More. ");
    await page.click(".tree-level-2 a[data-tree]");
    expect(asked.pop()).toBe(
      "Close this document without saving your changes?",
    );
    expect(
      await page.$eval(".document-edit textarea", (e) =>
        (e as HTMLTextAreaElement).value.includes("More. "),
      ),
    ).toBe(true);
    await page.keyboard.press("Escape");
    expect(asked).toEqual(["Close this document without saving your changes?"]);
    expect(
      await page.$eval("#panel", (panel) => (panel as HTMLElement).hidden),
    ).toBe(false);
    leave = true;
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.getElementById("panel")!.hidden);
    expect(errors).toEqual([]);
  });
}, 120_000);

test("a document clicked in the list of documents opens beside the list, and closing it returns to the list", async () => {
  await withTeam(async ({ owner, browser, project }) => {
    const { projects } = (await (
      await fetch(owner + "/api/rays/team/projects")
    ).json()) as { projects: { id: string; repository: string }[] };
    const repo = projects.find((item) => item.id === project)!.repository;
    mkdirSync(repo + "/docs", { recursive: true });
    writeFileSync(
      repo + "/docs/plan.md",
      ["# Plan for spring", "Plant in March."].join(gap),
    );
    for (const args of [
      ["add", "docs/plan.md"],
      ["commit", "-qm", "Add a plan"],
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
    const page = await browser.newPage();
    page.setDefaultTimeout(9000);
    await page.setViewport({ width: 1920, height: 900 });
    await page.goto(owner + "/board/p/team", {
      waitUntil: "domcontentloaded",
    });
    await page.locator(".page-tools:not([open]) > summary").click();
    await page.waitForSelector("[data-open-list=documents]", {
      visible: true,
    });
    await page.click("[data-open-list=documents]");
    const row = ".project-document-row ::-p-text(Plan for spring)";
    await page.waitForSelector(row, { visible: true });
    await page.click(row);
    await page.waitForFunction(() =>
      document
        .querySelector("#panel .document-reader")
        ?.textContent?.includes("Plant in March."),
    );
    expect(
      await page.evaluate(() => {
        const box = (id: string) =>
          document.getElementById(id)!.getBoundingClientRect();
        return box("list-window").right <= box("panel").left;
      }),
    ).toBe(true);
    await page.click("#pclose");
    await page.waitForFunction(() => document.getElementById("panel")!.hidden);
    await page.waitForSelector(row, { visible: true });
  });
}, 60_000);

// Owner 31 Dec: scrolling worked in the window and was broken when the document is in the page.
test("a document in the page scrolls under the mouse wheel as it does in the window, an earlier version too", async () => {
  await withTeam(async ({ owner, browser, project }) => {
    const { projects } = (await (
      await fetch(owner + "/api/rays/team/projects")
    ).json()) as { projects: { id: string; repository: string }[] };
    const repo = projects.find((item) => item.id === project)!.repository;
    mkdirSync(repo + "/docs", { recursive: true });
    writeFileSync(
      repo + "/docs/guide.md",
      ["# Guide", long, "## Last", long].join(gap),
    );
    for (const args of [
      ["add", "docs/guide.md"],
      [
        "-c",
        "user.name=Test",
        "-c",
        "user.email=tests@localhost",
        "commit",
        "-qm",
        "Add a guide",
      ],
    ])
      expect(await Bun.spawn(["git", "-C", repo, ...args]).exited).toBe(0);
    const page = await browser.newPage();
    page.setDefaultTimeout(9000);
    const wheel = async (reader: string) => {
      const text = await page.waitForSelector(reader + " .reader-scroll", {
        visible: true,
      });
      const box = (await text!.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(page.viewport()!.height);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel({ deltaY: 300 });
      await page.waitForFunction(
        (selector) => document.querySelector(selector)!.scrollTop >= 300,
        {},
        reader + " .reader-scroll",
      );
    };
    for (const [width, height] of [
      [390, 844],
      [1000, 800],
      [1440, 900],
    ] as const) {
      await page.setViewport({ width, height });
      await page.goto(
        owner +
          "/board/p/team?project=" +
          project +
          "&item=" +
          encodeURIComponent("document:docs/guide.md"),
        { waitUntil: "domcontentloaded" },
      );
      await wheel(".item-page > .document-reader");
      await page.keyboard.press("ArrowRight");
      expect(
        await page.$eval("[data-reader=place]", (place) => place.textContent),
      ).toBe("2 / 2");
    }
    await page.click("[data-doc-tab=history]");
    await page.waitForSelector("[data-open-version]", { visible: true });
    await page.click("[data-open-version]");
    await wheel(".item-page > .doc-version");
  });
}, 60_000);
