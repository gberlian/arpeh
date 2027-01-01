import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { withTeam } from "./shared-chat-fixture";

const phone = { width: 390, height: 844, isMobile: true, hasTouch: true },
  desktop = { width: 1280, height: 800, isMobile: false, hasTouch: false };
const shots = process.env.REQ_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

// Owner 23 Dec: "why i dont see it under message as with decisions and documents".
test(
  "a workspace reply lists the requirements it changed with their current status, and a click opens the card where its check runs again",
  async () =>
    withTeam(async ({ agent, owner, browser, board, dir, project }) => {
      const tasks = path.join(board, "projects", project, "tasks"),
        flag = path.join(dir, "feature-built");
      mkdirSync(tasks, { recursive: true });
      const at = new Date().toISOString();
      const card = (text: string, more: object = {}) => {
        const id = randomUUID();
        writeFileSync(
          path.join(tasks, id + ".json"),
          JSON.stringify({ id, project, text, at, failures: [], ...more }),
        );
        return { id, text };
      };
      const verdict = (exit: number, output: string) => ({
        at,
        exit,
        output,
        ms: 5,
      });
      const failing = card("A visitor can book a table online", {
        script: 'test -f "' + flag + '" && echo booked',
        verdict: verdict(1, "no booking page"),
        runs: [verdict(1, "no booking page")],
      });
      const passing = card("The menu shows prices", {
        script: "echo prices",
        verdict: verdict(0, "prices"),
        runs: [verdict(0, "prices")],
      });
      const plain = card("Opening hours are on the home page");
      const deleted = { id: randomUUID(), text: "The site plays music" };
      const call = (
        name: string,
        id: string,
        input: object,
        output: string,
        failed = false,
      ) => [
        { kind: "start", name, title: "Edit the board", id, input, at },
        { kind: "end", id, output, failed, at },
      ];
      const events = [
        ...call(
          "board_requirement_add",
          "a",
          { project: "Demo", text: failing.text },
          "Added card " +
            failing.id +
            ": " +
            failing.text +
            ". The board's check writer is writing its check now and runs it once; read the result with board_status.",
        ),
        ...call(
          "check_save",
          "b",
          { project: "Demo", card: failing.id },
          "Saved the check of card " +
            failing.id +
            ": " +
            failing.text +
            ".\nRan it: FAIL in 0 s; 1 runs in the card's history.\nno booking page",
        ),
        ...call(
          "requirement_edit",
          "c",
          { project, card: passing.id, text: passing.text },
          "Card " +
            passing.id +
            " of Demo now reads: " +
            passing.text +
            "\nIts check is unchanged; regenerate it with board_card if the meaning changed.",
        ),
        ...call(
          "board_card",
          "d",
          { project, card: plain.id, action: "regenerate" },
          "Writing a new check for card " +
            plain.id +
            ": " +
            plain.text +
            ". It runs once written; read the result with board_status.",
        ),
        ...call(
          "board_card",
          "e",
          { project, card: deleted.id, action: "delete" },
          "Deleted card " + deleted.id + ": " + deleted.text,
        ),
        ...call(
          "board_requirement_add",
          "f",
          { project: "Nowhere", text: "x" },
          "No project named Nowhere.",
          true,
        ),
      ];
      const turns = path.join(board, "harness", "chats", agent.id, "turns"),
        turn = randomUUID();
      mkdirSync(turns, { recursive: true });
      writeFileSync(
        path.join(turns, turn + ".jsonl"),
        events.map((e) => JSON.stringify(e)).join("\n") + "\n",
      );
      writeFileSync(
        path.join(turns, turn + ".json"),
        JSON.stringify({
          id: turn,
          at,
          text: "Visitors should be able to book a table",
          answer: "I sent the booking request to Demo and put it on its board.",
          endedAt: at,
        }),
      );

      const payload = await fetch(
        owner + "/api/rays/team/chats/" + agent.id,
      ).then((r) => r.json());
      expect(JSON.stringify(payload.turns.at(-1).events)).not.toContain(
        "no booking page",
      );
      const page = await browser.newPage();
      page.setDefaultTimeout(9000);
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      const row = "#turn-" + turn + " .turn-produced",
        link = (id: string) => row + ' [data-produced-card="' + id + '"]';
      const state = (id: string, word: string) =>
        page.waitForFunction(
          (selector: string, wanted: string) =>
            document.querySelector(selector + " .req-state")?.textContent ===
            wanted,
          {},
          link(id),
          word,
        );
      for (const [name, view] of [
        ["desktop", desktop],
        ["phone", phone],
      ] as const) {
        await page.setViewport(view);
        await page.goto("about:blank");
        await page.goto(owner + "/board/p/team", {
          waitUntil: "domcontentloaded",
        });
        await page.locator(".page-tools:not([open]) > summary").click();
        await page.locator("[data-open-list=messages]").click();
        await page.waitForSelector(link(failing.id), { visible: true });
        await state(passing.id, "Works");
        await state(plain.id, "Not known");
        await state(failing.id, name === "desktop" ? "Does not work" : "Works");
        const shown = await page.$$eval(row + " > *", (els) =>
          els.map((e) => e.tagName + " " + e.textContent),
        );
        console.log(name, shown);
        expect(shown).toHaveLength(4);
        expect(shown[0]).toStartWith(
          "A Added A visitor can book a table online",
        );
        expect(shown[1]).toStartWith("A Edited The menu shows prices");
        expect(shown[2]).toStartWith("A Check changed Opening hours");
        expect(shown[3]).toBe("SPAN Deleted The site plays music");
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth > innerWidth,
          ),
        ).toBe(false);
        if (shots)
          await page.screenshot({ path: shots + "/" + name + "-reply.png" });
        const url = page.url(),
          tabs = (await browser.pages()).length;
        await page.$eval(link(failing.id), (e) =>
          e.scrollIntoView({ block: "center" }),
        );
        await page.click(link(failing.id));
        await page.waitForSelector("#pbody [data-rerun-board-task]", {
          visible: true,
        });
        expect((await browser.pages()).length).toBe(tabs);
        expect(await page.$eval("#pbody", (e) => e.textContent)).toContain(
          failing.text,
        );
        if (name === "desktop") {
          writeFileSync(flag, "");
          await page.click("#pbody [data-rerun-board-task]");
          await page.waitForFunction(
            () =>
              document.querySelector("#pbody .task-result strong")
                ?.textContent === "Works",
          );
        }
        if (shots)
          await page.screenshot({ path: shots + "/" + name + "-card.png" });
        await page.goBack();
        await page.waitForFunction(
          () => (document.getElementById("panel") as HTMLElement).hidden,
        );
        expect(page.url()).toBe(url);
        await state(failing.id, "Works");
      }
      // The same link in a new tab opens the card there.
      await page.setViewport(desktop);
      await page.goto("about:blank");
      await page.goto(
        owner +
          "/board/p/team?project=" +
          project +
          "&requirement=" +
          passing.id,
        { waitUntil: "domcontentloaded" },
      );
      await page.waitForFunction(
        (text: string) =>
          document.querySelector("#pbody")?.textContent?.includes(text),
        {},
        passing.text,
      );
      expect(page.url()).not.toContain("requirement=");
      expect(errors).toEqual([]);
      await page.close();
    }),
  90000,
);

// Owner 23 Dec: "enter button on mobile sends message instead of adding new line".
test(
  "Enter adds a line on a touch screen and only the button sends, while a computer sends on Enter at any width",
  async () =>
    withTeam(async ({ owner, browser, board, project, claude, post }) => {
      // People write to their personal agent; its chat is known once it has opened.
      let talk = "";
      const chat = () =>
        fetch(owner + "/api/personal/chats/" + talk).then((r) => r.json());
      const settled = async (count: number) => {
        for (let i = 0; i < 200; i++) {
          const d = await chat();
          if (!d.busy && d.turns.length === count)
            return d.turns.at(-1).text as string;
          await Bun.sleep(60);
        }
        throw Error("Expected " + count + " turns");
      };
      const page = await browser.newPage();
      page.setDefaultTimeout(9000);
      const open = async (view: typeof phone, pane: "agent" | "page") => {
        await page.setViewport(view);
        await page.goto("about:blank");
        await page.goto(
          owner +
            "/board/p/team?project=" +
            project +
            (pane === "agent" ? "&personal=1" : ""),
          { waitUntil: "domcontentloaded" },
        );
        if (pane === "page") {
          await page.waitForSelector(".delivery-project", { visible: true });
          return;
        }
        await page.locator("[data-personal-view=text]").click();
        await page.waitForSelector("#chat-text", { visible: true });
        await page.waitForSelector("#parallel-model[data-chat]:not(:disabled)");
        if (talk) return;
        talk = await page.$eval(
          "#parallel-model",
          (e) => (e as HTMLElement).dataset.chat!,
        );
        await Promise.all([
          page.waitForResponse(
            (r) =>
              r.url().endsWith("/model") && r.request().method() === "POST",
          ),
          page.select("#parallel-model", claude),
        ]);
      };
      const box = () =>
        page.$eval("#chat-text", (e) => ({
          value: (e as HTMLTextAreaElement).value,
          height: e.getBoundingClientRect().height,
          key: e.getAttribute("enterkeyhint"),
          coarse: matchMedia("(pointer: coarse)").matches,
        }));
      let count = 0;
      for (const view of [
        phone,
        { width: 820, height: 1180, isMobile: true, hasTouch: true },
      ]) {
        await open(view, "agent");
        await page.waitForSelector("#parallel-model:not(:disabled)", {
          visible: true,
        });
        await page.tap("#chat-text");
        await page.keyboard.type("First line");
        const one = await box();
        expect(one.coarse).toBe(true);
        expect(one.key).toBe("enter");
        await page.keyboard.press("Enter");
        await page.keyboard.type("Second line");
        for (let i = 0; i < 3; i++) {
          await page.keyboard.press("Enter");
          await page.keyboard.type("More " + i);
        }
        await Bun.sleep(400);
        const now = await box();
        expect(now.value).toBe(
          "First line\nSecond line\nMore 0\nMore 1\nMore 2",
        );
        expect(now.height).toBeGreaterThan(one.height);
        expect((await chat()).turns).toHaveLength(count);
        for (let i = 0; i < 21; i++) await page.keyboard.press("Backspace");
        expect((await box()).value).toBe("First line\nSecond line");
        if (shots)
          await page.screenshot({
            path: shots + "/enter-" + view.width + ".png",
          });
        await page.tap("#chat-compose button[type=submit]");
        expect(await settled(++count)).toBe("First line\nSecond line");
      }
      await open(phone, "page");
      // The lists are drawn again while the page loads; the locator waits until the box stands still.
      await page.locator(".page-tools:not([open]) > summary").click();
      await page.locator(".task-add textarea").click();
      await page.keyboard.type("Guests see");
      await page.keyboard.press("Enter");
      await page.keyboard.type("the menu");
      const folder = path.join(board, "projects", project, "tasks"),
        cards = () =>
          existsSync(folder)
            ? readdirSync(folder).filter((f) => f.endsWith(".json")).length
            : 0;
      await Bun.sleep(400);
      expect(cards()).toBe(0);
      expect(
        await page.$eval(
          ".task-add textarea",
          (e) => (e as HTMLTextAreaElement).value,
        ),
      ).toBe("Guests see\nthe menu");
      if (shots)
        await page.screenshot({ path: shots + "/enter-requirement.png" });
      await page.tap(".task-add-send");
      await page.waitForSelector(".board-task-card");
      expect(cards()).toBe(1);
      for (const view of [
        { ...desktop, width: 900 },
        { ...desktop, width: 390 },
      ]) {
        await open(view, "agent");
        await page.waitForSelector("#parallel-model:not(:disabled)", {
          visible: true,
        });
        expect((await box()).coarse).toBe(false);
        await page.click("#chat-text");
        await page.keyboard.type("One");
        await page.keyboard.down("Shift");
        await page.keyboard.press("Enter");
        await page.keyboard.up("Shift");
        await page.keyboard.type("Two");
        await page.keyboard.press("Enter");
        expect(await settled(++count)).toBe("One\nTwo");
      }
      expect(
        await page
          .$eval(".task-add-send", (e) => e.getClientRects().length)
          .catch(() => 0),
      ).toBe(0);
      await page.close();
    }),
  90000,
);
