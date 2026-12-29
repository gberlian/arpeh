// Owner 29 Dec: the personal agent stands at the right of every page and keeps its words and draft while the page changes.
import { expect, test } from "bun:test";
import { withTeam } from "./shared-chat-fixture.ts";

test("the personal agent stays at the right while the page beside it changes", async () => {
  await withTeam(async ({ owner, browser, project, claude }) => {
    const page = await browser.newPage(),
      errors: string[] = [],
      asked: Record<string, number> = {};
    page.setDefaultTimeout(15000);
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("request", (r) => {
      if (!r.frame() || r.frame() === page.mainFrame()) return;
      const at = r.method() + " " + new URL(r.url()).pathname;
      asked[at] = (asked[at] ?? 0) + 1;
    });
    const shot = async (name: string) => {
      if (process.env.SHOT_DIR)
        await page.screenshot({
          path: (process.env.SHOT_DIR + "/" + name + ".png") as `${string}.png`,
        });
    };
    await page.setViewport({ width: 1440, height: 900 });
    await page.goto(owner + "/board/p/team?project=" + project);
    const agent = (await (await page.waitForSelector("#personal-pane iframe", {
      visible: true,
    }))!.contentFrame())!;
    await agent.waitForSelector("#chat-text", { visible: true });
    await agent.waitForSelector("#parallel-model[data-chat]:not(:disabled)");
    await Promise.all([
      page.waitForResponse(
        (r) => r.url().endsWith("/model") && r.request().method() === "POST",
      ),
      agent.select("#parallel-model", claude),
    ]);
    await agent.waitForSelector("#parallel-model:not(:disabled)");
    await agent.type("#chat-text", "how is it going?");
    await page.keyboard.press("Enter");
    await agent.waitForFunction(() =>
      document.querySelector(".chat")!.textContent!.includes("answered by"),
    );
    await agent.type("#chat-text", "half a thought");
    await agent.evaluate(() => {
      (window as any).kept = true;
    });
    const look = async () => ({
      ...(await page.evaluate(() => {
        const box = (s: string) =>
          document.querySelector(s)!.getBoundingClientRect();
        return {
          left: Math.round(box("#personal-pane").left),
          right: Math.round(box("#personal-pane").right),
          page: Math.round(box("#project-layout").width),
          tree: Math.round(box("#board-tree").right),
          wider: document.documentElement.scrollWidth - innerWidth,
        };
      })),
      ...(await agent.evaluate(() => ({
        kept: !!(window as any).kept,
        draft: document.querySelector<HTMLTextAreaElement>("#chat-text")!.value,
        said: document
          .querySelector("#parallel-log")!
          .textContent!.includes("how is it going?"),
        inside: document.documentElement.scrollWidth - innerWidth,
      }))),
    });
    const steady = {
      right: 1440,
      wider: 0,
      kept: true,
      draft: "half a thought",
      said: true,
      inside: 0,
    };
    const onProject = await look();
    console.log("project", JSON.stringify(onProject));
    await shot("project-1440");
    expect(onProject).toMatchObject(steady);
    expect(onProject.page).toBeGreaterThan(600);

    await page.click("a[data-tree=team]");
    await page.waitForFunction(() => !location.search.includes("project="));
    await Bun.sleep(700);
    const onWorkspace = await look();
    console.log("workspace", JSON.stringify(onWorkspace));
    await shot("workspace-1440");
    expect(onWorkspace).toMatchObject(steady);

    // A link in the conversation opens in the page beside it.
    await agent.evaluate((href) => {
      const link = document.createElement("a");
      link.href = href;
      link.textContent = "the project";
      link.id = "probe-link";
      link.style.cssText = "position:fixed;top:120px;left:20px;z-index:99";
      document.querySelector("#parallel-log")!.append(link);
      link.click();
      link.remove();
    }, "/board/p/team?project=" + project);
    await page.waitForFunction(() => location.search.includes("project="));
    expect(await look()).toMatchObject(steady);

    // The button gives the same conversation the page's room too, and Back returns.
    await page.click("[data-tree-personal]");
    await page.waitForFunction(() => location.search.includes("personal=1"));
    const large = await look();
    console.log("large", JSON.stringify(large));
    await shot("large-1440");
    expect(large).toMatchObject({ ...steady, left: large.tree, page: 0 });
    await page.goBack();
    await page.waitForFunction(() => !location.search.includes("personal=1"));
    expect((await look()).left).toBe(onProject.left);

    for (const width of [1200, 1920]) {
      await page.setViewport({ width, height: 900 });
      await Bun.sleep(700);
      const seen = await look();
      console.log(width, JSON.stringify(seen));
      await shot("project-" + width);
      expect(seen).toMatchObject({ ...steady, right: width });
    }
    for (const key of Object.keys(asked)) delete asked[key];
    await Bun.sleep(6000);
    console.log("asked by the pane in 6 s", JSON.stringify(asked));

    await page.setViewport({ width: 1100, height: 900 });
    await page.waitForFunction(
      () => !document.querySelector("#personal-pane iframe"),
    );
    await page.click("[data-tree-personal]");
    await page.waitForFunction(() => document.querySelector(".personal-view"));
    await page.waitForFunction(
      () =>
        document.querySelector<HTMLTextAreaElement>("#chat-text")!.value ===
        "half a thought",
    );
    expect(errors).toEqual([]);
  });
}, 120000);
