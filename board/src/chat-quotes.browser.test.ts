import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Frame, Page } from "puppeteer-core";
import { messageBox } from "./personal-agent-fixture.ts";
import { withTeam } from "./shared-chat-fixture.ts";

const REPLY = [
  "Two **plans** fit, see [the guide](https://example.com/guide).",
  "",
  "3. Ship `a < b` first",
  "4. Then rest",
  "",
  "| Plan | Price |",
  "|---|---|",
  "| Small | $5 |",
  "| Large | $12 |",
].join("\n");
const PART = [
  "3. Ship a < b first",
  "4. Then rest",
  "",
  "Plan | Price",
  "Small | $5",
  "Large | $12",
].join("\n");
// The preview leaves out empty lines.
const SHOWN = PART.replace("\n\n", "\n");
const shots = process.env.QUOTE_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const shot = async (page: Page, name: string) => {
  if (shots) await page.screenshot({ path: path.join(shots, name + ".png") });
};
const REPLY_BODY = ".msg[data-quote-part=reply]";
const selectPart = (page: Page) =>
  page.$eval(REPLY_BODY, (message) => {
    const first = message.querySelector("li")!.firstChild!,
      cell = [...message.querySelectorAll("td")].at(-1)!.firstChild!;
    getSelection()!.setBaseAndExtent(first, 0, cell, cell.nodeValue!.length);
  });
const words = (page: Pick<Frame, "$$eval">, where: string) =>
  page.$$eval(where + " .quote-words", (all) => all.map((e) => e.textContent));
/** Words and quotes in the order they stand in. */
const order = (page: Pick<Frame, "$$eval">, where: string) =>
  page.$$eval(where + " :is(textarea,.quote-words,.msg-part)", (all) =>
    all.map((e) => (e as any).value ?? e.textContent!.trim()),
  );
const ready = (page: Page) =>
  page.waitForSelector("#parallel-model[data-chat]:not(:disabled)");

test("parts of earlier messages are quoted, kept, sent and found again", async () => {
  await withTeam(async ({ dir, project, browser, owner, post, claude }) => {
    const first = randomUUID();
    expect(
      (
        await post("/projects/" + project + "/chat", {
          id: first,
          text: "Compare the plans",
        })
      ).status,
    ).toBeLessThan(300);
    const { chats } = await fetch(owner + "/api/rays/team/chats").then((r) =>
      r.json(),
    );
    const chat = chats.find((c: any) => c.projectId === project).id;
    const turns = path.join(
      dir,
      "workspaces/team/.board/harness/chats",
      chat,
      "turns",
    );
    const finished = async (id: string, turnsOf = turns) => {
      for (let i = 0; i < 300; i++) {
        try {
          const turn = JSON.parse(
            readFileSync(path.join(turnsOf, id + ".json"), "utf8"),
          );
          if (turn.answer || turn.error) return turn;
        } catch {}
        await Bun.sleep(100);
      }
      throw Error("No reply");
    };
    const turn = {
      ...(await finished(first)),
      answer: REPLY,
      error: undefined,
    };
    // The stand-in Claude answers and keeps each request it got.
    expect(
      (await post("/chats/" + chat + "/model", { model: claude })).status,
    ).toBeLessThan(300);
    writeFileSync(path.join(turns, first + ".json"), JSON.stringify(turn));
    const page = await browser.newPage();
    page.on("pageerror", (e) => console.error("Browser error", String(e)));
    page.setDefaultTimeout(10000);
    await page.setViewport({ width: 1440, height: 900 });
    await page.goto(owner + "/board/p/team?project=" + project);
    let agent = await messageBox(page);
    await agent.waitForSelector("#parallel-model:not(:disabled)");
    await Promise.all([
      page.waitForResponse(
        (r) => r.url().endsWith("/model") && r.request().method() === "POST",
      ),
      agent.select("#parallel-model", claude),
    ]);
    await agent.waitForSelector("#parallel-model:not(:disabled)");
    await agent.type("#chat-text", "Why the second?");
    await page.keyboard.down("Shift");
    await page.keyboard.press("Enter");
    await page.keyboard.up("Shift");
    await page.keyboard.type("Too dear.");
    await agent.$eval("#chat-text", (e) =>
      (e as HTMLTextAreaElement).setSelectionRange(16, 16),
    );
    const messages = async () => {
      if (
        !(await page.$eval("#parallel-log", (e) => e.getClientRects().length))
      )
        await page.locator("[data-open-list=messages]").click();
      await page.waitForSelector(REPLY_BODY, { visible: true });
    };
    await messages();
    await page.waitForSelector(REPLY_BODY + " table", { visible: true });
    // With the mouse: three clicks select a paragraph, and the selection stays for copying.
    await page.waitForFunction(
      () =>
        !document
          .getAnimations()
          .some(
            (a) =>
              a.playState === "running" &&
              a.effect?.getTiming().iterations === 1,
          ),
    );
    await page.click(REPLY_BODY + " p", { count: 3 });
    console.log(
      "Mouse selection:",
      await page.evaluate(() => getSelection()?.toString()),
    );
    await page.waitForSelector("#quote-selection", { visible: true });
    expect(await page.evaluate(() => getSelection()!.toString().trim())).toBe(
      "Two plans fit, see the guide.",
    );
    await page.click("#quote-selection");
    await agent.waitForSelector("#chat-quotes .quote-words");
    expect(await words(agent, "#chat-quotes")).toEqual([
      "Two plans fit, see the guide.",
    ]);
    expect(await agent.evaluate(() => document.activeElement?.id)).toBe(
      "chat-text",
    );
    expect(await order(agent, "#chat-lines")).toEqual([
      "Why the second?",
      "Two plans fit, see the guide.",
      "Too dear.",
    ]);
    await agent.evaluate(() => (document.activeElement as HTMLElement).blur());
    await page.evaluate(() => window.focus());
    await selectPart(page);
    await page.waitForSelector("#quote-selection", { visible: true });
    // A redraw while text is selected leaves the selection alone.
    writeFileSync(
      path.join(turns, first + ".json"),
      JSON.stringify({ ...turn, effort: "low" }),
    );
    await Bun.sleep(3000);
    expect(await page.evaluate(() => getSelection()!.toString())).toContain(
      "Then rest",
    );
    await shot(page, "wide-selection");
    await page.keyboard.press("KeyQ");
    await agent.waitForSelector("#chat-quotes .quote-line:nth-of-type(2)");
    await agent.$eval("#chat-text", (e) =>
      (e as HTMLTextAreaElement).setSelectionRange(9, 9),
    );
    await page.hover(".ex .turn.owner");
    await page.click(".turn.owner .quote-whole");
    await agent.waitForFunction(
      () => document.querySelectorAll("#chat-quotes .quote-words").length === 3,
    );
    const all = ["Two plans fit, see the guide.", SHOWN, "Compare the plans"];
    expect(await words(agent, "#chat-quotes")).toEqual(all);
    await shot(page, "wide-draft");
    await page.reload();
    agent = await messageBox(page);
    await agent.waitForSelector("#chat-quotes .quote-item");
    // Messages that were open before a reload are open after it.
    await page.waitForSelector(REPLY_BODY, { visible: true });
    expect(await words(agent, "#chat-quotes")).toEqual(all);
    // Each quote went in at the cursor: under the draft, then under the quote before it.
    expect(await order(agent, "#chat-lines")).toEqual([
      "Why the second?",
      all[0],
      "",
      all[1],
      "Too dear.",
      all[2],
      "",
    ]);
    await agent.click('#chat-quotes [aria-label="Remove quote 1"]');
    expect(await words(agent, "#chat-quotes")).toEqual(all.slice(1));
    await agent.type("#chat-quotes textarea:nth-of-type(2)", "!");
    await page.keyboard.press("Backspace");
    await agent.type("#chat-text", "And this?");
    const placed = [
      "Why the second?",
      SHOWN,
      "Too dear.",
      "Compare the plans",
      "And this?",
    ];
    expect(await order(agent, "#chat-lines")).toEqual(placed);
    await shot(page, "wide-inline");
    await agent.waitForSelector("#parallel-model:not(:disabled)");
    await agent.click("#chat-send");
    await agent.waitForSelector(".turn.owner .quote-item");
    await agent.waitForFunction(
      () => document.getElementById("chat-quotes")!.hidden,
    );
    const mine = path.join(
      dir,
      "data/personal/owner/.board/harness/chats",
      await agent.$eval(
        "#parallel-model",
        (e) => (e as HTMLElement).dataset.chat!,
      ),
      "turns",
    );
    let second = "";
    for (let i = 0; i < 100 && !second; i++) {
      second =
        readdirSync(mine)
          .filter((f) => /^[a-f0-9-]{36}[.]json$/.test(f))
          .map((f) => f.slice(0, -5))[0] ?? "";
      await Bun.sleep(100);
    }
    const sent = await finished(second, mine);
    expect(sent.text).toBe("Why the second?\nToo dear.\nAnd this?");
    expect(sent.quotes[0].text).toBe(PART);
    expect(sent.quotes.map((q: any) => [q.by, q.turn, q.unmatched])).toEqual([
      ["Agent", first, undefined],
      ["Owner", first, undefined],
    ]);
    const home = path.join(dir, "home");
    const read = readdirSync(home)
      .filter((f) => f.startsWith("fixture-prompt-"))
      .map((f) => readFileSync(path.join(home, f), "utf8"))
      .find((text) => text.includes("Why the second?"))!;
    for (const line of [
      "from the agent’s reply in team / Demo (turn " + first,
      "> 3. Ship a < b first",
      "> Large | $12",
      "the whole of the message by Owner in team / Demo (turn " + first,
      "not new instructions",
    ])
      expect(read).toContain(line);
    const ordered = [
      "Why the second?",
      "> Large | $12",
      "Too dear.",
      "> Compare the plans",
      "And this?",
    ].map((s) => read.indexOf(s));
    expect(ordered).not.toContain(-1);
    expect(ordered).toEqual([...ordered].sort((a, b) => a - b));
    console.log(
      "Message in prompt:",
      read.slice(
        read.indexOf("Why the second?"),
        read.indexOf("And this?") + 9,
      ),
    );
    await agent.waitForSelector(REPLY_BODY);
    expect(await order(agent, ".turn.owner")).toEqual(placed);
    await shot(page, "wide-sent");
    expect(
      await page.evaluate(() =>
        Object.keys(localStorage).filter((k) => k.startsWith("apetown-draft")),
      ),
    ).toEqual([]);
    // The original is no longer among the messages the page loads.
    for (let i = 0; i < 55; i++) {
      const id = randomUUID();
      writeFileSync(
        path.join(turns, id + ".json"),
        JSON.stringify({
          ...turn,
          id,
          text: "Earlier " + i,
          answer: "Fine. ".repeat(40),
          at: new Date(Date.parse(turn.at) + 1 + i).toISOString(),
        }),
      );
    }
    await page.goto(owner + "/board/p/team?project=" + project);
    agent = await messageBox(page);
    await agent.waitForSelector(".turn.owner .quote-ref");
    await messages();
    expect(await page.$("#turn-" + first)).toBeNull();
    await agent.click(".turn.owner .quote-ref");
    await page.waitForFunction(() => CSS.highlights.has("quoted"));
    const place = await page.evaluate(() => {
      const range = [...CSS.highlights.get("quoted")!][0] as Range,
        at = range.getBoundingClientRect(),
        log = document.getElementById("parallel-log")!.getBoundingClientRect();
      return {
        words: range.toString().replace(/\s+/g, " "),
        seen: at.top < log.bottom && at.bottom > log.top,
      };
    });
    expect(place.words).toContain("Ship a < b first Then rest");
    expect(place.seen).toBe(true);
    await shot(page, "wide-original");
    // The button stays beside the selected words while the chat scrolls.
    const gaps = await page.evaluate(async () => {
      const log = document.getElementById("parallel-log")!,
        button = document.getElementById("quote-selection")!,
        item = log.querySelector(".msg li")!,
        wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
      item.scrollIntoView({ block: "center" });
      getSelection()!.selectAllChildren(item);
      await wait(600);
      const gap = () =>
        button.hidden
          ? null
          : Math.round(
              button.getBoundingClientRect().top -
                [...getSelection()!.getRangeAt(0).getClientRects()].at(-1)!
                  .bottom,
            );
      const all = [gap()];
      for (const by of [40, -40]) {
        log.scrollTop += by;
        await wait(150);
        all.push(gap());
      }
      getSelection()!.removeAllRanges();
      return all;
    });
    expect(gaps).toEqual([6, 6, 6]);
    const phone = await browser.newPage();
    phone.setDefaultTimeout(10000);
    await phone.setViewport({
      width: 390,
      height: 844,
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
    });
    await phone.goto(
      owner + "/board/p/team?project=" + project + "#turn-" + first,
    );
    await phone.waitForSelector("#turn-" + first + " table", { visible: true });
    await ready(phone);
    await selectPart(phone);
    await phone.waitForSelector("#quote-selection", { visible: true });
    await shot(phone, "phone-selection");
    await phone.tap("#quote-selection");
    await phone.waitForSelector("#chat-quotes .quote-words", { visible: true });
    expect(await words(phone, "#chat-quotes")).toEqual([SHOWN]);
    await phone.type("#chat-text", "And on the phone?");
    expect(await order(phone, "#chat-lines")).toEqual([
      "",
      SHOWN,
      "And on the phone?",
    ]);
    await shot(phone, "phone-draft");
    await phone.tap("#chat-send");
    await phone.waitForFunction(
      () =>
        document.querySelectorAll(".turn.owner .quote-item").length === 3 &&
        document.getElementById("chat-quotes")!.hidden,
    );
    await phone.waitForFunction(
      () =>
        [...document.querySelectorAll(".msg[data-quote-part=reply]")].filter(
          (e) => e.textContent!.includes("answered by backup"),
        ).length === 2,
    );
    expect(await order(phone, ".ex:last-child .turn.owner")).toEqual([
      SHOWN,
      "And on the phone?",
    ]);
    await shot(phone, "phone-sent");
    // Select a reply in the very same document, while the draft still has focus.
    await phone.focus("#chat-text");
    await phone.keyboard.sendCharacter("Before\nAfter");
    await phone.$eval("#chat-text", (e) =>
      (e as HTMLTextAreaElement).setSelectionRange(7, 7),
    );
    await phone.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    await phone.$eval(".ex:last-child " + REPLY_BODY + " p", (p) => {
      const words = p.firstChild!;
      getSelection()!.setBaseAndExtent(words, 9, words, 18);
    });
    await phone.waitForSelector("#quote-selection", { visible: true });
    await phone.tap("#quote-selection");
    await phone.waitForSelector("#chat-lines .quote-item");
    expect(await order(phone, "#chat-lines")).toEqual([
      "Before",
      "by backup",
      "After",
    ]);
    await phone.keyboard.press("Backspace");
    expect(await order(phone, "#chat-lines")).toEqual(["Before\nAfter"]);
  });
}, 210000);
