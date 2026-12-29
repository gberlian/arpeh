// Owner 29 Dec: the personal agent stands at the right of every page and keeps its words and draft while the page changes.
import { expect, test } from "bun:test";
import { withTeam } from "./shared-chat-fixture.ts";

test("the personal agent stays at the right while the page beside it changes", async () => {
  await withTeam(async ({ owner, browser, project, claude, post }) => {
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

    // A requirement is one page to read and quote from; the only message box is the personal agent's.
    // Owner 29 Dec: a command's own agent is started by a button and has no message box; the personal agent stays.
    const followed = async () => {
      await page.waitForSelector(".task-detail [data-improve]", {
        visible: true,
      });
      expect(
        await page.$eval(
          "#chat-compose",
          (e) => (e as HTMLElement).offsetHeight,
        ),
      ).toBe(0);
    };
    const card = crypto.randomUUID();
    await post("/projects/" + project + "/tasks", {
      id: card,
      text: "The door opens",
      name: "Door opens",
    });
    const row = 'a[data-tree="team/' + project + "/" + card + '"]';
    await page.waitForSelector(row, { visible: true, timeout: 30000 });
    await page.click(row);
    await page.waitForFunction((id) => location.search.includes(id), {}, card);
    await followed();
    await page.waitForSelector(".task-detail", { visible: true });
    const boxes = () =>
      page.evaluate(() =>
        ["#chat-compose", "#project-detail-tabs"].map(
          (s) => document.querySelector(s)!.getClientRects().length,
        ),
      );
    expect(await boxes()).toEqual([0, 0]);
    const words = (await (await page.waitForSelector(
      ".task-words .inline-value",
      { visible: true },
    ))!.boundingBox())!;
    await page.mouse.move(words.x + 1, words.y + words.height / 2);
    await page.mouse.down();
    await page.mouse.move(
      words.x + words.width - 1,
      words.y + words.height / 2,
      { steps: 8 },
    );
    await page.mouse.up();
    // Selecting the words does not start editing them.
    expect(await page.$("#project-details .inline-input")).toBeNull();
    await page.waitForSelector("#quote-selection", { visible: true });
    await shot("requirement-select");
    await page.click("#quote-selection");
    await agent.waitForFunction(() =>
      document
        .querySelector("#chat-quotes")!
        .textContent!.includes("The door opens"),
    );
    console.log(
      "quoted",
      await agent.$eval("#chat-quotes", (e) => e.textContent),
    );
    const onCard = await look();
    console.log("requirement", JSON.stringify(onCard));
    await shot("requirement-1440");
    expect(onCard).toMatchObject(steady);
    // Its own messages stand under it; a whole reply goes to the personal agent with one press.
    const topic = (await (
      await post("/projects/" + project + "/topics", { card })
    ).json()) as { id: string };
    expect(
      (
        await post("/chats/" + topic.id, {
          id: crypto.randomUUID(),
          text: "Oil the hinges",
          once: true,
          model: claude,
          effort: "high",
        })
      ).status,
    ).toBeLessThan(300);
    await page
      .waitForFunction(
        () => {
          const log = document.querySelector("#parallel-log")!;
          return (
            log.getClientRects().length > 0 &&
            log.textContent!.includes("Oil the hinges") &&
            log.textContent!.includes("answered by")
          );
        },
        { timeout: 30000 },
      )
      .catch(async (error) => {
        await shot("requirement-stuck");
        console.log(
          "stuck",
          await page.evaluate(() => ({
            at: location.search,
            layout: document.querySelector("#project-layout")!.className,
            shown: document.querySelector("#parallel-log")!.getClientRects()
              .length,
            log: document
              .querySelector("#parallel-log")!
              .textContent!.slice(0, 600),
          })),
        );
        throw error;
      });
    await shot("requirement-messages");
    expect(await boxes()).toEqual([0, 0]);
    await page.locator("#parallel-log .turn.session .quote-whole").click();
    await agent.waitForFunction(() =>
      document
        .querySelector("#chat-quotes")!
        .textContent!.includes("answered by"),
    );
    console.log(
      "quoted reply",
      await agent.$eval("#chat-quotes", (e) => e.textContent),
    );
    await shot("requirement-quoted-reply");
    await page.setViewport({ width: 1920, height: 900 });
    await followed();
    expect(await boxes()).toEqual([0, 0]);
    await shot("requirement-1920");
    expect(await look()).toMatchObject({ ...steady, right: 1920 });
    await page.setViewport({ width: 1440, height: 900 });
    await page.click('a[data-tree="team/' + project + '"]');
    await page.waitForFunction((id) => !location.search.includes(id), {}, card);
    await Bun.sleep(700);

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
    // It was open as text in the pane, so it is text here too.
    expect(await page.$(".voice-view")).toBeNull();
    // On a phone it is one press away from every page.
    const phone = await browser.newPage();
    phone.setDefaultTimeout(15000);
    phone.on("pageerror", (e) => errors.push(String(e)));
    await phone.setViewport({ width: 390, height: 844 });
    for (const [name, at] of [
      ["workspace", ""],
      ["project", "?project=" + project],
      ["requirement", "?project=" + project + "&card=" + card],
    ]) {
      await phone.goto(owner + "/board/p/team" + at);
      await phone.waitForFunction(() => !!(window as any).__arpehPage);
      await phone.waitForSelector("#personal-open", { visible: true });
      await Bun.sleep(700);
      if (process.env.SHOT_DIR)
        await phone.screenshot({
          path: (process.env.SHOT_DIR +
            "/phone-" +
            name +
            ".png") as `${string}.png`,
        });
      expect(
        await phone.evaluate(() => {
          const box = document
            .querySelector("#personal-open")!
            .getBoundingClientRect();
          return [
            box.left >= 0 && box.right <= innerWidth,
            document.documentElement.scrollWidth - innerWidth,
          ];
        }),
      ).toEqual([true, 0]);
      await phone.click("#personal-open");
      await phone.waitForSelector("#voice-press:not(:disabled)", {
        visible: true,
      });
      expect(await phone.$eval(".chat-title", (e) => e.textContent)).toBe(
        "Personal agent",
      );
    }
    if (process.env.SHOT_DIR)
      await phone.screenshot({
        path: (process.env.SHOT_DIR + "/phone-agent.png") as `${string}.png`,
      });
    expect(errors).toEqual([]);
  });
}, 120000);
