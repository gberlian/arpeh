import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { dirname } from "node:path";
import { withTeam } from "./shared-chat-fixture";

test("one column on desktop and phone, workspace log and project log never mixed", async () => {
  await withTeam(async ({ owner, browser, board, project, post }) => {
    const team = dirname(board);
    const projects = (
      await (await fetch(owner + "/api/rays/team/projects")).json()
    ).projects;
    const dir = projects.find(
      (x: { id: string }) => x.id === project,
    ).repository;
    const git = (dir: string, ...args: string[]) =>
      execFileSync(
        "git",
        [
          "-C",
          dir,
          "-c",
          "user.name=Test",
          "-c",
          "user.email=t@example.test",
          ...args,
        ],
        {
          encoding: "utf8",
          env: args.includes("Batch 50")
            ? {
                ...process.env,
                GIT_COMMITTER_DATE: new Date(
                  Date.now() - 3700000,
                ).toISOString(),
              }
            : process.env,
        },
      ).trim();
    appendFileSync(
      team + "/GOALS.md",
      "\n\n**Ultimate Vision:** Daily bread\n**Ultimate Purpose:** Feed the town\n",
    );
    git(team, "init", "-q");
    git(team, "add", "-f", "GOALS.md");
    git(team, "commit", "-qm", "Plan the bakery");
    for (let i = 1; i < 50; i++)
      git(team, "commit", "-qm", "Batch " + i, "--allow-empty");
    expect(
      (
        await post("/projects/" + project + "/edit", {
          expectations: "Fresh rolls every morning",
          purpose: "Bake for the market",
        })
      ).ok,
    ).toBe(true);
    const files = Array.from({ length: 7 }, (_, i) => `tray-${i}.txt`);
    for (const [folder, subject, word] of [
      [team, "Batch 50", "Bread"],
      [dir, "Repair the oven", "Rolls"],
    ] as const) {
      appendFileSync(
        folder + "/oven [1].txt",
        word + " at 140 degrees\n" + "line\n".repeat(100),
      );
      appendFileSync(folder + "/other.txt", "Only in the other file\n");
      for (const file of files) appendFileSync(folder + "/" + file, word);
      git(folder, "add", "-f", "oven [1].txt", "other.txt", ...files);
      git(folder, "commit", "-qm", subject);
    }
    const p = await browser.newPage();
    p.setDefaultTimeout(18000);
    p.on("pageerror", (e) => console.error(e));
    for (const width of [1440, 390]) {
      await p.setViewport({ width, height: 800 });
      for (const ws of [true, false]) {
        await p.goto(
          owner + "/board/p/team" + (ws ? "" : "?project=" + project),
          { waitUntil: "domcontentloaded" },
        );
        await p.waitForSelector(".project-history [data-change-commit]", {
          visible: true,
        });
        const name = (ws ? "workspace" : "project") + "-" + width;
        if (process.env.SHOT_DIR)
          await p.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` });
        const view = await p.evaluate((ws) => {
          const get = (s: string) => document.querySelector<HTMLElement>(s)!;
          const intro = get(ws ? "#workspace-intro" : ".project-context"),
            history = get(".project-history");
          const a = intro.getBoundingClientRect(),
            b = history.getBoundingClientRect();
          return {
            brief: intro.innerText,
            text: get(".main-pane").innerText.slice(0, 300),
            below: b.top >= a.bottom,
            aligned:
              Math.abs(
                get(
                  ws ? "#workspace-brief" : ".project-context",
                ).getBoundingClientRect().left - b.left,
              ) < 2,
            fullWidth:
              Math.abs(
                b.right -
                  get(
                    ws ? "#workspace-brief" : ".project-lead",
                  ).getBoundingClientRect().right,
              ) < 2,
            scroll: history.scrollHeight > history.clientHeight + 2,
            overflow: document.body.scrollWidth > innerWidth,
          };
        }, ws);
        console.log(name, view);
        expect(view).toMatchObject({
          below: true,
          aligned: true,
          fullWidth: true,
          scroll: false,
          overflow: false,
        });
        for (const value of ws
          ? ["Daily bread", "Feed the town"]
          : ["Fresh rolls every morning", "Bake for the market"])
          expect(view.brief).toContain(value);
        expect(view.text).not.toMatch(
          /Decisions|Documents|Projects|does not work/,
        );
        if (ws) expect(view.text).not.toContain("New branch");
        else expect(view.text).toContain("New branch");
        expect(view.text).not.toMatch(
          /Workspace tools|Branches & tools|\bLists\b/,
        );
        if (ws) expect(await p.$(".ws-board summary")).toBeNull();
        else {
          const menu = "#agent-menu-trigger.project-lists > summary";
          expect(await p.$eval(menu, (e) => e.textContent)).toBe("⋯");
          await p.click(menu);
          await p.waitForSelector("#project-contents .page-facts", {
            visible: true,
          });
          await p.click(menu);
          await p.waitForSelector("#project-contents", { hidden: true });
        }
        const stamp = await p.$eval(".commit-time", (e) => [
          e.textContent,
          e.getAttribute("title"),
        ]);
        if (ws) expect(stamp[0]).toBe("1 hr ago");
        else expect(stamp[0]).toMatch(/just now|min ago/);
        expect(stamp[1]).toBeTruthy();
        const first = ".project-history .history-commit:first-child",
          badge = first + " [data-history-file='oven [1].txt']";
        expect(
          await p.$$eval(
            ".project-history .change-row:first-child [data-history-file]",
            (a) =>
              a.filter((x) => x.checkVisibility()).map((x) => x.textContent),
          ),
        ).toEqual(["other.txt", "oven [1].txt", ...files]);
        const word = ws ? "Bread" : "Rolls";
        await p.hover(badge);
        const top = () => p.$eval(badge, (e) => e.getBoundingClientRect().top);
        const before = await top();
        await p.mouse.wheel({ deltaY: 95 });
        await p.waitForSelector(".history-preview .added", { visible: true });
        const diff = await p.$eval(".history-preview", (e) => e.textContent);
        expect(diff).toContain("+" + word + " at 140 degrees");
        expect(diff).not.toContain("Only in the other file");
        if (process.env.SHOT_DIR)
          await p.screenshot({
            path: `${process.env.SHOT_DIR}/${name}-diff.png`,
          });
        expect(await top()).toBe(before);
        expect(
          await p.$eval(".history-preview", (e) => e.scrollTop),
        ).toBeGreaterThan(0);
        await p.mouse.wheel({ deltaY: 140 });
        await p.waitForFunction(
          () => document.querySelector(".history-preview")!.scrollTop > 95,
        );
        expect(await top()).toBe(before);
        const scroll = await p.$eval(".history-preview", (e) => e.scrollTop);
        await p.hover(".history-preview");
        await p.mouse.wheel({ deltaY: 140 });
        await p.waitForFunction(
          (n) => document.querySelector(".history-preview")!.scrollTop > n,
          {},
          scroll,
        );
        expect(await top()).toBe(before);
        await p.keyboard.press("Escape");
        await p.waitForSelector(".history-preview", { hidden: true });
        await p.focus(badge);
        await p.waitForSelector(".history-preview .added", { visible: true });
        await p.click(badge);
        const fileFrame = await (await p.waitForSelector(
          "#panel[aria-modal=true] iframe",
          { visible: true },
        ))!.contentFrame();
        await fileFrame!.waitForFunction(
          (w: string) => document.body?.innerText.includes(w),
          {},
          word,
        );
        expect(
          await fileFrame!.evaluate(() => document.body.innerText),
        ).not.toContain("Only in the other file");
        await p.click("#pclose");
        if (ws) {
          const n = Number(git(team, "rev-list", "--count", "HEAD"));
          console.log("Expect", n, "commits");
          await p.click("[data-more-history]");
          await p.waitForSelector("[data-more-history]", { hidden: true });
          console.log(
            "Found",
            await p.$$eval("[data-change-commit]", (a) => a.length),
          );
        }
        expect(
          await p.$$eval(".project-history [data-change-commit]", (a) =>
            a.map((c) => c.textContent),
          ),
        ).toEqual(git(ws ? team : dir, "log", "--format=%s").split("\n"));
        await p.click("[data-change-commit]");
        const frame = await (await p.waitForSelector(
          "#panel[aria-modal=true] iframe",
          { visible: true },
        ))!.contentFrame();
        await frame!.waitForFunction(
          (s: string) => document.body?.innerText.includes(s),
          {},
          ws ? "Batch 50" : "Repair the oven",
        );
        await p.click("#pclose");
      }
    }
  });
}, 110000);
