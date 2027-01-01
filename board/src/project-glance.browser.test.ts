import { test, expect } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { withTeam } from "./shared-chat-fixture.ts";

test("the project and sidebar show the same product parts without losing or duplicating a branch", async () => {
  await withTeam(async ({ dir, owner, project, browser, board }) => {
    const base = dir + "/workspaces/team/.apetown/results/" + project;
    const folder = board + "/projects/" + project + "/tasks";
    mkdirSync(folder, { recursive: true });
    mkdirSync(base, { recursive: true });
    const areas = ["Catalog", "Checkout", "Delivery", "Returns"];
    const ids = Array.from({ length: 200 }, () => crypto.randomUUID());
    const parts = Object.fromEntries(
      areas.map((name, j) => [name, ids.filter((id, i) => i % 4 === j)]),
    );
    for (const [i, id] of ids.entries()) {
      const at = new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString();
      const exit = Math.floor(i / 4) < ((i % 4) + 1) * 10 ? 0 : 1;
      writeFileSync(
        folder + "/" + id + ".json",
        JSON.stringify({
          id,
          project,
          name: "Branch " + i,
          text: "Example " + i,
          at,
          script: "echo example",
          verdict: { at, exit },
          target:
            i === 0
              ? "document:example.md"
              : i === 1
                ? "service:app"
                : "artifact",
        }),
      );
    }
    writeFileSync(base + "/parts.json", JSON.stringify(parts));
    const page = await browser.newPage(),
      errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.setDefaultTimeout(15000);
    await page.setViewport({ width: 1440, height: 920 });
    await page.goto(owner + "/board/p/team?project=" + project, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForSelector(".project-glance summary", { visible: true });
    await page.waitForSelector(".tree-part");
    const snap = async (file: string) => {
      if (process.env.SHOT_DIR)
        await page.screenshot({ path: `${process.env.SHOT_DIR}/${file}.png` });
    };
    await snap("overview");
    console.log(
      await page.$eval(
        ".project-glance",
        (el) => (el as HTMLElement).innerText,
      ),
    );
    const labels = await page.$$eval(".tree-part", (els) =>
      els.map((el) => el.textContent),
    );
    const counts = await page.$$eval(
      '[data-glance^="part:"] summary small',
      (els) => els.map((el) => el.textContent),
    );
    expect(counts).toEqual([
      "10 work · 40 fail",
      "20 work · 30 fail",
      "30 work · 20 fail",
      "40 work · 10 fail",
    ]);
    expect(labels).toEqual(areas.map((a, i) => a + counts[i]));
    await page.click(".project-glance summary");
    await snap("parts");
    await page.click('[data-glance="part:Catalog"] summary');
    const rows = await page.$$eval("[data-glance-card]", (els) =>
      els.map((el) => el.getAttribute("data-glance-card")).sort(),
    );
    expect(rows).toEqual([...ids].sort());
    expect(
      await page.$eval(
        `[data-glance-card="${ids[0]}"]`,
        (el) => el.textContent,
      ),
    ).toContain("Document");
    expect(
      await page.$eval(
        `[data-glance-card="${ids[1]}"]`,
        (el) => el.textContent,
      ),
    ).toContain("Service");
    const tree = `a[data-tree^="team/${project}/"]`;
    expect(await page.$$eval(tree, (els) => els.length)).toBe(200);
    await page.click(".tree-part");
    expect(await page.$$eval(tree, (els) => els.length)).toBe(150);
    await page.setViewport({ width: 390, height: 844 });
    await snap("narrow");
    expect(
      await page.$eval(
        ".project-glance",
        (el) => el.scrollWidth <= el.clientWidth,
      ),
    ).toBe(true);
    await page.setViewport({ width: 1440, height: 920 });
    await page.click(`[data-glance-card="${ids[0]}"]`);
    await page.waitForSelector(
      `a[data-tree="team/${project}/${ids[0]}"][aria-current=page]`,
    );
    expect(errors).toEqual([]);
  });
}, 60000);
