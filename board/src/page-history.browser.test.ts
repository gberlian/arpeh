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
        { encoding: "utf8" },
      ).trim();
    appendFileSync(
      team + "/GOALS.md",
      "\n\n**Ultimate Vision:** Daily bread\n**Ultimate Purpose:** Feed the town\n",
    );
    git(team, "init", "-q");
    git(team, "add", "-f", "GOALS.md");
    git(team, "commit", "-qm", "Plan the bakery");
    for (let i = 1; i <= 50; i++)
      git(team, "commit", "-qm", "Batch " + i, "--allow-empty");
    expect(
      (
        await post("/projects/" + project + "/edit", {
          expectations: "Fresh rolls every morning",
          purpose: "Bake for the market",
        })
      ).ok,
    ).toBe(true);
    git(dir, "commit", "-qm", "Repair the oven", "--allow-empty");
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
            scroll: history.scrollHeight > history.clientHeight + 2,
            overflow: document.body.scrollWidth > innerWidth,
          };
        }, ws);
        console.log(name, view);
        expect(view).toMatchObject({
          below: true,
          aligned: true,
          scroll: false,
          overflow: false,
        });
        for (const value of ws
          ? ["Daily bread", "Feed the town"]
          : ["Fresh rolls every morning", "Bake for the market"])
          expect(view.brief).toContain(value);
        expect(view.text).not.toMatch(
          /Decisions|Documents|Projects|New branch|does not work/,
        );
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
          (s: string) => document.body.innerText.includes(s),
          {},
          ws ? "Batch 50" : "Repair the oven",
        );
        await p.click("#pclose");
      }
    }
  });
}, 110000);
