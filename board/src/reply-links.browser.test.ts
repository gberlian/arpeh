import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import MarkdownIt from "markdown-it";
import { createChatMarkdown } from "./session-chat-render.ts";
import { openLog, withTeam } from "./shared-chat-fixture.ts";

test("a loopback board link works from another device, and one of another local board keeps its port", () => {
  const place = "/board/p/team?project=abc",
    draw = (page: string, port: number) =>
      createChatMarkdown(MarkdownIt, { ownerPage: new URL(page) })(
        "[Open](http://127.0.0.1:" + port + place + ")",
        {},
      );
  expect(draw("https://board.example.test/board/p/team", 5197)).toContain(
    'href="' + place + '"',
  );
  expect(draw("http://localhost:5197/board/p/team", 5197)).toContain(
    'href="' + place + '"',
  );
  expect(draw("http://localhost:5197/board/p/team", 5195)).toContain(
    'href="http://127.0.0.1:5195' + place + '"',
  );
});

const shots = process.env.LINK_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

// Owner 28 Dec: a Result link in a reply opened a new tab.
test("a plain click on a board link in a reply opens it in this page, and a Result has its own address", async () => {
  await withTeam(async ({ browser, owner, board, project, post, claude }) => {
    const root = path.dirname(path.dirname(board)),
      garden = path.join(root, "garden", ".board");
    mkdirSync(garden, { recursive: true });
    writeFileSync(path.join(root, "garden", "GOALS.md"), "# Garden");
    for (const file of ["harness.json", "model-catalog.json"])
      copyFileSync(path.join(board, file), path.join(garden, file));
    const { token } = await fetch(owner + "/api/board/page-token", {
      method: "POST",
      headers: { origin: owner },
    }).then((r) => r.json());
    const add = async (ws: string, title: string) => {
      const id = randomUUID();
      const made = await fetch(owner + "/api/rays/" + ws + "/projects", {
        method: "POST",
        headers: {
          origin: owner,
          "x-decision-token": token,
          "content-type": "application/json",
        },
        body: JSON.stringify({ id, title, repository: { kind: "new" } }),
      });
      expect(made.status).toBe(201);
      return id;
    };
    const oven = await add("team", "Oven"),
      shed = await add("garden", "Shed");
    const result = (ws: string, id: string, words: string) => {
      const folder = path.join(
        root,
        ws,
        "results",
        id === project ? "demo" : "shed",
      );
      mkdirSync(folder, { recursive: true });
      writeFileSync(
        path.join(folder, "index.html"),
        "<!doctype html><title>Result</title><p>" + words + "</p>",
      );
    };
    result("team", project, "The demo is ready.");
    result("garden", shed, "The shed is painted.");
    const at = new Date().toISOString(),
      card = randomUUID(),
      tasks = path.join(board, "projects", project, "tasks");
    mkdirSync(tasks, { recursive: true });
    writeFileSync(
      path.join(tasks, card + ".json"),
      JSON.stringify({
        id: card,
        project,
        name: "Prices",
        text: "The menu shows prices",
        at,
        failures: [],
      }),
    );
    const home = "/board/p/team?project=" + project,
      links: Record<string, string> = {
        "Demo result": owner + home + "&pane=result",
        "Older demo result": home,
        "Oven project": "/board/p/team?project=" + oven,
        "Garden workspace": "/board/p/garden",
        "Shed result": "/board/p/garden?project=" + shed + "&pane=result",
        "Prices card": home + "&card=" + card,
        "Other site": "https://example.invalid/",
      };
    const sent = await post("/projects/" + project + "/chat", {
      id: randomUUID(),
      text: "Prepare",
      model: claude,
      effort: "high",
    });
    const chat = (await sent.json()).id as string;
    for (let i = 0; i < 150; i++) {
      if (
        !(
          await fetch(owner + "/api/rays/team/chats/" + chat).then((r) =>
            r.json(),
          )
        ).busy
      )
        break;
      await Bun.sleep(60);
    }
    const id = randomUUID(),
      later = new Date().toISOString();
    writeFileSync(
      path.join(board, "harness", "chats", chat, "turns", id + ".json"),
      JSON.stringify({
        id,
        at: later,
        endedAt: later,
        text: "Where is everything?",
        answer: Object.entries(links)
          .map(([name, href]) => "- [" + name + "](" + href + ")")
          .join(String.fromCharCode(10)),
      }),
    );

    const page = await browser.newPage(),
      errors: string[] = [],
      tabs: import("puppeteer-core").Target[] = [];
    page.setDefaultTimeout(12000);
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.setViewport({ width: 1440, height: 900 });
    await page.goto(owner + home);
    await openLog(page);
    browser.on("targetcreated", (target) => {
      if (target.type() === "page") tabs.push(target);
    });
    const find = async (name: string) => {
      await page.waitForFunction(
        (name) =>
          [...document.querySelectorAll("#parallel-log .ex a")].some(
            (a) => a.textContent === name,
          ),
        {},
        name,
      );
      await Bun.sleep(500);
      const link = await page.evaluateHandle(
        (name) =>
          [...document.querySelectorAll("#parallel-log .ex a")].find(
            (a) => a.textContent === name,
          )!,
        name,
      );
      return link.asElement() as import("puppeteer-core").ElementHandle<Element>;
    };
    const reach = (address: string) =>
      page.waitForFunction(
        (address) => location.pathname + location.search === address,
        {},
        address
          .replace(project, "demo")
          .replace(oven, "oven")
          .replace(shed, "shed"),
      );
    const shown = (words: string) =>
      page.waitForFunction(
        (words) =>
          !document.getElementById("panel")!.hidden &&
          document
            .querySelector<HTMLIFrameElement>("#panel iframe")
            ?.contentDocument?.body?.textContent?.includes(words),
        {},
        words,
      );
    const back = async () => {
      await page.evaluate(() => history.back());
      await reach(home);
      await page.waitForFunction(
        () =>
          document.getElementById("panel")!.hidden &&
          !!document.querySelector("#parallel-log")!.getClientRects().length,
      );
      expect(await page.evaluate(() => (window as any).samePage)).toBe(true);
    };
    await find("Demo result");
    await page.evaluate(() => ((window as any).samePage = true));

    await (await find("Demo result")).click();
    await reach(home + "&pane=result");
    await shown("The demo is ready.");
    if (shots)
      await page.screenshot({ path: path.join(shots, "result-wide.png") });
    await back();
    await page.evaluate(() => history.forward());
    await shown("The demo is ready.");
    await page.click("#pclose");
    await reach(home);

    // Replies written before the Result had its own address name the open project.
    await (await find("Older demo result")).click();
    await shown("The demo is ready.");
    await back();

    await (await find("Oven project")).click();
    await reach(links["Oven project"]!);
    expect(await page.$eval("#chat-text", (e: any) => e.value)).toBe("");
    await back();
    await (await find("Garden workspace")).click();
    await reach("/board/p/garden");
    await back();
    await (await find("Shed result")).click();
    await shown("The shed is painted.");
    await reach(links["Shed result"]!);
    await back();
    await (await find("Prices card")).click();
    await reach(links["Prices card"]!);
    await back();
    expect(tabs.length).toBe(0);

    // Another site and a click with Ctrl or Cmd open a new tab, and this page stays.
    const newTab = async (count: number) => {
      for (let i = 0; i < 60 && tabs.length < count; i++) await Bun.sleep(50);
      expect(tabs.length).toBe(count);
      expect(
        await page.evaluate(() => location.pathname + location.search),
      ).toBe(home.replace(project, "demo"));
      await page.bringToFront();
    };
    await (await find("Other site")).click();
    await newTab(1);
    const key = process.platform === "darwin" ? "Meta" : "Control",
      held = await find("Oven project");
    await page.keyboard.down(key);
    await held.click();
    await page.keyboard.up(key);
    await newTab(2);

    // The address opens the Result by itself, also at phone size; closing it leaves the project.
    for (const [name, width, height] of [
      ["wide", 1440, 900],
      ["phone", 390, 844],
    ] as const) {
      await page.setViewport({
        width,
        height,
        isMobile: name === "phone",
        hasTouch: name === "phone",
      });
      await page.goto(links["Demo result"]!);
      await shown("The demo is ready.");
      if (shots)
        await page.screenshot({
          path: path.join(shots, "direct-" + name + ".png"),
        });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        ),
      ).toBeLessThanOrEqual(0);
      await page.click("#pclose");
      await reach(home);
    }
    expect(errors).toEqual([]);
  });
}, 150000);
