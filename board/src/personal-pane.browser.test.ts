// Owner 31 Dec: the personal agent is a messenger in the bottom right corner and keeps its words and draft while the page changes.
import { expect, test } from "bun:test";
import { messageBox } from "./personal-agent-fixture.ts";
import { withTeam } from "./shared-chat-fixture.ts";

test("the personal agent stays in the bottom right corner while the page under it changes", async () => {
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
    // Closed at first: only its button stands in the corner, and the page has all the room beside the tree.
    await page.waitForSelector("#personal-open", { visible: true });
    await page.waitForSelector("#personal-pane iframe");
    await Bun.sleep(700);
    await shot("closed-1440");
    expect(
      await page.evaluate(() => {
        const button = document
          .querySelector("#personal-open")!
          .getBoundingClientRect();
        return {
          right: innerWidth - button.right,
          bottom: innerHeight - button.bottom,
          window: getComputedStyle(document.querySelector("#personal-pane")!)
            .visibility,
          page: Math.round(
            document.querySelector("#project-layout")!.getBoundingClientRect()
              .right,
          ),
        };
      }),
    ).toEqual({ right: 20, bottom: 20, window: "hidden", page: 1440 });
    const agent = await messageBox(page);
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
    // An answer that comes while the window is closed is counted on the button until it is opened.
    await agent.type("#chat-text", "and now?");
    await page.click("#personal-open");
    await page.waitForSelector("#personal-pane:not(.open)");
    await agent.evaluate(() =>
      document.querySelector<HTMLFormElement>("#chat-compose")!.requestSubmit(),
    );
    await page.waitForSelector("#personal-open b", { visible: true });
    await shot("answer-closed-1440");
    expect(
      await page.$eval("#personal-open", (e) => [
        e.querySelector("b")!.textContent,
        e.getAttribute("aria-label"),
      ]),
    ).toEqual(["1", "Personal agent, new answer"]);
    await page.click("#personal-open");
    await page.waitForSelector("#personal-pane.open", { visible: true });
    expect(
      await page.$eval("#personal-open b", (e) => (e as HTMLElement).hidden),
    ).toBe(true);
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
        draft: [
          ...document.querySelectorAll<HTMLTextAreaElement>(
            "#chat-lines textarea",
          ),
        ]
          .map((e) => e.value)
          .filter(Boolean)
          .join("\n"),
        said: document
          .querySelector("#parallel-log")!
          .textContent!.includes("how is it going?"),
        inside: document.documentElement.scrollWidth - innerWidth,
      }))),
    });
    const steady = {
      right: 1420,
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
    expect(onProject.tree + onProject.page).toBe(1440);
    // Every link of the page can be pressed while the window is open.
    await page.waitForSelector(".project-lists > summary", { visible: true });
    if (!(await page.$(".project-lists[open]")))
      await page.click(".project-lists > summary");
    for (const width of [1000, 1440]) {
      await page.setViewport({ width, height: 900 });
      await Bun.sleep(400);
      const links = await page.$$eval(".page-facts button", (all) =>
        all.map((e) => {
          const r = e.getBoundingClientRect(),
            top = document.elementFromPoint(
              r.x + r.width / 2,
              r.y + r.height / 2,
            );
          return [e.textContent, !!top && e.contains(top)];
        }),
      );
      expect(links.length).toBeGreaterThan(0);
      // However many links a project has, their row ends where the window begins.
      expect(
        await page.evaluate(() => {
          const row = document.querySelector(".page-facts")!;
          return (
            row.getBoundingClientRect().right -
            parseFloat(getComputedStyle(row).paddingRight) -
            document.querySelector("#personal-pane")!.getBoundingClientRect()
              .left
          );
        }),
      ).toBeLessThanOrEqual(0);
      expect(links.filter(([, pressable]) => !pressable)).toEqual([]);
    }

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

    // Owner 31 Dec: a branch has a chat of its own, with its message box; the personal agent stays.
    const followed = async () => {
      await page.waitForSelector(".task-detail [data-improve]", {
        visible: true,
      });
      expect(
        await page.$eval(
          "#chat-compose",
          (e) => (e as HTMLElement).offsetHeight,
        ),
      ).toBeGreaterThan(0);
    };
    const card = crypto.randomUUID();
    await post("/projects/" + project + "/tasks", {
      id: card,
      text: "The door opens",
      name: "Door opens",
    });
    await page.waitForSelector(".project-lists > summary", { visible: true });
    if (!(await page.$(".project-lists[open]")))
      await page.click(".project-lists > summary");
    const row = `[data-task-id="${card}"] .task-card-title`;
    await page.waitForSelector(row, { visible: true, timeout: 30000 });
    await page.click(row);
    await page.waitForFunction(
      () => new URL(location.href).searchParams.get("card") === "door-opens",
    );
    await followed();
    await page.waitForSelector(".task-detail", { visible: true });
    // The open window never lies on the message box of the branch, beside its page or under it.
    for (const width of [1920, 1280, 1000, 1440]) {
      await page.setViewport({ width, height: 900 });
      await Bun.sleep(500);
      expect(
        await page.evaluate(() => {
          const box = document.querySelector("#chat-compose")!,
            pane = document.querySelector("#personal-pane")!;
          return {
            open: pane.classList.contains("open"),
            above:
              pane.getBoundingClientRect().bottom <=
              box.getBoundingClientRect().top,
            covered: ["#chat-text", "#chat-send"].filter((s) => {
              const r = document.querySelector(s)!.getBoundingClientRect();
              return !document
                .elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
                ?.closest("#chat-compose");
            }),
          };
        }),
      ).toEqual({ open: true, above: true, covered: [] });
    }
    const boxes = () =>
      page.evaluate(() =>
        ["#chat-compose", "#project-detail-tabs"].map(
          (s) => document.querySelector(s)!.getClientRects().length,
        ),
      );
    expect(await boxes()).toEqual([1, 0]);
    await page.click("#personal-open");
    await page.waitForSelector("#personal-pane:not(.open)");
    // A selection that grew after the button appeared is quoted as it stands at the press, not as it was first read.
    const select = (whole: boolean) =>
      page.evaluate((whole) => {
        const words = document
          .createTreeWalker(
            document.querySelector(".task-words .inline-value")!,
            NodeFilter.SHOW_TEXT,
          )
          .nextNode()!;
        getSelection()!.setBaseAndExtent(
          words,
          0,
          words,
          whole ? words.nodeValue!.length : 2,
        );
        if (whole) document.getElementById("quote-selection")!.click();
      }, whole);
    await page.waitForSelector(".task-words .inline-value", { visible: true });
    await select(false);
    await page.waitForSelector("#quote-selection", { visible: true });
    await select(true);
    await agent.waitForSelector("#chat-quotes .quote-words");
    expect(
      await agent.$eval("#chat-quotes .quote-words", (e) => e.textContent),
    ).toBe("The door opens");
    await agent.click('#chat-quotes button[aria-label="Remove quote 1"]');
    await page.click("#personal-open");
    await page.waitForSelector("#personal-pane:not(.open)");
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
    // Quoting opens the window.
    await page.waitForSelector("#personal-pane.open", { visible: true });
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
    // Its own messages stand under it; a whole reply goes into the branch's own message box with one press.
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
    expect(await boxes()).toEqual([1, 0]);
    await page.click("#personal-open");
    await page.waitForSelector("#personal-pane:not(.open)");
    await page.locator("#parallel-log .turn.session .quote-whole").click();
    await page.waitForFunction(() =>
      document
        .querySelector("#chat-quotes")!
        .textContent!.includes("answered by"),
    );
    console.log(
      "quoted reply",
      await page.$eval("#chat-quotes", (e) => e.textContent),
    );
    await shot("requirement-quoted-reply");
    await page.setViewport({ width: 1920, height: 900 });
    await followed();
    expect(await boxes()).toEqual([1, 0]);
    await shot("requirement-1920");
    expect(await look()).toMatchObject({ ...steady, right: 1900 });
    await page.setViewport({ width: 1440, height: 900 });
    await page.click('a[data-tree="team/' + project + '"]');
    await page.waitForFunction(
      () => !new URL(location.href).searchParams.has("card"),
    );
    await Bun.sleep(700);

    // The button gives the same conversation the page's room too, and Back returns.
    await page.click("[data-tree-personal]");
    await page.waitForFunction(() => location.search.includes("personal=1"));
    const large = await look();
    console.log("large", JSON.stringify(large));
    await shot("large-1440");
    expect(large).toMatchObject({
      ...steady,
      right: 1440,
      left: large.tree,
      page: 0,
    });
    await page.goBack();
    await page.waitForFunction(() => !location.search.includes("personal=1"));
    expect((await look()).left).toBe(onProject.left);

    // The button in the window does the same, and pressed again it returns to the corner.
    await agent.click("[data-agent-size]");
    await page.waitForFunction(() => location.search.includes("personal=1"));
    expect((await look()).page).toBe(0);
    await agent.click("[data-agent-size]");
    await page.waitForFunction(() => !location.search.includes("personal=1"));
    expect((await look()).left).toBe(onProject.left);

    for (const width of [1000, 1200, 1920]) {
      await page.setViewport({ width, height: 900 });
      await Bun.sleep(700);
      const seen = await look();
      console.log(width, JSON.stringify(seen));
      await shot("project-" + width);
      expect(seen).toMatchObject({ ...steady, right: width - 20 });
    }
    for (const key of Object.keys(asked)) delete asked[key];
    await Bun.sleep(6000);
    console.log("asked by the pane in 6 s", JSON.stringify(asked));

    await page.setViewport({ width: 900, height: 900 });
    await page.waitForFunction(
      () => !document.querySelector("#personal-pane iframe"),
    );
    await page.click("#personal-open");
    await page.waitForFunction(() => document.querySelector(".personal-view"));
    await page.waitForFunction(
      () =>
        [
          ...document.querySelectorAll<HTMLTextAreaElement>(
            "#chat-lines textarea",
          ),
        ]
          .map((e) => e.value)
          .filter(Boolean)
          .join("\n") === "half a thought",
    );
    // It was open as text in the window, so it is text here too.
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
    // A press made before the page's code has loaded is not lost, and never closes a window that was left open.
    for (const [width, left] of [
      [390, "0"],
      [1440, "0"],
      [1440, "1"],
    ] as const) {
      const slow = await browser.newPage();
      slow.setDefaultTimeout(20000);
      slow.on("pageerror", (e) => errors.push(String(e)));
      await slow.setViewport({ width, height: 844 });
      await slow.evaluateOnNewDocument((left) => {
        try {
          if (window === top) localStorage.setItem("board-agent-open", left);
        } catch {}
      }, left);
      let release = () => {};
      const released = new Promise<void>((done) => (release = done));
      await slow.setRequestInterception(true);
      slow.on("request", async (r) => {
        if (r.resourceType() === "script") await released;
        r.continue().catch(() => {});
      });
      const loading = slow.goto(owner + "/board/p/team?project=" + project);
      await slow.waitForSelector("#personal-open", { visible: true });
      await slow.click("#personal-open");
      expect(await slow.evaluate(() => !!(window as any).__arpehPage)).toBe(
        false,
      );
      release();
      await loading;
      const opened =
        width > 900 ? "#personal-pane.open" : ".delivery-layout.personal-view";
      await slow.waitForSelector(opened, { visible: true });
      await Bun.sleep(1500);
      expect(await slow.$(opened)).not.toBeNull();
      console.log("early press", width, "left open before:", left, "opened");
      await slow.close();
    }
    expect(errors).toEqual([]);
  });
}, 180000);
