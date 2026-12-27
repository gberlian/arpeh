import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { withTeam } from "./shared-chat-fixture.ts";

test("a document opens beside the chat on a wide screen and over the page on a narrow one", async () => {
  await withTeam(async ({ owner, browser, dir }) => {
    const docs = dir + "/workspaces/team/docs/";
    mkdirSync(docs, { recursive: true });
    writeFileSync(
      docs + "guide.md",
      ["# Guide", "## First", "One.", "## Last", "Two."].join("\n\n"),
    );
    const page = await browser.newPage();
    page.setDefaultTimeout(9000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    await page.setViewport({ width: 1440, height: 900 });
    const address = owner + "/board/p/team?doc=rays%3Ateam%2Fdocs%2Fguide.md";
    await page.goto(address, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".document-reader", { visible: true });
    await page.waitForSelector("#chat-text", { visible: true });
    const look = () =>
      page.evaluate(() => {
        const box = (selector: string) => {
          const r = document.querySelector(selector)!.getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
        };
        return {
          panel: box("#panel"),
          tabs: box("#project-detail-tabs"),
          chat: box(".chat"),
          veil: !document.getElementById("pveil")!.hidden,
          modal: document.getElementById("panel")!.getAttribute("aria-modal"),
        };
      });
    const wide = await look();
    expect(wide.veil).toBe(false);
    expect(wide.modal).toBe("false");
    expect(wide.panel.right).toBeLessThanOrEqual(wide.chat.left + 1);
    expect(Math.abs(wide.panel.top - wide.tabs.bottom)).toBeLessThan(2);
    expect(Math.abs(wide.panel.bottom - 900)).toBeLessThan(2);
    await page.click("#chat-text");
    await page.keyboard.type("a question");
    // Escape in the chat leaves the document open; the divider resizes both.
    await page.keyboard.press("Escape");
    await page.focus("#chat-resize");
    for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowLeft");
    await page.waitForFunction(
      (before) =>
        document.querySelector("#panel")!.getBoundingClientRect().right <
        before - 60,
      {},
      wide.panel.right,
    );
    // The document follows the divider before the next picture is drawn.
    await page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        ),
    );
    const dragged = await look();
    expect(dragged.panel.right).toBeLessThanOrEqual(dragged.chat.left + 1);
    // Unsaved changes to a document are never dropped without asking.
    let leave = false;
    const asked: string[] = [];
    page.on("dialog", (dialog) => {
      asked.push(dialog.message());
      void (leave ? dialog.accept() : dialog.dismiss());
    });
    await page.click("[data-doc-tab=source]");
    await page.waitForSelector(".document-edit textarea", { visible: true });
    await page.type(".document-edit textarea", "More. ");
    await page.click("[data-project-detail=code]");
    expect(asked).toEqual(["Close this document without saving your changes?"]);
    expect(await page.$eval("#panel", (e) => (e as HTMLElement).hidden)).toBe(
      false,
    );
    leave = true;
    // A tab puts the document away and shows itself; the draft stays.
    await page.click("[data-project-detail=code]");
    await page.waitForFunction(() => document.getElementById("panel")!.hidden);
    expect(
      await page.$eval("#project-detail-tabs [aria-pressed=true]", (tab) =>
        tab.getAttribute("data-project-detail"),
      ),
    ).toBe("code");
    expect(
      await page.$eval(
        "#chat-text",
        (field) => (field as HTMLTextAreaElement).value,
      ),
    ).toBe("a question");
    await page.setViewport({ width: 1000, height: 800 });
    await page.goto(address, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".document-reader", { visible: true });
    const narrow = await look();
    expect(narrow.veil).toBe(true);
    expect(narrow.modal).toBe("true");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.getElementById("panel")!.hidden);
    expect(errors).toEqual([]);
  });
}, 60_000);

test("a document clicked in the Documents tab opens beside the chat, and closing it returns to the list", async () => {
  await withTeam(async ({ owner, browser, project }) => {
    const { projects } = (await (
      await fetch(owner + "/api/rays/team/projects")
    ).json()) as { projects: { id: string; repository: string }[] };
    const repo = projects.find((item) => item.id === project)!.repository;
    mkdirSync(repo + "/docs", { recursive: true });
    writeFileSync(
      repo + "/docs/plan.md",
      ["# Plan for spring", "Plant in March."].join("\n\n"),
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
    await page.setViewport({ width: 1440, height: 900 });
    await page.goto(owner + "/board/p/team?project=" + project, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForSelector("[data-project-detail=documents]", {
      visible: true,
    });
    await page.click("[data-project-detail=documents]");
    const row = ".project-document-row ::-p-text(Plan for spring)";
    await page.waitForSelector(row, { visible: true });
    await page.click(row);
    await page.waitForSelector("#panel.docked .document-reader", {
      visible: true,
    });
    await page.waitForFunction(() =>
      document
        .querySelector("#panel .document-reader")
        ?.textContent?.includes("Plant in March."),
    );
    await page.click("#pclose");
    await page.waitForFunction(() => document.getElementById("panel")!.hidden);
    await page.waitForSelector(row, { visible: true });
    expect(
      await page.$eval("#project-detail-tabs [aria-pressed=true]", (tab) =>
        tab.getAttribute("data-project-detail"),
      ),
    ).toBe("documents");
  });
}, 60_000);

// 26 Dec: a document that finished loading took the keyboard: the rest of a message was lost and Escape closed the document.
test("a document that finishes loading leaves the keyboard with someone typing in the chat", async () => {
  await withTeam(async ({ owner, browser, dir }) => {
    const docs = dir + "/workspaces/team/docs/";
    mkdirSync(docs, { recursive: true });
    writeFileSync(docs + "guide.md", "# Guide");
    const page = await browser.newPage();
    page.setDefaultTimeout(9000);
    await page.setViewport({ width: 1440, height: 900 });
    const release = Promise.withResolvers<void>();
    let held = 0;
    await page.setRequestInterception(true);
    page.on("request", (request) => {
      const go = () => void request.continue().catch(() => {});
      if (
        request.resourceType() === "document" ||
        !request.url().includes("guide.md")
      )
        return go();
      held++;
      void release.promise.then(go);
    });
    await page.goto(owner + "/board/p/team?doc=rays%3Ateam%2Fdocs%2Fguide.md", {
      waitUntil: "domcontentloaded",
    });
    await page.waitForSelector("#chat-text", { visible: true });
    for (let i = 0; i < 90 && !held; i++) await Bun.sleep(100);
    expect(held).toBeGreaterThan(0);
    await page.focus("#chat-text");
    await page.keyboard.type("a ques");
    release.resolve();
    await page.waitForSelector(".document-reader", { visible: true });
    await Bun.sleep(500);
    await page.keyboard.type("tion");
    await page.keyboard.press("Escape");
    expect(
      await page.evaluate(() => ({
        text: (document.querySelector("#chat-text") as HTMLTextAreaElement)
          .value,
        focus: document.activeElement?.id,
        closed: document.getElementById("panel")!.hidden,
      })),
    ).toEqual({ text: "a question", focus: "chat-text", closed: false });
  });
}, 60_000);

test("a document that finishes loading leaves the keyboard on the divider", async () => {
  await withTeam(async ({ owner, browser, dir }) => {
    const docs = dir + "/workspaces/team/docs/";
    mkdirSync(docs, { recursive: true });
    writeFileSync(docs + "guide.md", "# Guide");
    const page = await browser.newPage();
    page.setDefaultTimeout(12500);
    await page.setViewport({ width: 1440, height: 900 });
    let held = true;
    const parked: (() => void)[] = [];
    await page.setRequestInterception(true);
    page.on("request", (request) => {
      const go = () => void request.continue().catch(() => {});
      const about =
        decodeURIComponent(request.url()) + (request.postData() || "");
      if (held && !request.isNavigationRequest() && about.includes("guide.md"))
        parked.push(go);
      else go();
    });
    await page.goto(owner + "/board/p/team?doc=rays%3Ateam%2Fdocs%2Fguide.md", {
      waitUntil: "domcontentloaded",
    });
    await page.waitForSelector("#chat-resize", { visible: true });
    for (let i = 0; i < 200 && !parked.length; i++) await Bun.sleep(50);
    expect(parked.length).toBeGreaterThan(0);
    await page.focus("#chat-resize");
    held = false;
    for (const go of parked) go();
    await page.waitForSelector(".document-reader", { visible: true });
    await Bun.sleep(300);
    expect(await page.evaluate(() => document.activeElement?.id)).toBe(
      "chat-resize",
    );
  });
}, 60000);
