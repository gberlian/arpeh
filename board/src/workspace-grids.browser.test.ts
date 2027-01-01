import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { askDecision } from "./harness/board-tools";
import { withTeam } from "./shared-chat-fixture";

const shots = path.resolve(
  import.meta.dir,
  "../../.board/scratch/shots/one-page/grids",
);

test("workspace grids open questions, recorded answers and documents in the same right pane", async () => {
  await withTeam(async ({ owner, browser, board, project }) => {
    const team = path.dirname(board);
    mkdirSync(shots, { recursive: true });
    mkdirSync(team + "/docs", { recursive: true });
    mkdirSync(team + "/decisions/answered", { recursive: true });
    for (const [key, title] of Object.entries({
      bread: "Baking with the steam oven",
      costs: "How much flour to order",
      cake: "Opening the cake counter",
    }))
      writeFileSync(`${team}/docs/${key}.md`, `# ${title}\n\nNotes on ${key}.`);
    const options = [
      { key: "a", label: "Green" },
      { key: "b", label: "Blue" },
    ];
    for (const title of [
      "Colour of the shop sign",
      "Box design",
      "Font I took",
    ])
      askDecision(
        team,
        {
          title,
          question: "Which colour for the " + title.toLowerCase() + "?",
          options: JSON.stringify(options),
        },
        project,
      );
    const id = "d-20261201T100000-1234567890";
    const file = `${team}/decisions/answered/${id}`;
    writeFileSync(
      file + ".json",
      JSON.stringify({
        id,
        title: "Window lettering",
        options,
        allowNote: true,
        project,
        question: "Which colour?",
        createdAt: "2026-12-01T10:00:00Z",
      }),
    );
    writeFileSync(
      file + ".answer.json",
      JSON.stringify({ key: "b", note: "", at: "2026-12-01T12:00:00Z" }),
    );
    const page = await browser.newPage();
    page.setDefaultTimeout(15000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    const entry = owner + "/board/p/team";
    const tile = '[data-overview-document="rays:team/docs/bread.md"]';
    const pending = '[data-overview-decision][data-state="waiting"]';
    const answer = `[data-overview-decision="${id}"]`;
    const shot = (name: string) =>
      page.screenshot({ path: `${shots}/${name}.png` });
    await page.setViewport({ width: 1440, height: 900 });
    await page.goto(entry, { waitUntil: "domcontentloaded" });
    expect(await page.$(".workspace-records")).toBeNull();
    await page.locator(".page-tools:not([open]) > summary").click();
    await page.waitForSelector(tile, { visible: true });
    await page.waitForSelector(answer, { visible: true });
    const grids = await page.$$eval(
      ".workspace-records .overview-scroll",
      (grids) =>
        grids.map((grid) => {
          const tiles = [...grid.querySelectorAll("button")];
          return [
            getComputedStyle(grid).display,
            tiles.length,
            new Set(tiles.map((t) => t.offsetLeft)).size,
            tiles[0]!.getBoundingClientRect().bottom < innerHeight,
          ];
        }),
    );
    console.log("Workspace grids", grids);
    expect(grids).toEqual([
      ["grid", 4, 4, true],
      ["grid", 3, 3, true],
    ]);
    expect(await page.$$(pending)).toHaveLength(2);
    expect(
      await page.$$("[data-overview-decision][data-state=taken]"),
    ).toHaveLength(1);
    await shot("workspace");
    await page.click(pending);
    await page.waitForSelector("body.docked #panel #card-decision-form", {
      visible: true,
    });
    expect(await page.$$(pending + "[aria-current=true]")).toHaveLength(1);
    await shot("question");
    await page.click(tile);
    await page.waitForFunction(() =>
      document
        .querySelector("body.docked #panel .reader-page")
        ?.textContent?.includes("Notes on bread"),
    );
    expect(await page.$$(tile + "[aria-current=true]")).toHaveLength(1);
    await shot("document");
    await page.click(answer);
    await page.waitForFunction(() =>
      document
        .querySelector("body.docked #panel .card-decision dd")
        ?.textContent?.includes("Blue"),
    );
    await shot("answered");
    await page.goBack();
    await page.waitForSelector("#panel", { hidden: true });
    expect(page.url()).toBe(entry);
    expect(await page.$$(".record-tile[aria-current=true]")).toHaveLength(0);
    await page.setViewport({ width: 390, height: 844 });
    await shot("phone");
    await page.click(pending);
    await page.waitForSelector(
      '#panel[aria-modal="true"] #card-decision-form',
      { visible: true },
    );
    expect(errors).toEqual([]);
  });
}, 60000);
