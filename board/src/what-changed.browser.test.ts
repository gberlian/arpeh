import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { withTeam } from "./shared-chat-fixture.ts";

// Owner 27 Dec: What changed lists only replies that did something. A long one folds, so it never hides the others.
test("What changed folds a long reply and offers Show all only where something is out of sight", async () => {
  await withTeam(async ({ owner, browser, project, post, board, claude }) => {
    await post("/chats/" + project + "/model", {
      model: claude,
      effort: "high",
    });
    const { projects } = (await (
      await fetch(owner + "/api/rays/team/projects")
    ).json()) as { projects: { id: string; repository: string }[] };
    const repository = projects.find((p) => p.id === project)!.repository,
      git = (...args: string[]) =>
        execFileSync(
          "git",
          [
            "-C",
            repository,
            "-c",
            "user.name=Tests",
            "-c",
            "user.email=tests@localhost",
            ...args,
          ],
          { encoding: "utf8" },
        ).trim(),
      commit = (message: string) => {
        git("commit", "-q", "--allow-empty", "-m", message);
        return git("rev-parse", "HEAD");
      },
      turns = board + "/harness/chats/" + project + "/turns/";
    mkdirSync(turns, { recursive: true });
    const reply = (
      minutes: number,
      answer: string,
      commits: string[] = [],
      cards: string[] = [],
    ) => {
      const id = randomUUID(),
        at = new Date(Date.now() - minutes * 60000).toISOString();
      writeFileSync(
        turns + id + ".json",
        JSON.stringify({ id, at, endedAt: at, text: "Go on", answer }),
      );
      if (commits.length)
        writeFileSync(
          turns + id + ".changed.jsonl",
          JSON.stringify({ project, commits }) + "\n",
        );
      if (cards.length)
        writeFileSync(
          turns + id + ".jsonl",
          cards
            .flatMap((card) => [
              {
                kind: "start",
                id: card,
                name: "check_save",
                title: "Save the check",
                input: { card, script: "true" },
              },
              {
                kind: "end",
                id: card,
                output:
                  "Saved the check of card " +
                  card +
                  ": A shelf holds. It passes.",
                failed: false,
              },
            ])
            .map((event) => JSON.stringify(event) + "\n")
            .join(""),
        );
      return id;
    };
    const page = await browser.newPage();
    page.setDefaultTimeout(20000);
    // Low enough that the pane of the history cannot hold all of it.
    await page.setViewport({ width: 1920, height: 500 });
    const open = async () => {
      await page.goto(owner + "/board/p/team?project=" + project);
      await page.waitForSelector("[data-overview=changed] .change-row", {
        visible: true,
      });
      await Bun.sleep(900);
    };
    const look = (root: string) =>
      page.$eval(root + " [data-overview=changed]", (part) => {
        const shown = (e: Element | null) => !!e?.checkVisibility(),
          bottom = part
            .querySelector(".overview-scroll")!
            .getBoundingClientRect().bottom;
        return {
          all: shown(part.querySelector("[data-open-list]")),
          rows: [...part.querySelectorAll(".change-row")].map((row) => ({
            commits: [...row.querySelectorAll(".change-commit")]
              .filter(shown)
              .map((e) => e.textContent),
            actions: [...row.querySelectorAll(".turn-produced a")].filter(shown)
              .length,
            folds: [...row.querySelectorAll("summary")].map(
              (e) => e.textContent,
            ),
            inSight: row.getBoundingClientRect().top < bottom,
          })),
        };
      });
    reply(5, "The shelf is painted.", [commit("Paint the shelf")]);
    reply(1, "1. Open Google Chrome.");
    await open();
    expect(await look("#rpm")).toEqual({
      all: false,
      rows: [
        { commits: ["Paint the shelf"], actions: 0, folds: [], inSight: true },
      ],
    });

    const cards = Array.from({ length: 9 }, () => randomUUID());
    for (const [n, id] of cards.entries())
      await post("/projects/" + project + "/tasks", {
        id,
        text: "Shelf " + (n + 1) + " holds 20 kg",
      });
    const big = reply(
      3,
      "All shelves hold.",
      [1, 2, 3, 4, 5, 6].map((n) => commit("Fix shelf " + n)),
      cards,
    );
    for (const [n, name] of [
      "Oil the door",
      "Sand the floor",
      "Cut the board",
      "Drill the wall",
    ].entries())
      reply(6 + n, "Done.", [commit(name)]);
    await open();
    const listed = await look("#rpm");
    if (process.env.SHOT_DIR) {
      await page.$eval("[data-overview=changed]", (e) =>
        e.scrollIntoView({ block: "center" }),
      );
      await page.screenshot({
        path: process.env.SHOT_DIR + "/what-changed.png",
      });
    }
    expect(listed.all).toBe(true);
    // The history of a project has a pane of its own, so all six are in it.
    expect(listed.rows.length).toBe(6);
    expect(listed.rows[0]).toEqual({
      commits: ["Fix shelf 1", "Fix shelf 2", "Fix shelf 3"],
      actions: 6,
      folds: ["3 more commits", "3 more actions"],
      inSight: true,
    });
    // How many rows fit depends on the fonts of the computer, so only their order is fixed.
    expect(listed.rows[1]).toMatchObject({ commits: ["Paint the shelf"] });

    await page.click("[data-change-more$=actions] summary");
    await page.waitForFunction(
      (id) =>
        [
          ...document.querySelectorAll(
            "[data-change=" + JSON.stringify(id) + "] .turn-produced a",
          ),
        ].every((e) => e.checkVisibility()),
      {},
      big,
    );
    await page.click("[data-overview=changed] [data-open-list]");
    await page.waitForSelector("#list-window .change-row", { visible: true });
    const full = await look("#list-window");
    expect(full.rows.length).toBe(6);
    // What was unfolded on the page is unfolded in the window too.
    expect(full.rows[0]!.actions).toBe(9);
    await page.keyboard.press("Escape");
    await page.waitForSelector("#list-window", { hidden: true });

    // Owner 31 Dec: branches as cards on the left, history on the right; a history item opens in a modal, a branch as its page.
    await page.setViewport({ width: 1440, height: 900 });
    await open();
    const sides = await page.evaluate(() => {
      const box = (s: string) =>
        document.querySelector(s)!.getBoundingClientRect();
      return {
        apart: box(".project-history").left - box(".project-work").right,
        edge: Math.round(innerWidth - box(".project-history").right),
        columns: new Set(
          [...document.querySelectorAll(".board-task-card")].map((e) =>
            Math.round(e.getBoundingClientRect().left),
          ),
        ).size,
        messages: !!document.querySelector("[data-open-list=messages]"),
      };
    });
    expect(sides.apart).toBeGreaterThanOrEqual(0);
    expect(sides.edge).toBe(0);
    expect(sides.columns).toBeGreaterThan(1);
    expect(sides.messages).toBe(false);
    for (const [item, shown] of [
      ["[data-change-commit]", "#panel iframe"],
      ["a.change-reply", "#panel .trace [data-chapter], #panel .trace pre"],
    ] as const) {
      await page.click(".project-history " + item);
      await page.waitForSelector(shown, { visible: true });
      expect(
        await page.evaluate(() => [
          document.getElementById("panel")!.getAttribute("aria-modal"),
          document.getElementById("pveil")!.hidden,
        ]),
      ).toEqual(["true", false]);
      await page.click("#pclose");
      await page.waitForSelector("#panel", { hidden: true });
    }
    const card = await page.$eval(
      ".board-task-card",
      (e) => (e as HTMLElement).dataset.taskId!,
    );
    await page.click(".board-task-card .task-card-title");
    await page.waitForSelector(".task-detail", { visible: true });
    expect(new URL(page.url()).searchParams.get("card")).toBe(card);

    // A branch without a short name heads the window of its changes with its own words, not with its project.
    for (const [name, width, height] of [
      ["wide", 1440, 900],
      ["phone", 390, 844],
    ] as const) {
      await page.setViewport({ width, height });
      await page.locator('.branch-head [data-open-list="changed"]').click();
      await page.waitForSelector("#list-window .change-row", { visible: true });
      expect(await page.$eval("#list-window h2", (e) => e.textContent)).toMatch(
        /^What changed · Shelf \d holds 20 kg$/,
      );
      if (process.env.SHOT_DIR)
        await page.screenshot({
          path: (process.env.SHOT_DIR +
            "/branch-changes-" +
            name +
            ".png") as `${string}.png`,
        });
      await page.keyboard.press("Escape");
      await page.waitForSelector("#list-window", { hidden: true });
      if (process.env.SHOT_DIR)
        await page.screenshot({
          path: (process.env.SHOT_DIR +
            "/branch-top-" +
            name +
            ".png") as `${string}.png`,
        });
    }
  });
}, 90_000);
