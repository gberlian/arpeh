import { expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import type { Page } from "puppeteer-core";
import { askOnboarding } from "./onboard.ts";
import { withTeam } from "./shared-chat-fixture.ts";

const shots = path.resolve(
  import.meta.dir,
  "../../.board/scratch/shots/decision-answers",
);
mkdirSync(shots, { recursive: true });
const options = [
  { key: "a", label: "Option A" },
  { key: "b", label: "Option B" },
];
const questions = [
  { key: "q1", question: "First question", options },
  { key: "q2", question: "Second question", text: true },
];
const long = (last: string, length = 5000, word = "long answer ") =>
  word
    .repeat(Math.ceil(length / word.length))
    .slice(0, length - last.length - 1) +
  " " +
  last;
const box = "#card-decision-form textarea",
  submit = "#card-decision-form .dec-bar button[type=submit]",
  says = "#card-decision-form .dec-bar output";
const desktop = { width: 1280, height: 800 },
  phone = { width: 390, height: 844, isMobile: true, hasTouch: true };

function store(board: string) {
  const folder = path.join(board, "..", "decisions");
  const file = (id: string) =>
    ["pending", "answered"]
      .map((area) => path.join(folder, area, id + ".answer.json"))
      .find(existsSync);
  return {
    add(id: string, body: object, answer?: object, area = "pending") {
      mkdirSync(path.join(folder, area), { recursive: true });
      writeFileSync(
        path.join(folder, area, id + ".json"),
        JSON.stringify({
          id,
          title: "Decision " + id,
          createdAt: "2026-12-01T10:00:00Z",
          ...body,
        }),
      );
      if (answer)
        writeFileSync(
          path.join(folder, area, id + ".answer.json"),
          JSON.stringify({ ...answer, at: "2026-12-02T10:00:00.000Z" }),
        );
    },
    saved: (id: string) => {
      const f = file(id);
      return f ? JSON.parse(readFileSync(f, "utf8")) : undefined;
    },
  };
}
async function until<T>(
  what: string,
  read: () => T | Promise<T>,
): Promise<NonNullable<T>> {
  for (let i = 0; i < 240; i++) {
    const value = await read();
    if (value) return value as NonNullable<T>;
    await Bun.sleep(50);
  }
  throw Error("Timed out: " + what);
}
const value = (page: Page, selector: string) =>
  page.$eval(selector, (e) => (e as HTMLTextAreaElement).value);
const text = (page: Page, selector: string) =>
  page.$eval(selector, (e) => e.textContent || "");
const fits = async (page: Page) => {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(
    await page.$eval(submit, (e) => {
      const r = e.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth;
    }),
  ).toBe(true);
  // Text never runs under the microphone, the button bar reaches the window's edge, and the last line is above it.
  const seen = await page.evaluate(() => {
    const fields = [
        ...document.querySelectorAll("#card-decision-form textarea"),
      ],
      field = (
        document.activeElement?.tagName === "TEXTAREA"
          ? document.activeElement
          : fields.at(-1)
      ) as HTMLElement;
    const mic = field
        .parentElement!.querySelector(".dictate")!
        .getBoundingClientRect(),
      box = field.getBoundingClientRect(),
      bar = document.querySelector(".dec-bar")!.getBoundingClientRect();
    const panel = document.querySelector(".dec-bar")!.closest("aside")!,
      style = getComputedStyle(panel);
    return {
      text:
        box.left +
        field.clientLeft +
        field.clientWidth -
        parseFloat(getComputedStyle(field).paddingRight),
      mic: mic.left,
      field: box.bottom,
      bar: bar.top,
      barEnd: bar.bottom,
      panelEnd:
        panel.getBoundingClientRect().bottom -
        parseFloat(style.borderBottomWidth),
      padding: style.paddingBottom,
      more: panel.scrollHeight - panel.clientHeight - panel.scrollTop,
    };
  });
  expect(seen.text).toBeLessThanOrEqual(seen.mic);
  expect(seen.field).toBeLessThanOrEqual(seen.bar + 1);
  if (seen.more > 60)
    expect(Math.abs(seen.barEnd - seen.panelEnd)).toBeLessThanOrEqual(1);
};

test("a long decision answer is saved and reaches the agent in full, and text over the limit is never cut", async () => {
  await withTeam(
    async ({ owner, project, board, dir, browser, post, claude }) => {
      const { add, saved } = store(board);
      expect(
        (
          await post("/chats/" + project + "/model", {
            model: claude,
            effort: "high",
          })
        ).status,
      ).toBe(200);
      const asked = { project, chat: project };
      add("single", {
        question: "Pick one",
        options,
        allowNote: true,
        ...asked,
      });
      add("several", { questions, ...asked });
      add("huge", { question: "Pick one", options, allowNote: true, ...asked });
      add("shared", {
        question: "Pick one",
        options,
        allowNote: true,
        project,
      });
      const heard = (words: string) =>
        until("the agent reads " + words, () => {
          const f = path.join(dir, "home", "fixture-prompt");
          return existsSync(f) && readFileSync(f, "utf8").includes(words);
        });
      const page = await browser.newPage(),
        errors: string[] = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      // Never touch the clipboard of the machine that runs the test.
      await page.evaluateOnNewDocument(() =>
        Object.defineProperty(navigator, "clipboard", {
          value: { writeText: async () => {} },
        }),
      );
      const open = async (id: string) => {
        await page.goto(owner + "/board/p/team?decision=" + id, {
          waitUntil: "load",
        });
        await page.waitForSelector(box, { visible: true });
      };

      await page.setViewport(desktop);
      await open("single");
      const empty = await page.$eval(box, (e) => e.clientHeight),
        typed = long("typed last words");
      await page.type(box, typed);
      expect(await text(page, says)).toBe("");
      expect(await page.$eval(box, (e) => e.clientHeight)).toBeGreaterThan(
        empty,
      );
      expect(await page.$eval(box, (e) => e.clientHeight)).toBeLessThanOrEqual(
        420,
      );
      await fits(page);
      await page.screenshot({ path: path.join(shots, "long-desktop.png") });
      // A save that fails keeps the text and says why.
      await page.evaluate(() => {
        const real = window.fetch;
        window.fetch = (async (url: any, init: any) => {
          if (String(url).includes("/api/decisions/answer")) {
            window.fetch = real;
            throw TypeError("Failed to fetch");
          }
          return real(url, init);
        }) as any;
      });
      await page.click(submit);
      await page.waitForFunction(
        (s) => document.querySelector(s)?.textContent?.includes("try again"),
        {},
        says,
      );
      expect(await value(page, box)).toBe(typed);
      await page.click(submit);
      expect((await until("single saved", () => saved("single"))).note).toBe(
        typed,
      );
      await heard("typed last words");

      await page.setViewport(phone);
      await open("several");
      const inserted = long("inserted last words");
      await page.tap("[name=note-q2]");
      await page.keyboard.sendCharacter(inserted);
      await fits(page);
      await page.screenshot({ path: path.join(shots, "long-phone.png") });
      await page.tap(submit);
      expect(
        (await until("several saved", () => saved("several"))).answers.q2.note,
      ).toBe(inserted);
      await heard("inserted last words");

      // Over the limit, then just under it: Cyrillic takes two bytes a character.
      await open("huge");
      const over = long("конец", 100_012, "длинный ответ ");
      await page.tap(box);
      await page.keyboard.sendCharacter(over);
      expect(await value(page, box)).toBe(over);
      expect(await text(page, says)).toBe(
        "12 characters over the 100,000 limit. Shorten the text to send it.",
      );
      expect(
        await page.$eval(submit, (e) => (e as HTMLButtonElement).disabled),
      ).toBe(true);
      await fits(page);
      await page.screenshot({ path: path.join(shots, "over-phone.png") });
      // Changing between phone and desktop reloads the page, so the text is entered again.
      await page.setViewport(desktop);
      await open("huge");
      await page.click(box);
      await page.keyboard.sendCharacter(over);
      expect(await value(page, box)).toBe(over);
      expect(await text(page, says)).toContain("12 characters over");
      await fits(page);
      await page.screenshot({ path: path.join(shots, "over-desktop.png") });
      expect(saved("huge")).toBeUndefined();
      for (let i = 0; i < 12; i++) await page.keyboard.press("Backspace");
      expect(await text(page, says)).toBe("");
      await page.keyboard.sendCharacter("финал");
      expect(await text(page, says)).toContain("5 characters over");
      for (let i = 0; i < 10; i++) await page.keyboard.press("Backspace");
      await page.keyboard.sendCharacter("финал");
      const most = await value(page, box);
      expect(most.length).toBe(100_000);
      await page.click(submit);
      expect((await until("huge saved", () => saved("huge"))).note).toBe(most);
      await heard("финал");

      await open("shared");
      await page.click("[data-share-decision]");
      const link = await until("share link", () =>
        value(page, ".decision-share-url"),
      );
      const guest = await browser.newPage();
      guest.on("pageerror", (e) => errors.push(String(e)));
      await guest.setViewport(phone);
      // The test browser resolves no names, so the link is opened by address.
      await guest.goto(link.replace("//localhost:", "//127.0.0.1:"), {
        waitUntil: "load",
      });
      await guest.waitForSelector("[name=note-answer]", { visible: true });
      await guest.type("[name=name]", "Ada");
      await guest.tap("[name=note-answer]");
      await guest.keyboard.sendCharacter(over);
      expect(await value(guest, "[name=note-answer]")).toBe(over);
      expect(await text(guest, "#problem")).toContain("12 characters over");
      expect(
        await guest.$eval("#problem", (e) => {
          const r = e.getBoundingClientRect();
          return r.top >= 0 && r.bottom <= innerHeight;
        }),
      ).toBe(true);
      expect(
        await guest.$eval(
          "#form button",
          (e) => (e as HTMLButtonElement).disabled,
        ),
      ).toBe(true);
      await guest.screenshot({ path: path.join(shots, "shared-phone.png") });
      await guest.$eval("[name=note-answer]", (e) => {
        (e as HTMLTextAreaElement).select();
      });
      const theirs = long("guest last words");
      await guest.keyboard.sendCharacter(theirs);
      expect(await text(guest, "#problem")).toBe("");
      await guest.click("#form button");
      await guest.waitForFunction(
        () =>
          document.querySelector("#status")?.textContent ===
          "Your answer was sent.",
      );
      const links = path.join(dir, "data", "decision-links");
      const kept = readdirSync(links)
        .filter((f) => f.endsWith(".json"))
        .flatMap(
          (f) =>
            JSON.parse(readFileSync(path.join(links, f), "utf8")).responses,
        );
      expect(kept.map((r) => r.answer.note)).toEqual([theirs]);
      expect(errors).toEqual([]);
    },
  );
}, 120_000);

test("every answered decision can be answered again, keeps its earlier answers and tells the agent once", async () => {
  await withTeam(async ({ owner, project, board, browser, post, claude }) => {
    const { add, saved } = store(board);
    expect(
      (
        await post("/chats/" + project + "/model", {
          model: claude,
          effort: "high",
        })
      ).status,
    ).toBe(200);
    add(
      "single",
      {
        question: "Pick one",
        options,
        allowNote: true,
        project,
        chat: project,
      },
      { key: "a", note: "first note" },
    );
    add(
      "several",
      { questions, project },
      { answers: { q1: { key: "a" }, q2: { note: "old words" } } },
    );
    add(
      "own",
      { question: "Pick one", options, allowNote: true, project },
      { key: "", note: "my own answer" },
    );
    add(
      "dismissed",
      { question: "Pick one", options, allowNote: true, project },
      { key: "dismissed", note: "" },
    );
    add(
      "archived",
      { question: "Pick one", options, allowNote: true, project },
      { key: "b", note: "" },
      "answered",
    );
    const turns = async () =>
      (
        (await fetch(owner + "/api/rays/team/chats/" + project).then((r) =>
          r.json(),
        )) as any
      ).turns as { text: string; answer?: string }[];
    const page = await browser.newPage(),
      errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    const change = "[data-change-answer]",
      section = ".card-decision";
    const open = async (id: string) => {
      await page.goto(owner + "/board/p/team?decision=" + id, {
        waitUntil: "load",
      });
      await page.waitForSelector(change, { visible: true });
      await page.click(change);
      await page.waitForSelector(submit, { visible: true });
    };
    const checked = (key: string) =>
      page.$eval(
        '#card-decision-form input[value="' + key + '"]',
        (e) => (e as HTMLInputElement).checked,
      );
    const retype = async (selector: string, words: string) => {
      await page.$eval(selector, (e) => (e as HTMLTextAreaElement).select());
      await page.type(selector, words);
    };
    const save = async () => {
      await page.click(submit);
      await page.waitForSelector(change, { visible: true });
    };

    await page.setViewport(desktop);
    await open("single");
    expect(await checked("a")).toBe(true);
    expect(await value(page, box)).toBe("first note");
    await page.screenshot({
      path: path.join(shots, "change-form-desktop.png"),
    });
    await page.type(box, " not kept");
    await page.click("[data-cancel-change]");
    await page.waitForSelector(change, { visible: true });
    expect(await text(page, section)).toContain("first note");
    await page.click(change);
    expect(await value(page, box)).toBe("first note");
    await save();
    expect(saved("single")).toEqual({
      key: "a",
      note: "first note",
      at: "2026-12-02T10:00:00.000Z",
    });
    expect(await turns()).toHaveLength(0);
    await page.click(change);
    await page.click("#card-decision-form input[value=b]");
    await retype(box, "second note");
    await save();
    expect(saved("single")).toMatchObject({
      key: "b",
      note: "second note",
      earlier: [
        { key: "a", note: "first note", at: "2026-12-02T10:00:00.000Z" },
      ],
    });
    expect(await text(page, section)).toMatch(
      /Answer changed.*Option B · second note.*Earlier answers.*Option A · first note/s,
    );
    await page.screenshot({ path: path.join(shots, "changed-desktop.png") });
    const told = await until("the agent is told", async () => {
      const all = await turns();
      return all.at(-1)?.answer ? all : null;
    });
    await Bun.sleep(500);
    expect(await turns()).toHaveLength(1);
    expect(told[0]!.text).toMatch(
      /changed the answer.*New answer: Option B, second note.*Old answer: Option A, first note/s,
    );
    // Without Change answer a second submit is refused.
    const token = JSON.parse(
      /id="board-page-data">([^<]+)/.exec(
        await fetch(owner + "/board/p/team").then((r) => r.text()),
      )![1]!,
    ).token;
    const again = await fetch(owner + "/api/decisions/answer", {
      method: "POST",
      headers: {
        origin: owner,
        "x-decision-token": token,
        "content-type": "application/json",
      },
      body: JSON.stringify({ ray: "team", id: "single", key: "a", note: "" }),
    });
    expect(again.status).toBe(409);
    expect(saved("single").key).toBe("b");

    await page.setViewport(phone);
    await open("several");
    expect(
      await page.$eval(
        "[name=key-q1][value=a]",
        (e) => (e as HTMLInputElement).checked,
      ),
    ).toBe(true);
    expect(await value(page, "[name=note-q2]")).toBe("old words");
    await retype("[name=note-q2]", "new words");
    await fits(page);
    await page.screenshot({ path: path.join(shots, "change-form-phone.png") });
    await save();
    expect(saved("several")).toMatchObject({
      answers: { q1: { key: "a" }, q2: { note: "new words" } },
      earlier: [{ answers: { q2: { note: "old words" } } }],
    });
    await page.screenshot({ path: path.join(shots, "changed-phone.png") });

    await open("own");
    expect(
      await page.$eval(
        "[data-custom-choice]",
        (e) => (e as HTMLInputElement).checked,
      ),
    ).toBe(true);
    await retype(box, "my other answer");
    await save();
    expect(saved("own")).toMatchObject({
      key: "",
      note: "my other answer",
      earlier: [{ note: "my own answer" }],
    });
    await open("dismissed");
    await page.tap("#card-decision-form input[value=a]");
    await save();
    expect(saved("dismissed")).toMatchObject({
      key: "a",
      earlier: [{ key: "dismissed" }],
    });
    expect(await text(page, section)).toContain("Dismissed");
    await open("archived");
    expect(await checked("b")).toBe(true);
    await page.tap("#card-decision-form input[value=a]");
    await save();
    expect(saved("archived")).toMatchObject({
      key: "a",
      earlier: [{ key: "b" }],
    });

    for (const [name, url, view] of [
      ["wide", "/board/p/team", { ...desktop, width: 1920 }],
      ["phone", "/board/w/team", phone],
    ] as const) {
      await page.setViewport(view);
      await page.goto(owner + url, { waitUntil: "load" });
      await page.locator(".page-tools:not([open]) > summary").click();
      await (await page.waitForSelector("[data-open-list=decisions]", {
        visible: true,
      }))!.click();
      const button = await page.waitForSelector("[data-project-change=own]", {
        visible: true,
      });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: path.join(shots, "list-" + name + ".png"),
      });
      await button!.click();
      await page.waitForSelector(submit, { visible: true });
      expect(await value(page, box)).toBe("my other answer");
    }
    expect(errors).toEqual([]);
  });
}, 120_000);

test("submitting an answer to one question or several keeps the page and updates its tile", async () => {
  await withTeam(async ({ owner, project, board, browser, post, claude }) => {
    const { add, saved } = store(board);
    expect(
      (
        await post("/chats/" + project + "/model", {
          model: claude,
          effort: "high",
        })
      ).status,
    ).toBe(200);
    add("single", { question: "Pick one", options, allowNote: true, project });
    add("several", { questions, project });
    const page = await browser.newPage(),
      errors: string[] = [];
    page.setDefaultTimeout(15_000);
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.setViewport({ width: 1440, height: 900 });
    const entry = owner + "/board/p/team";
    await page.goto(entry, { waitUntil: "load" });
    await page.locator(".page-tools:not([open]) > summary").click();
    for (const id of ["single", "several"]) {
      const tile = `[data-overview-decision="${id}"]`;
      await page.waitForSelector(tile, { visible: true });
      await page.evaluate(() => {
        (window as any).samePage = true;
      });
      await page.click(tile);
      await page.waitForSelector("body.docked #card-decision-form", {
        visible: true,
      });
      await page.click("#card-decision-form input[value=a]");
      if (id === "several") await page.type("[name=note-q2]", "by hand");
      await page.click(submit);
      await until(id + " saved", () => saved(id));
      await page.waitForFunction(
        (s) =>
          document.querySelector<HTMLElement>(s)?.dataset.state === "answered",
        {},
        tile,
      );
      const same = await page.evaluate(() => !!(window as any).samePage);
      console.log(id, "same page:", same, page.url());
      expect(same).toBe(true);
      await page.waitForSelector("#panel", { hidden: true });
      expect(page.url()).toBe(entry);
    }
    expect(errors).toEqual([]);
  });
}, 60_000);

test("workspace setup opens its next questions in the same pane without a reload", async () => {
  await withTeam(async ({ owner, board, browser }) => {
    const team = path.dirname(board),
      { saved } = store(board);
    if (!existsSync(path.join(team, "GOALS.md")))
      writeFileSync(path.join(team, "GOALS.md"), "# team\n");
    const first = askOnboarding(team).id;
    const page = await browser.newPage(),
      errors: string[] = [];
    page.setDefaultTimeout(15_000);
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.setViewport({ width: 1440, height: 900 });
    const entry = owner + "/board/p/team";
    await page.goto(entry, { waitUntil: "load" });
    await page.locator(".page-tools:not([open]) > summary").click();
    const tile = `[data-overview-decision="${first}"]`;
    await page.waitForSelector(tile, { visible: true });
    await page.evaluate(() => {
      (window as any).samePage = true;
    });
    await page.click(tile);
    await page.waitForSelector("body.docked #card-decision-form", {
      visible: true,
    });
    const title = () => text(page, "#panel .card-decision");
    const fill = () =>
      page.evaluate(() => {
        for (const set of document.querySelectorAll(
          "#card-decision-form fieldset",
        )) {
          // A question with choices gets its first choice; only the open ones get text.
          const choice = set.querySelector<HTMLInputElement>(
            'input[type=radio]:not([value=""])',
          );
          choice?.click();
          const field = choice ? null : set.querySelector("textarea");
          if (field) {
            field.value = "Bread for the town";
            field.dispatchEvent(new Event("input", { bubbles: true }));
          }
        }
      });
    const before = await title();
    await fill();
    await page.click(submit);
    await until("the first questions are saved", () => saved(first));
    await page.waitForFunction(
      (old) => {
        const now = document.querySelector("#panel .card-decision");
        return (
          !!now?.querySelector("#card-decision-form") && now.textContent !== old
        );
      },
      {},
      before,
    );
    console.log("next questions:", (await title()).slice(0, 120));
    expect(await page.evaluate(() => !!(window as any).samePage)).toBe(true);
    await page.screenshot({ path: path.join(shots, "setup-next.png") });
    await fill();
    await page.click(submit);
    await page.waitForSelector("#panel", { hidden: true });
    await page.waitForFunction(
      () =>
        document.querySelectorAll(
          "[data-overview-decision][data-state=answered]",
        ).length === 2,
    );
    expect(await page.evaluate(() => !!(window as any).samePage)).toBe(true);
    expect(page.url()).toBe(entry);
    expect(errors).toEqual([]);
  });
}, 60_000);
