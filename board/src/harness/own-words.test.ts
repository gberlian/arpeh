import { afterAll, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ask, DecisionService } from "../decisions.ts";
import {
  fitting,
  masked,
  notTheirs,
  ownDecisions,
  ownMessages,
} from "./own-words.ts";
import { authorIn } from "../people.ts";
import { liveState, personalTool, personFolder } from "./personal-agent.ts";
import { answerIn, languageOf } from "./reply-language.ts";

// Invented people and an invented bakery.
const home = realpathSync(mkdtempSync(path.join(tmpdir(), "own-words-"))),
  root = path.join(home, "workspaces"),
  folder = path.join(root, "bakery"),
  turns = path.join(folder, ".board/harness/chats/c1/turns");
mkdirSync(turns, { recursive: true });
writeFileSync(path.join(folder, "GOALS.md"), "# Bakery");
const before = {
  APETOWN_HOME: process.env.APETOWN_HOME,
  APETOWN_PERSONAL_ROOT: process.env.APETOWN_PERSONAL_ROOT,
};
afterAll(() => {
  for (const [name, value] of Object.entries(before))
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  rmSync(home, { recursive: true, force: true });
});
const ANN = authorIn("bakery", "ann-id");
let day = 1;
const write = (text: string, more: object = {}) => {
  const id = crypto.randomUUID();
  writeFileSync(
    path.join(turns, id + ".json"),
    JSON.stringify({
      id,
      at: "2026-12-0" + day++ + "T08:00:00.000Z",
      text,
      ...more,
    }),
  );
};
write("I do not want any prepayment, we all know each other.");
write("Every loaf needs a prepayment.", { by: "Ann", author: ANN });
write("[Workspace agent] Offer a prepayment discount.");
write("[from the owner's personal agent] Add prepayment cards.");
write("Prepayment check finished.", { source: "event" });

test("words of teammates, agents and the board are never the person's own", () => {
  expect(ownMessages(folder, "owner").map((word) => word.text)).toEqual([
    "I do not want any prepayment, we all know each other.",
  ]);
  expect(ownMessages(folder, ANN).map((word) => word.text)).toEqual([
    "Every loaf needs a prepayment.",
  ]);
  // Another login with the same name is another person.
  expect(ownMessages(folder, authorIn("bakery", "other-ann"))).toEqual([]);
});

test("a decision counts for the person who answered it", () => {
  const options = [{ key: "few", label: "At most twenty" }],
    service = new DecisionService(root),
    mine = ask(folder, "Holiday orders", "How many?", options),
    hers = ask(folder, "Shop colour", "Which?", options);
  service.answer("bakery", mine.id, "few", "So that I sleep.", false, false, {
    owner: true,
  });
  service.answer("bakery", hers.id, "few", "", false, false, {
    by: "Ann",
    author: ANN,
  });
  expect(
    ownDecisions(root, "bakery", "owner").map((word) => word.text),
  ).toEqual(["Holiday orders: At most twenty; So that I sleep."]);
  expect(ownDecisions(root, "bakery", ANN)).toHaveLength(1);
});

test("earlier words are found by what the person says now, also with another ending", () => {
  const words = [
    { at: "2026-12-01", where: "bakery", text: "Утром все звонят про хлеб." },
    { at: "2026-12-02", where: "bakery", text: "Крыша протекает." },
  ];
  expect(fitting(words, "К вечеру хлеба уже нет")).toEqual([
    "- 2026-12-01, bakery: Утром все звонят про хлеб.",
  ]);
  expect(fitting(words, "Hello")).toEqual([]);
  // An answer nobody signed may be an agent's.
  expect(fitting([{ ...words[0]!, unsure: true }], "хлеб")).toEqual([]);
  // In a long history one shared word is chance, and a passage counts rather than the whole message.
  const many = Array.from({ length: 60 }, (_, i) => ({
    at: "2026-12-01",
    where: "bakery",
    text: "Remark number " + i,
  }));
  many.push({ ...many[0]!, text: "The window needs paint." });
  many.push({
    ...many[0]!,
    text: "The window " + "and so on ".repeat(60) + "the recipe.",
  });
  many.push({ ...many[0]!, text: "A recipe hangs in the window." });
  expect(fitting(many, "recipes in our windows")).toEqual([
    "- 2026-12-01, bakery: A recipe hangs in the window.",
  ]);
});

test("an order goes out only with sentences the person wrote", async () => {
  const words = ownMessages(folder, "owner");
  expect(notTheirs(["i do not want ANY prepayment"], words)).toEqual([]);
  expect(notTheirs(["Every loaf needs a prepayment.", ""], words)).toHaveLength(
    2,
  );
  const data = path.join(home, "data");
  mkdirSync(data);
  writeFileSync(
    path.join(data, "settings.json"),
    JSON.stringify({ port: 59999, root }),
  );
  process.env.APETOWN_HOME = data;
  process.env.APETOWN_PERSONAL_ROOT = path.join(home, "personal");
  const send = (quote: string) =>
    personalTool("owner", {
      name: "workspace_message",
      args: {
        workspace: "bakery",
        words: quote,
        text: "Ask for a prepayment.",
      },
    });
  for (const quote of [
    "Every loaf needs a prepayment.",
    "Offer a prepayment discount.",
  ]) {
    const { content, isError } = (await send(quote)) as any;
    expect(isError).toBe(true);
    expect(content).toContain(
      "Nothing was sent. The person did not write: " + quote,
    );
  }
  expect(((await send("")) as any).content).toContain("Quote in words");
  // Their own sentence passes this check; only the invented project stops it.
  const own = (await personalTool("owner", {
    name: "workspace_message",
    args: {
      workspace: "bakery",
      project: "no such project",
      words: words[0]!.text,
      text: "No prepayment.",
    },
  })) as any;
  expect(own.isError).toBe(true);
  expect(own.content).not.toContain("did not write");
});

test("the language to answer in is named from the newest text that tells it", () => {
  expect(languageOf("Thanks. And make the page title X.")).toBe("en");
  expect(languageOf("сделай deploy на staging")).toBe("ru");
  expect(languageOf("Tolong ubah ini untuk saya")).toBe("id");
  expect(languageOf("ok")).toBeUndefined();
  // Once tied with Polish on the word I, and was answered in German.
  expect(
    languageOf(
      "I keep thinking about the flowers nobody picks up. They stand there until they fade.",
    ),
  ).toBe("en");
  expect(answerIn(["ok", "Угу.", "Thanks for that"])).toContain("Russian");
});

test("keys and private links in earlier words never reach a model", () => {
  const secrets = [
      "sk-" + "x".repeat(24),
      "123456789:" + "A".repeat(35),
      "https://board.example/join/" + "b".repeat(24),
    ],
    word = {
      at: "2026-12-01",
      where: "bakery",
      text: "The oven key is " + secrets.join(" and "),
    };
  const lines = [masked(word).text, ...fitting([word], "oven")];
  expect(lines).toHaveLength(2);
  for (const line of lines) {
    expect(line).toContain("The oven");
    for (const secret of secrets) expect(line).not.toContain(secret);
  }
});

test("a teammate's agent knows only the workspaces their login opens, at the moment it is asked", async () => {
  const data = path.join(home, "data"),
    shop = path.join(root, "shop"),
    secret = path.join(shop, ".board/harness/chats/c2/turns"),
    turn = crypto.randomUUID();
  mkdirSync(data, { recursive: true });
  mkdirSync(secret, { recursive: true });
  writeFileSync(
    path.join(data, "settings.json"),
    JSON.stringify({ port: 59999, root }),
  );
  process.env.APETOWN_HOME = data;
  process.env.APETOWN_PERSONAL_ROOT = path.join(home, "personal");
  writeFileSync(path.join(shop, "GOALS.md"), "# Shop");
  writeFileSync(
    path.join(secret, turn + ".json"),
    JSON.stringify({
      id: turn,
      at: "2026-12-09T08:00:00.000Z",
      text: "The prepayment surprise is a red bicycle.",
      answer: "The bicycle is ordered.",
    }),
  );
  const login = (more: object = {}) =>
    writeFileSync(
      path.join(data, "team-accounts.json"),
      JSON.stringify([
        {
          id: "ann-id",
          name: "Ann",
          username: "ann",
          workspace: "bakery",
          passwordHash: "",
          mustChange: false,
          sessions: [],
          ...more,
        },
      ]),
    );
  const mine = personFolder("ann-id"),
    use = async (name: string, args: Record<string, unknown> = {}) =>
      (await personalTool(mine, { name, args })) as {
        content: string;
        isError?: boolean;
      };
  login();
  const now = await use("work_now");
  expect(now.content).toContain("## bakery");
  const tried = [
    now,
    await use("words_search", { pattern: "prepayment" }),
    await use("words_search", { pattern: "prepayment", workspace: "shop" }),
    await use("workspace_read", { workspace: "shop" }),
    await use("workspace_read", { workspace: "shop", turn }),
    await use("workspace_read", { workspace: "bakery", turn }),
    await use("workspace_read", { workspace: "../shop" }),
    await use("task_models", { workspace: "shop" }),
    await use("workspace_message", {
      workspace: "shop",
      words: "Every loaf needs a prepayment.",
      text: "Ask for a prepayment.",
    }),
  ];
  for (const { content } of tried)
    expect(content).not.toMatch(/bicycle|# shop/i);
  expect(tried.slice(2).every((result) => result.isError)).toBe(true);
  // Her own words are found, the owner's words in the same workspace are not hers.
  expect(tried[1]!.content).toContain("Every loaf needs a prepayment.");
  expect(tried[1]!.content).not.toContain("we all know each other");

  login({ also: ["shop"] });
  expect((await use("work_now")).content).toContain("## shop");
  for (const closed of [
    { projectId: "one-project" },
    { mustChange: true },
    { id: "someone-else" },
  ]) {
    login(closed);
    const refused = await use("work_now");
    expect(refused.isError).toBe(true);
    expect(refused.content).toBe("This login opens no whole workspace now.");
    await expect(liveState(mine)).rejects.toThrow("no whole workspace");
  }
});
