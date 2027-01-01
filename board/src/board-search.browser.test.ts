import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync, symlinkSync } from "node:fs";
import { createDeliveryProject } from "./delivery-projects.ts";
import { withTeam } from "./shared-chat-fixture.ts";

test("Search opens matching originals across workspaces, never another team's results", async () => {
  await withTeam(
    async ({ dir, owner, browser, project, ann, loginAs, origin }) => {
      const root = dir + "/workspaces",
        other = crypto.randomUUID(),
        file = "docs/Flight & plan.md",
        id = "choose-flight";
      mkdirSync(root + "/team/decisions/pending", { recursive: true });
      writeFileSync(
        root + `/team/decisions/pending/${id}.json`,
        JSON.stringify({
          id,
          project,
          title: "Travel dates",
          allowNote: true,
          createdAt: "2026-12-01T12:00:00Z",
          question: "Book a Northern Lights tour?",
          options: [
            { key: "a", label: "Friday" },
            { key: "b", label: "Monday" },
          ],
        }),
      );
      mkdirSync(root + "/polar");
      writeFileSync(root + "/polar/GOALS.md", "# Polar");
      const repo = root + `/polar/.board/projects/${other}/repo`;
      createDeliveryProject(root, "polar", { id: other, title: "Expedition" });
      mkdirSync(repo + "/docs", { recursive: true });
      writeFileSync(
        repo + "/" + file,
        "# Our itinerary\n\n" +
          "Long text. ".repeat(1100) +
          "\n\nNorthern Lights at midnight.",
      );
      mkdirSync(root + "/team/docs", { recursive: true });
      symlinkSync(repo + "/" + file, root + "/team/docs/elsewhere.md");
      const query = "/api/board/search?q=northern%20lights";
      loginAs(ann);
      const teammate = await browser.newPage();
      const limited = (await teammate.goto(
        origin + query + "&workspace=polar",
      ))!;
      expect(limited.status()).toBe(200);
      expect((await limited.json()).hits.map((h: any) => h.title)).toEqual([
        "Travel dates",
      ]);
      expect((await fetch(owner + "/api/board/search?q=%20")).status).toBe(400);
      // Text is kept between searches: the next search must find an edit and drop removed words.
      const count = async (q: string) =>
        (
          await (
            await fetch(owner + "/api/board/search?q=" + encodeURIComponent(q))
          ).json()
        ).hits.length;
      const original = readFileSync(repo + "/" + file, "utf8");
      expect(await count("reindeer sledge")).toBe(0);
      writeFileSync(repo + "/" + file, original + "\n\nReindeer   sledge.");
      expect(await count("reindeer sledge")).toBe(1);
      writeFileSync(repo + "/" + file, original);
      expect(await count("reindeer sledge")).toBe(0);
      const page = await browser.newPage();
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      page.setDefaultTimeout(10000);
      await page.setViewport({ width: 1280, height: 800 });
      await page.goto(owner + "/board/p/team?project=" + project, {
        waitUntil: "domcontentloaded",
      });
      await page.waitForSelector(".tree-find", { visible: true });
      await page.type(".tree-find", "northern lights");
      await page.keyboard.press("Enter");
      await page.waitForSelector("[data-match=Document]", { visible: true });
      const hits = await page.$$eval("[data-match]", (els) =>
        els.map((e) => [
          e.querySelector("small")?.textContent,
          e.querySelector("mark")?.textContent,
        ]),
      );
      console.log(hits);
      expect(hits).toHaveLength(2);
      expect(hits.flat().join(" ").toLowerCase()).toContain(
        "decision · team / demo northern lights",
      );
      expect(hits.flat().join(" ").toLowerCase()).toContain(
        "document · polar / expedition northern lights",
      );
      if (process.env.SEARCH_SHOT)
        await page.screenshot({
          path: process.env.SEARCH_SHOT as `${string}.png`,
        });
      for (const [kind, selector, words] of [
        ["Decision", "#panel", "Book a Northern Lights tour?"],
        ["Document", ".document-reader", "Northern Lights at midnight."],
      ] as const) {
        const target = browser.waitForTarget(
          (t) => t.opener() === page.target(),
          { timeout: 8000 },
        );
        await page.click(`[data-match=${kind}]`);
        const opened = (await (await target).page())!;
        await opened.waitForFunction(
          (selector, words) =>
            document.querySelector(selector)?.textContent?.includes(words),
          { timeout: 10000 },
          selector,
          words,
        );
        console.log(kind, opened.url());
        await opened.close();
      }
      await page.keyboard.press("Escape");
      await page.waitForSelector("#global-search", { hidden: true });
      await page.setViewport({ width: 390, height: 844, isMobile: true });
      await page.waitForSelector("[data-search-all]");
      await page.click("#pick-btn");
      await page.waitForSelector("[data-search-all]", { visible: true });
      await page.waitForFunction(
        () =>
          document.querySelector(".board-tree")!.getBoundingClientRect()
            .left === 0,
      );
      await page.click("[data-search-all]");
      await page.waitForSelector("#global-search[open] input", {
        visible: true,
      });
      await page.type("#global-search input", "northern lights");
      await page.click("#global-search button[type=submit]");
      await page.waitForSelector("[data-match=Document]", { visible: true });
      expect(
        await page.$eval(
          "#global-search",
          (d) => d.scrollWidth <= d.clientWidth,
        ),
      ).toBe(true);
      if (process.env.SEARCH_PHONE)
        await page.screenshot({
          path: process.env.SEARCH_PHONE as `${string}.png`,
        });
      await page.$eval("#global-search input", (e) =>
        (e as HTMLInputElement).select(),
      );
      await page.keyboard.type("nonexistent-keyword-123");
      await page.keyboard.press("Enter");
      await page.waitForFunction(() =>
        document
          .querySelector("#global-search [role=status]")
          ?.textContent?.includes("No matches"),
      );
      expect(await page.$$("[data-match]")).toHaveLength(0);
      expect(errors).toEqual([]);
    },
  );
}, 40000);
