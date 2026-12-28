import { expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import {
  addBoardTask,
  boardTask,
  saveBoardTask,
  type BoardTask,
} from "./board-tasks.ts";
import { withTeam } from "./shared-chat-fixture.ts";

const shots = process.env.GLANCE_SHOTS;

// Owner 28 Dec: a requirement's page says first whether it is true now; raw output stays one click away.
test("a requirement's page says its state, what is missing, what comes next and how it is tested", async () => {
  await withTeam(async ({ owner, browser, dir, project }) => {
    const root = dir + "/workspaces",
      at = "2026-12-20T10:00:00.000Z",
      late = "2026-12-21T10:00:00.000Z";
    const add = (name: string, more: Partial<BoardTask>, text = name) => {
      const task = addBoardTask(root, "team", project, {
        id: crypto.randomUUID(),
        text,
        name,
      });
      saveBoardTask(root, "team", { ...task, ...more });
      return task.id;
    };
    const good = { at, exit: 0, output: "paid 5 euros" },
      bad = { at: late, exit: 1, output: "no receipt was shown" },
      script = "echo test",
      proves = "Pays with a card and reads the receipt.",
      long =
        "The shop takes a card. " + "It also shows every step. ".repeat(14);
    const cards = {
      passing: add("Card payments", {
        script,
        proves,
        verdict: good,
        runs: [good],
      }),
      failing: add(
        "Receipts",
        {
          script,
          proves,
          area: "Payments",
          worked: at,
          verdict: bad,
          runs: [good, bad],
        },
        long,
      ),
      unbuilt: add("Refunds", {
        plan: "Refund an order and see the money return.",
      }),
      unknown: add("Invoices", {
        script,
        verdict: good,
        runs: [good],
        error: "The check ran longer than 40 s and was stopped",
      }),
    };
    const page = await browser.newPage(),
      errors: string[] = [];
    page.setDefaultTimeout(9000);
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.setViewport({ width: 1440, height: 900 });
    if (shots) mkdirSync(shots, { recursive: true });
    let phone = false;
    const open = async (id: string) => {
      await page.goto(
        owner + "/board/p/team?project=" + project + "&card=" + id,
      );
      if (phone) {
        // On a phone the link opens the chat; the page is one tap away.
        const tab = "[data-project-detail=check]";
        await page.waitForSelector(tab, { visible: true });
        await Bun.sleep(1000);
        await page.click(tab);
      }
      await page.waitForSelector(".task-detail .task-result strong", {
        visible: true,
      });
    };
    const read = () =>
      page.evaluate(() => {
        const box = document.querySelector(".task-detail")!;
        return {
          state: box.querySelector(".task-result strong")!.textContent,
          heads: [...box.querySelectorAll(":scope > h3")].map(
            (e) => e.textContent,
          ),
          raw: !!box
            .querySelector("[data-run-output] .check-log")
            ?.checkVisibility(),
        };
      });
    const seen: Record<string, unknown> = {};
    for (const [state, id] of Object.entries(cards)) {
      await open(id);
      seen[state] = await read();
      if (shots)
        await page.screenshot({
          path: shots + "/requirement-" + state + "-wide.png",
        });
    }
    expect(seen).toEqual({
      passing: { state: "Works", heads: ["How it is tested"], raw: false },
      failing: {
        state: "Does not work",
        heads: ["What is missing", "Next", "How it is tested"],
        raw: false,
      },
      unbuilt: {
        state: "Not built yet",
        heads: ["How it will be tested", "Next"],
        raw: false,
      },
      unknown: {
        state: "Not known",
        heads: ["Why it is not known", "Next", "How it is tested"],
        raw: false,
      },
    });
    const text = (selector: string) =>
      page.$eval(".task-detail " + selector, (e) => e.textContent ?? "");
    expect(await text(".task-error-line")).toContain(
      "It last passed on 20 Dec",
    );

    await open(cards.failing);
    expect(await text(".task-words")).toBe("The shop takes a card.");
    expect(await text(".check-proves")).toContain("no receipt was shown");
    await page.click(".check-evidence > summary");
    await page.waitForFunction(() =>
      document
        .querySelector(".task-detail [data-run-output] .check-log")
        ?.checkVisibility(),
    );
    // A person corrects the part and the explanation here; the opened evidence stays open.
    const edit = async (field: string, value: string) => {
      const button = `.task-detail [data-brief-field="${field}"]`;
      await page.click(button);
      const box = await page.waitForSelector(
        ".task-detail .inline-brief :is(input,textarea)",
      );
      await box!.evaluate((e) => (e as HTMLInputElement).select());
      await page.keyboard.type(value);
      await page.evaluate(() => (document.activeElement as HTMLElement).blur());
      await page.waitForFunction(
        (selector, words) =>
          document.querySelector(selector)?.textContent === words,
        {},
        button,
        value,
      );
    };
    await edit("area", "Receipts");
    await edit("proves", "Buys bread and reads the receipt.");
    const saved = boardTask(root, "team", project, cards.failing);
    expect([saved.area, saved.proves, saved.text]).toEqual([
      "Receipts",
      "Buys bread and reads the receipt.",
      long.trim(),
    ]);
    expect((await read()).raw).toBe(true);
    // Only a requirement with a command or a run has something to unfold.
    await open(cards.unbuilt);
    expect(await page.$(".check-evidence")).toBeNull();
    phone = true;
    await page.setViewport({
      width: 390,
      height: 844,
      isMobile: true,
      hasTouch: true,
    });
    for (const [state, id] of Object.entries(cards)) {
      await open(id);
      expect([state, (await read()).state]).toEqual([
        state,
        (seen[state] as { state: string }).state,
      ]);
      expect(
        await page.$eval(
          ".task-detail",
          (e) => e.scrollWidth <= e.clientWidth + 1,
        ),
      ).toBe(true);
      if (shots)
        await page.screenshot({
          path: shots + "/requirement-" + state + "-phone.png",
        });
    }
    expect(errors).toEqual([]);
  });
}, 90000);
