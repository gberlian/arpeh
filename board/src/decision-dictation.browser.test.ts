import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { rayFolder } from "./decisions.ts";
import { withTeam } from "./shared-chat-fixture.ts";

test("a decision answer or note can be dictated into its own field, and the chat box still can", async () => {
  await withTeam(async ({ owner, project, board, browser, post }) => {
    const pending = path.join(
      rayFolder(path.resolve(board, "../.."), "team"),
      "decisions",
      "pending",
    );
    mkdirSync(pending, { recursive: true });
    const options = [
        { key: "a", label: "Option A" },
        { key: "b", label: "Option B" },
      ],
      createdAt = "2026-12-01T10:00:00Z";
    const add = (id: string, body: object) =>
      writeFileSync(
        path.join(pending, id + ".json"),
        JSON.stringify({ id, title: "Which look?", createdAt, ...body }),
      );
    const answer = (id: string) => {
      for (const area of ["pending", "answered"]) {
        const f = path.join(pending, "..", area, id + ".answer.json");
        if (existsSync(f)) return JSON.parse(readFileSync(f, "utf8"));
      }
    };
    add("own", { question: "Pick one", options, allowNote: false });
    add("note", { question: "Pick one", options, allowNote: true });
    add("two", {
      questions: [
        { key: "q1", question: "First question", options },
        { key: "q2", question: "Second question", text: true },
      ],
    });
    const page = await browser.newPage(),
      errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.evaluateOnNewDocument(() => {
      const w = window as any;
      w.recordings = [];
      w.SpeechRecognition = w.webkitSpeechRecognition = class {
        live = false;
        constructor() {
          w.recordings.push(this);
        }
        start() {
          this.live = true;
          setTimeout(() => (this as any).onaudiostart?.());
        }
        stop() {
          this.live = false;
          setTimeout(() => (this as any).onend?.());
        }
        abort() {
          this.live = false;
          setTimeout(() => (this as any).onend?.());
        }
      };
    });
    const say = (text: string) =>
      page.evaluate((t) => {
        const r = (window as any).recordings.at(-1);
        r.onresult({ results: [[{ transcript: t }]] });
      }, text);
    const live = () =>
      page.evaluate(
        () => (window as any).recordings.filter((r: any) => r.live).length,
      );
    const value = (selector: string) =>
      page.$eval(selector, (e) => (e as HTMLTextAreaElement).value);
    const open = async (id: string) => {
      await page.goto(owner + "/board/p/team?decision=" + id, {
        waitUntil: "load",
      });
      await page.waitForSelector("#card-decision-form [data-dictate-answer]", {
        visible: true,
      });
    };
    const heard = () =>
      page.waitForFunction(() =>
        [...document.querySelectorAll(".dictation-status")].some((e) =>
          e.textContent!.startsWith("Listening"),
        ),
      );
    const shots = path.resolve(
      import.meta.dir,
      "../../.board/scratch/shots/decision-dictation",
    );
    mkdirSync(shots, { recursive: true });
    const mic = "#card-decision-form [data-dictate-answer]",
      box = "#card-decision-form textarea";

    await page.setViewport({ width: 1280, height: 800 });
    await open("own");
    await page.type(box, "Neither,");
    await page.click(mic);
    await heard();
    await say("use the blue one");
    expect(await value(box)).toBe("Neither, use the blue one");
    expect(
      await page.$eval(
        "[data-custom-choice]",
        (e) => (e as HTMLInputElement).checked,
      ),
    ).toBe(true);
    await Bun.sleep(400);
    const recording = await page.$eval(mic, (e) => getComputedStyle(e).color);
    expect(
      await page.$eval(mic, (e) => {
        const b = e.getBoundingClientRect(),
          i = e.firstElementChild!.getBoundingClientRect();
        return Math.abs(b.left + b.width / 2 - i.left - i.width / 2);
      }),
    ).toBeLessThan(1);
    await page.screenshot({ path: path.join(shots, "desktop.png") });
    // Dictated past the limit: every word stays in the field, and the window says how much is over.
    const spoken = "word ".repeat(21_000).trim();
    await say(spoken);
    expect(await value(box)).toBe("Neither, " + spoken);
    expect(
      await page.$eval(
        "#card-decision-form .dec-bar output",
        (e) => e.textContent,
      ),
    ).toContain("characters over the 100,000 limit");
    expect(
      await page.$eval(
        "#card-decision-form button[type=submit]",
        (e) => (e as HTMLButtonElement).disabled,
      ),
    ).toBe(true);
    expect(answer("own")).toBeUndefined();
    expect(await live()).toBe(1);
    await page.keyboard.press("Escape");
    await page.waitForFunction(
      () => !document.querySelector("#card-decision-form"),
    );
    expect(await live()).toBe(0);

    await page.setViewport({
      width: 390,
      height: 844,
      isMobile: true,
      hasTouch: true,
    });
    await open("note");
    await page.tap("#card-decision-form input[value=b]");
    await page.tap(mic);
    await heard();
    await say("but smaller");
    expect(
      await page.$eval(
        "#card-decision-form input[value=b]",
        (e) => (e as HTMLInputElement).checked,
      ),
    ).toBe(true);
    await page.screenshot({ path: path.join(shots, "phone.png") });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(answer("note")).toBeUndefined();
    await page.tap("#card-decision-form button[type=submit]");
    for (let i = 0; i < 60 && !answer("note"); i++) await Bun.sleep(50);
    expect(answer("note")).toMatchObject({ key: "b", note: "but smaller" });
    expect(await live()).toBe(0);

    // Leaving phone mode reloads the page, so it happens on an empty one.
    await page.goto("about:blank");
    await page.setViewport({ width: 1280, height: 800 });
    await open("two");
    const mics = await page.$$(mic);
    expect(mics.length).toBe(2);
    await mics[0]!.click();
    await say("first words");
    await mics[1]!.focus();
    await page.keyboard.press("Enter");
    expect(await live()).toBe(1);
    await say("second words");
    expect(await value("[name=note-q1]")).toBe("first words");
    expect(await value("[name=note-q2]")).toBe("second words");
    await page.screenshot({ path: path.join(shots, "two-questions.png") });
    // A draft restored after a reload was never focused: new words still go after it.
    await open("two");
    await (await page.$$(mic))[1]!.click();
    await say("and more");
    expect(await value("[name=note-q2]")).toBe("second words and more");

    // Chats are only in branches, so the message box is on a requirement's page.
    const card = crypto.randomUUID();
    await post("/projects/" + project + "/tasks", {
      id: card,
      text: "The oven reaches 200 degrees",
    });
    await page.goto(
      owner + "/board/p/team?project=" + project + "&card=" + card,
      { waitUntil: "load" },
    );
    await page.waitForSelector("#chat-dictate", { visible: true });
    await page.type("#chat-text", "Hello");
    await page.click("#chat-dictate");
    await say("from the chat");
    expect(await value("#chat-text")).toBe("Hello from the chat");
    expect(
      await page.$eval("#chat-dictate", (e) => e.getAttribute("aria-pressed")),
    ).toBe("true");
    await Bun.sleep(400);
    expect(recording).toBe(
      await page.$eval("#chat-dictate", (e) => getComputedStyle(e).color),
    );
    expect(recording).not.toBe(
      await page.$eval("#chat-text", (e) => getComputedStyle(e).color),
    );
    await page.click("#chat-dictate");
    await page.waitForFunction(
      () =>
        document
          .querySelector("#chat-dictate")!
          .getAttribute("aria-pressed") === "false",
    );
    expect(await live()).toBe(0);
    expect(errors).toEqual([]);
  });
}, 90_000);
