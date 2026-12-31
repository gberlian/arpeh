import { expect, test } from "bun:test";
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { withTeam } from "./shared-chat-fixture.ts";

test("the tree stays put and shows the new destination before a slow workspace answers", async () => {
  await withTeam(
    async ({ browser, owner, project, post, dir }) => {
      // An owner response must not be reused for a different permission set.
      const { boardTree } = await import("./board-tree.ts");
      const tree = (scope: string[] | null, tag = "") =>
        boardTree(
          { headers: new Headers({ "if-none-match": tag }) },
          dir + "/workspaces",
          scope,
          "reader",
          { since: "", chats: {} },
        );
      const full = await tree(null);
      const tag = full.headers.get("etag")!;
      expect((await full.json()).workspaces.length).toBe(2);
      expect((await tree(null, tag)).status).toBe(304);
      const limited = await tree(["team"], tag);
      expect(
        (await limited.json()).workspaces.map((w: { ray: string }) => w.ray),
      ).toEqual(["team"]);
      expect((await (await tree([], tag)).json()).workspaces).toEqual([]);
      const page = await browser.newPage(),
        errors: string[] = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      page.setDefaultTimeout(20000);
      await page.setViewport({ width: 1440, height: 900 });
      const card = crypto.randomUUID(),
        demo = "team/" + project,
        oven = demo + "/" + card;
      await post("/projects/" + project + "/tasks", {
        id: card,
        name: "Oven heat",
        text: "The oven heats up",
      });
      const row = (key: string) => `a[data-tree="${key}"]`;
      const shot = async (name: string) => {
        if (process.env.SHOT_DIR)
          await page.screenshot({
            path: `${process.env.SHOT_DIR}/${name}.png`,
          });
      };
      for (const tool of ["projects", "decisions", "stats", "sharing"]) {
        await page.goto(owner + "/board/" + tool, {
          waitUntil: "domcontentloaded",
        });
        await page.waitForSelector(row("team"), { visible: true });
        const geometry = await page.evaluate(() => [
          document.getElementById("board-tree")!.offsetWidth,
          document.querySelector(".board-wide")!.getBoundingClientRect().left,
        ]);
        console.log(tool, geometry);
        expect(geometry).toEqual([290, 290]);
        if (tool === "projects") await shot("home");
      }
      await page.evaluateOnNewDocument(() => {
        const w = window as any,
          original = window.fetch;
        const blocked = new Promise<void>((resolve) => {
          w.release = resolve;
        });
        w.fetch = async (...args: Parameters<typeof fetch>) => {
          const url = String(args[0]);
          const result = await original(...args);
          if (/\/(?:rays|board\/project)\/side\b/.test(url)) {
            w.blocked = true;
            await blocked;
            w.finished = true;
          }
          return result;
        };
      });
      await page.goto(owner + "/board/p/team?project=" + project, {
        waitUntil: "domcontentloaded",
      });
      await page.waitForSelector(row(oven), { visible: true });
      await page.waitForSelector(".tree-new", { visible: true });
      await page.waitForSelector(".delivery-project", { visible: true });
      const frames = await page.evaluate(
        async (keys) => {
          const tree = document.querySelector("#board-tree")!,
            list = tree.querySelector(".tree-list")!,
            footer = tree.querySelector(".tree-new")!;
          const read = () => [
            tree.getBoundingClientRect().left,
            tree.clientWidth,
            list.clientHeight,
            list.scrollTop,
            footer.getBoundingClientRect().top,
          ];
          const start = read(),
            samples = [];
          for (const key of keys) {
            const t = performance.now();
            tree
              .querySelector<HTMLAnchorElement>(`a[data-tree="${key}"]`)!
              .click();
            const ms = Math.round(performance.now() - t);
            await new Promise(requestAnimationFrame);
            const pane = document.querySelector<HTMLElement>(
              key.split("/").length === 3 ? ".project-details" : "#rpm",
            )!;
            samples.push({
              ms,
              stationary:
                tree.isConnected &&
                list.isConnected &&
                footer.isConnected &&
                String(read()) === String(start),
              current:
                tree.querySelector<HTMLAnchorElement>("a[aria-current=page]")
                  ?.dataset.tree === key,
              visible:
                pane.clientHeight > 0 &&
                !!pane.innerText.trim() &&
                getComputedStyle(pane).opacity === "1",
              name: pane.innerText.trim().slice(0, 35),
              actual: read(),
            });
          }
          return samples;
        },
        [oven, demo, "team", "side"],
      );
      console.log(JSON.stringify(frames));
      await page.waitForFunction(() => (window as any).blocked);
      await shot("waiting");
      expect(frames.every((f) => f.stationary && f.current && f.visible)).toBe(
        true,
      );
      expect(frames.at(-1)?.name).toContain("Side");
      await page.click(row(oven));
      await page.waitForSelector("#chat-text", { visible: true });
      await page.type("#chat-text", "remember me");
      await page.evaluate(() => (window as any).release());
      await page.waitForFunction(() => (window as any).finished);
      await page.click(row(demo));
      await page.goBack();
      await page.waitForSelector("#chat-text", { visible: true });
      await shot("back");
      expect(
        await page.$eval("#chat-text", (e) => (e as HTMLTextAreaElement).value),
      ).toBe("remember me");
      expect(errors).toEqual([]);
    },
    {
      prepare(dir) {
        const root = dir + "/workspaces/",
          dest = root + "side/.board/";
        mkdirSync(dest, { recursive: true });
        writeFileSync(root + "side/GOALS.md", "# Side");
        for (const f of ["harness.json", "model-catalog.json"])
          cpSync(root + "team/.board/" + f, dest + f);
        return {};
      },
    },
  );
}, 120_000);
