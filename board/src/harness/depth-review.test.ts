import { expect, test } from "bun:test";
import { depthKind, depthReview } from "./depth-review.ts";

test("presentations and research are reviewed once before the reply", () => {
  expect(depthKind("lets make this presentation")).toBe("presentation");
  expect(depthKind("i need deep research")).toBe("research");
  expect(depthKind("Подготовь презентацию для инвестора")).toBe("presentation");
  const review = depthReview("i need deep research", 100)!;
  expect(review({ text: "Done" }, { step: 4 })).toContain("weakest source");
  expect(review({ text: "Done" }, { step: 5 })).toBeUndefined();
});
test("a small request and a turn at its limit are left alone", () => {
  expect(depthReview("fix the typo in the README", 100)).toBeUndefined();
  expect(
    depthReview("the main pane slides 48px sideways", 100),
  ).toBeUndefined();
  expect(
    depthReview("i need deep research", 10)!({ text: "Done" }, { step: 8 }),
  ).toBeUndefined();
});

test("checking slides that exist is not making them", () => {
  expect(depthKind("[Workspace agent] Check the slides")).toBeUndefined();
  expect(depthKind("Review the presentation")).toBeUndefined();
  expect(depthKind("Make slides for the investors")).toBe("presentation");
  expect(depthKind("Check competitors and their prices")).toBe("research");
});

import { outsideReview } from "./depth-review.ts";

const call = (name: string, input: unknown = {}) => ({
  kind: "start",
  name,
  input,
});
/** Each call with its end, as the board records a finished step. */
const finished = (
  ran: { kind: string; name: string; input: unknown }[],
  output = "exit 0 · 1.0 s\nWhat it found",
  failed = false,
) =>
  ran.flatMap((start, i) => [
    { ...start, id: String(i) },
    { kind: "end", id: String(i), output, failed },
  ]);
const asked = (text: string, ...ran: ReturnType<typeof call>[]) =>
  !!outsideReview(text, 100, () => finished(ran))?.(
    { text: "A draft" },
    { step: 1 },
  );

test("an outside question answered without an outside source goes back once", () => {
  const nails = "is it good idea to use flexible nails over my body entire day";
  expect(asked(nails, call("message_search"))).toBe(true);
  expect(asked("[Igor] Стоит ли пить магний перед сном каждый день?")).toBe(
    true,
  );
  expect(
    asked(nails, call("run", { command: "bun /x/research/search.ts nails" })),
  ).toBe(false);
  expect(
    asked(nails, call("run", { command: "curl -s https://example.org/a" })),
  ).toBe(false);
  const review = outsideReview(nails, 100, () => [])!;
  expect(review({ text: "" }, { step: 1 })).toContain("research skill");
  expect(review({ text: "" }, { step: 2 })).toBeUndefined();
});

test("questions and requests about our own work are left alone", () => {
  expect(asked("why does our board restart after each release?")).toBe(false);
  expect(asked("where?")).toBe(false);
  expect(asked("Fix the login button and publish it")).toBe(false);
  expect(
    asked(
      "what does the retry function return on a timeout?",
      call("run", { command: "cat src/retry.ts" }),
    ),
  ).toBe(false);
});

test("a request that starts with Do is no question", () => {
  const asks = (text: string) => !!outsideReview(text, 100, () => []);
  expect(
    asks("Do each one, commit it as soon as it works and send the result"),
  ).toBe(false);
  expect(asks("Do the next part first and tell me when it is live")).toBe(
    false,
  );
  expect(asks("do i need a visa for a week in Georgia")).toBe(true);
});

const lookedBack = call("message_search");
const readFile = call("run", { command: "cat notes.md" });

test("a short everyday question goes back, also after a look at a local file", () => {
  for (const text of [
    "is creatine safe",
    "creatine every day?",
    "best mattress for back pain",
    "tell me if melatonin is addictive",
    "is it ok to drink coffee after 6pm?",
    "should i buy a used thinkpad or a new macbook air",
    "how much does it cost to register a company in Georgia?",
    "полезно ли ходить босиком",
    "сколько стоит страховка для мотоцикла в Таиланде?",
  ]) {
    expect([text, asked(text, lookedBack)]).toEqual([text, true]);
    expect([text, asked(text, readFile)]).toEqual([text, true]);
  }
  for (const text of [
    "can i bring a drone to Thailand",
    "how do you get rid of mold",
    "which card is better for travel, wise or revolut?",
  ])
    expect([text, asked(text, lookedBack)]).toEqual([text, true]);
});

test("a question about the conversation or with an everyday word inside another is left alone", () => {
  for (const text of [
    "is it live already?",
    "is it safe?",
    "what did you change in the last reply?",
    "why it shows like this?",
    "where is it exactly i dont see",
    "what else is left to do here?",
  ])
    expect([text, asked(text, lookedBack)]).toEqual([text, false]);
  expect(asked("what is the current syntax of the config?", readFile)).toBe(
    false,
  );
  expect(asked("почему аналог работает больше часа?", readFile)).toBe(false);
});

import { lengthReview, replyLength } from "./depth-review.ts";

const sentBack = (request: string, reply: string) =>
  lengthReview(request, 100)({ text: reply }, { step: 1 });

test("a long reply or a table goes back once, and nothing is cut off", () => {
  const long = "The belts cut better than the rack. ".repeat(60);
  const review = lengthReview("Compare belts with a rack", 100);
  expect(review({ text: long }, { step: 1 })).toContain("short message");
  expect(review({ text: long }, { step: 2 })).toBeUndefined();
  expect(
    sentBack(
      "Compare them",
      ["| A | B |", "|---|---:|", "| 1 | 2 |"].join(String.fromCharCode(10)),
    ),
  ).toContain("holds a table");
  expect(
    lengthReview("Compare them", 10)({ text: long }, { step: 8 }),
  ).toBeUndefined();
});

test("an explicit chat table survives review, not a table for a report or a negative request", () => {
  const table = "| Store | Count |\n|---|---|\n| East | 12 |";
  expect(
    sentBack("Put the full table here in chat: East 12", table),
  ).toBeUndefined();
  expect(
    sentBack("Is creatine safe? Compare studies in a table.", table),
  ).toContain("holds a table");
  expect(sentBack("Show the table in the report", table)).toContain(
    "holds a table",
  );
  expect(sentBack("Do not put the table here in chat", table)).toContain(
    "holds a table",
  );
});

test("a short reply goes out as it is, and link addresses do not count", () => {
  expect(sentBack("is it live?", "Yes, since 14:02.")).toBeUndefined();
  const link = "[the comparison](https://example.org/" + "a".repeat(3000) + ")";
  expect(replyLength(link)).toBe("[the comparison]".length);
  expect(
    sentBack("Compare them", "Keep the belts, see " + link),
  ).toBeUndefined();
});

test("a researched answer in chat keeps room for its sources and warnings", () => {
  const answer = "The review found no harm in healthy adults. ".repeat(35);
  expect(
    sentBack("is creatine safe for me to take daily?", answer),
  ).toBeUndefined();
  expect(sentBack("why does our board restart?", answer)).toContain(
    "short message",
  );
});

import { opinionReview } from "./depth-review.ts";

const searched = call("run", { command: "bun /x/research/search.ts belts" });
const back = (reply: string, ...ran: ReturnType<typeof call>[]) =>
  !!opinionReview(100, () => finished(ran))({ text: reply }, { step: 3 });
const link = "[a maker](https://example.org/a)";

test("a researched reply in the agent's own voice goes back once", () => {
  for (const reply of [
    `**Yes, you can eat**: ${link}`,
    `**I'd start with unplugging the TV.** ${link}`,
    `I'd still keep the belts. ${link}`,
    `Я бы выбрал этот. ${link}`,
  ])
    expect(back(reply, searched)).toBe(true);
  const review = opinionReview(100, () => finished([searched]));
  expect(review({ text: `No, ${link}` }, { step: 3 })).toContain("own view");
  expect(review({ text: `No, ${link}` }, { step: 4 })).toBeUndefined();
});

test("sourced words of others and our own work are left alone", () => {
  expect(back(`${link} says "I recommend unplugging it".`, searched)).toBe(
    false,
  );
  expect(back(`I'd need the board's name. ${link}`, searched)).toBe(false);
  expect(back(`${link} found no study of it.`, searched)).toBe(false);
  expect(back("Yes, it is merged.", searched)).toBe(false);
  expect(back(`Yes, it is live: ${link}`)).toBe(false);
});

import { unsourced } from "./depth-review.ts";

test("numbers and advice without a link go back once, with the sentence named", () => {
  expect(
    unsourced(
      `Take 3 to 5 g a day. ${link} found vitamin B12 unchanged. Doctors should be asked.\n- ${link} saw a 2% rise.\n1. A list item without figures\nShould I build it?`,
    ),
  ).toEqual(["Take 3 to 5 g a day.", "Doctors should be asked."]);
  const review = opinionReview(100, () => finished([searched]));
  expect(
    review({ text: `Wait 6 hours. ${link} agrees.` }, { step: 3 }),
  ).toContain('"Wait 6 hours."');
  expect(back(`All 7 pass, [open](/board/p/astro), ${link}.`, searched)).toBe(
    false,
  );
});

test("a turn that only opened our own public page is not reviewed for opinion", () => {
  const curl = call("run", { command: "curl -s https://velenie.ai/status" });
  expect(back(`Yes, it answers: ${link}`, curl)).toBe(false);
});

test("a question behind casual opening words is still a question", () => {
  const belts = "so whats the alternative to belts";
  expect(asked(belts)).toBe(true);
  expect(asked(belts, readFile)).toBe(true);
  expect(asked(belts, searched)).toBe(false);
  expect(asked("Ну а стоит ли пить магний каждый день")).toBe(true);
  expect(asked("okay so is it live")).toBe(false);
  expect(
    asked("so why does our board restart after each release", readFile),
  ).toBe(false);
});

import { openedSource, researched } from "./depth-review.ts";

test("only a search or page read that ran and returned something is an opened source", () => {
  const ran = (command: string, output?: string, failed?: boolean) =>
    finished([call("run", { command })], output, failed);
  const read = "bun /x/research/search.ts --read https://example.org/a";
  for (const command of [
    read,
    "cd /x && bun research/search.ts 'belts; racks' | head -20",
    "for u in https://example.org/a https://example.org/b; do curl -s $u; done",
    'echo "$(curl -s https://example.org/a)"',
  ])
    expect([command, openedSource(ran(command))]).toEqual([command, true]);
  for (const command of [
    "echo bun search.ts creatine",
    "echo 'first; bun search.ts creatine'",
    "cat > notes.md <<'EOF'\nSee https://example.org/a\nEOF",
    "grep -rn https://example.org/a docs",
    "cat src/harness/history-search.ts src/a.ts",
  ])
    expect([command, openedSource(ran(command))]).toEqual([command, false]);
  const unread = "== https://example.org/a\nNot read: Unable to connect.";
  expect(openedSource(ran(read, "exit 1 \u00B7 0.2 s\n" + unread, true))).toBe(
    false,
  );
  expect(openedSource(ran(read, "exit 0 \u00B7 0.2 s\n" + unread))).toBe(false);
  expect(openedSource(ran(read, "exit 0 \u00B7 0.2 s"))).toBe(false);
  expect(
    openedSource(
      ran(
        read,
        "exit 1 \u00B7 2 s\n" + unread + "\n== https://example.org/b\nText",
        true,
      ),
    ),
  ).toBe(true);
  expect(openedSource([{ ...call("run", { command: read }), id: "0" }])).toBe(
    false,
  );
  expect(openedSource(finished([call("check_save", { script: read })]))).toBe(
    false,
  );
  expect(researched(ran(read, unread, true))).toBe(true);
  expect(researched(ran("echo bun search.ts creatine"))).toBe(false);
});
