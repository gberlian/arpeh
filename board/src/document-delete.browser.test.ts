import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import type { ElementHandle } from "puppeteer-core";
import { withTeam } from "./shared-chat-fixture.ts";

// Owner 31 Dec: "i need button in document to be able to delete any".
test("Delete in a document asks first, then removes it from the disk and the lists, in the window and on its own page", async () => {
  await withTeam(async ({ owner, browser, dir, project }) => {
    const { projects } = (await (
      await fetch(owner + "/api/rays/team/projects")
    ).json()) as { projects: { id: string; repository: string }[] };
    const repo = projects.find((item) => item.id === project)!.repository;
    const docs = dir + "/workspaces/team/docs";
    mkdirSync(repo + "/docs", { recursive: true });
    mkdirSync(docs, { recursive: true });
    writeFileSync(
      repo + "/docs/plan.md",
      "# Plan for spring\n\nPlant in March.\n",
    );
    writeFileSync(repo + "/docs/second.md", "# Second plan\n\nWater in May.\n");
    writeFileSync(docs + "/bread.md", "# Baking bread\n\nNotes on bread.\n");
    const git = (...args: string[]) =>
      execFileSync(
        "git",
        [
          "-C",
          repo,
          "-c",
          "user.name=Test",
          "-c",
          "user.email=tests@localhost",
          ...args,
        ],
        { encoding: "utf8" },
      );
    git("add", "docs");
    git("commit", "-qm", "Add plans");
    const page = await browser.newPage();
    page.setDefaultTimeout(15000);
    const errors: string[] = [],
      asked: string[] = [];
    let agree = false;
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("dialog", (dialog) => {
      asked.push(dialog.type() + ": " + dialog.message());
      void (agree ? dialog.accept() : dialog.dismiss());
    });
    await page.setViewport({ width: 1920, height: 900 });
    await page.goto(owner + "/board/p/team", { waitUntil: "domcontentloaded" });
    await page.locator(".page-tools:not([open]) > summary").click();
    await page.waitForSelector("[data-open-list=documents]", { visible: true });
    await page.click("[data-open-list=documents]");
    // The list is complete before the first click: documents made a moment ago arrive with its next refresh.
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll(".project-document-row strong")]
          .map((title) => title.textContent)
          .sort()
          .join() === "Baking bread,Plan for spring,Second plan",
    );
    const button = "#panel [data-delete-document]";
    for (const [title, file] of [
      ["Plan for spring", repo + "/docs/plan.md"],
      ["Baking bread", docs + "/bread.md"],
    ] as const) {
      const row = await page.waitForFunction(
        (title) =>
          [...document.querySelectorAll(".project-document-row")].find(
            (row) => row.querySelector("strong")?.textContent === title,
          ),
        {},
        title,
      );
      await (row.asElement() as ElementHandle<Element>).click();
      await page.waitForFunction(
        (title) => document.querySelector("#panel h2")?.textContent === title,
        {},
        title,
      );
      await page.waitForSelector(button, { visible: true });
      agree = false;
      await page.click(button);
      expect(existsSync(file)).toBe(true);
      expect(await page.$(button)).not.toBeNull();
      agree = true;
      await page.click(button);
      await page.waitForFunction(
        () => document.getElementById("panel")!.hidden,
      );
      await page.waitForFunction(
        (title) =>
          ![...document.querySelectorAll(".project-document-row")].some((row) =>
            row.textContent?.includes(title),
          ),
        {},
        title,
      );
      expect(existsSync(file)).toBe(false);
    }
    await page.goto(
      `${owner}/board/p/team?project=${project}&item=document%3Adocs%2Fsecond.md`,
      { waitUntil: "domcontentloaded" },
    );
    const own = ".item-page [data-delete-document]";
    await page.waitForSelector(own, { visible: true });
    if (process.env.DELETE_SHOT)
      await page.screenshot({
        path: process.env.DELETE_SHOT as `${string}.png`,
      });
    await page.click(own);
    await page.waitForFunction(
      () =>
        !document.querySelector<HTMLElement>(".item-page")?.offsetParent &&
        !location.search.includes("item="),
    );
    expect(existsSync(repo + "/docs/second.md")).toBe(false);
    expect(git("status", "--porcelain").trim()).toBe("");
    expect(asked).toEqual(
      ["plan.md", "plan.md", "bread.md", "bread.md", "second.md"].map(
        (name) => `confirm: Delete ${name}? It is removed for everyone.`,
      ),
    );
    expect(errors).toEqual([]);
  });
}, 120_000);

test("Delete also stands on a table and a book with chapters; a teammate who only reads has no Delete", async () => {
  await withTeam(
    async ({ owner, origin, ann, loginAs, browser, dir, project }) => {
      const { projects } = (await (
        await fetch(owner + "/api/rays/team/projects")
      ).json()) as { projects: { id: string; repository: string }[] };
      const repo = projects.find((item) => item.id === project)!.repository;
      const book = dir + "/workspaces/team/docs/books/garden";
      mkdirSync(repo + "/docs", { recursive: true });
      mkdirSync(book, { recursive: true });
      writeFileSync(repo + "/docs/prices.csv", "plant,price\nrose,4\n");
      writeFileSync(repo + "/docs/kept.md", "# Kept plan\n\nWater in May.\n");
      writeFileSync(book + "/01-soil.md", "# Soil\n\nDig first.\n");
      writeFileSync(book + "/02-seeds.md", "# Seeds\n\nThen sow.\n");
      const kept = "repo:" + project + "/docs/kept.md",
        button = "[data-delete-document]",
        address = (doc: string) =>
          "/board/p/team?doc=" + encodeURIComponent(doc);

      loginAs(ann);
      const hers = await browser.newPage();
      hers.setDefaultTimeout(15000);
      await hers.setViewport({ width: 1440, height: 900 });
      for (const place of [
        address(kept),
        `/board/p/team?project=${project}&item=document%3Adocs%2Fkept.md`,
      ]) {
        await hers.goto(origin + place, { waitUntil: "domcontentloaded" });
        await hers.waitForSelector(".document-reader .reader-page", {
          visible: true,
        });
        await Bun.sleep(500);
        expect([place, (await hers.$$(button)).length]).toEqual([place, 0]);
      }
      expect(
        (await ann.ask("/source", { delete: true, refs: [kept] })).status,
      ).toBe(403);
      expect(existsSync(repo + "/docs/kept.md")).toBe(true);

      const page = await browser.newPage();
      page.setDefaultTimeout(15000);
      const asked: string[] = [];
      page.on("dialog", (dialog) => {
        asked.push(dialog.message());
        void dialog.accept();
      });
      await page.setViewport({ width: 390, height: 844 });
      for (const [doc, files] of [
        ["repo:" + project + "/docs/prices.csv", [repo + "/docs/prices.csv"]],
        [
          "doc:team/docs/books/garden",
          [book + "/01-soil.md", book + "/02-seeds.md"],
        ],
      ] as const) {
        await page.goto(owner + address(doc), {
          waitUntil: "domcontentloaded",
        });
        await page.waitForSelector("#panel " + button, { visible: true });
        if (process.env.DELETE_PHONE) {
          await Bun.sleep(600);
          await page.screenshot({
            path: `${process.env.DELETE_PHONE}-${files.length}.png`,
          });
        }
        await page.click("#panel " + button);
        await page.waitForFunction(
          () => document.getElementById("panel")!.hidden,
        );
        expect(files.filter((file) => existsSync(file))).toEqual([]);
      }
      expect(asked).toEqual([
        "Delete prices.csv? It is removed for everyone.",
        "Delete this document with its 2 chapters? It is removed for everyone.",
      ]);
    },
  );
}, 120_000);
