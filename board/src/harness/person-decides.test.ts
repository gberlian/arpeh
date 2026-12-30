import { afterAll, beforeAll, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ask, wait } from "../decisions.ts";
import { deliveryProjectFolder } from "../delivery-projects.ts";
import { authorIn } from "../people.ts";
import { projectAgentContext } from "../project-agent-context.ts";
import { TeamAccounts } from "../team-accounts.ts";
import { RULES_FILE } from "../workspace-rules.ts";
import {
  liveState,
  personalTool,
  personFolder,
  rulesFor,
} from "./personal-agent.ts";
import {
  ChatError,
  projectChatFolder,
  sendToChat,
  startQueuedTurn,
} from "./project-chats.ts";

// Invented people of an invented rowing club.
const home = realpathSync(mkdtempSync(path.join(tmpdir(), "arpeh-decides-"))),
  root = path.join(home, "workspaces"),
  data = path.join(home, "data"),
  team = path.join(root, "team"),
  project = randomUUID(),
  chat = randomUUID(),
  before = {
    APETOWN_HOME: process.env.APETOWN_HOME,
    APETOWN_PERSONAL_ROOT: process.env.APETOWN_PERSONAL_ROOT,
  };
let ann = "",
  author = "";
beforeAll(async () => {
  process.env.APETOWN_HOME = data;
  process.env.APETOWN_PERSONAL_ROOT = path.join(home, "personal");
  mkdirSync(data, { recursive: true });
  writeFileSync(
    path.join(data, "settings.json"),
    JSON.stringify({ port: 59996, root }),
  );
  mkdirSync(path.join(team, ".board"), { recursive: true });
  writeFileSync(path.join(team, "GOALS.md"), "# team");
  const folder = deliveryProjectFolder(root, "team", project);
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    path.join(folder, "project.json"),
    JSON.stringify({
      id: project,
      title: "Club",
      purpose: "",
      expectations: [],
      createdAt: "2026-12-01T00:00:00.000Z",
    }),
  );
  const accounts = new TeamAccounts(data);
  await accounts.add("team", {
    name: "Ann",
    username: "ann",
    password: "a-test-password-1",
  });
  const file = path.join(data, "team-accounts.json"),
    logins = JSON.parse(readFileSync(file, "utf8"));
  for (const login of logins) login.mustChange = false;
  writeFileSync(file, JSON.stringify(logins));
  const id = accounts.all()[0]!.id;
  ann = personFolder(id);
  author = authorIn("team", id);
  const dir = projectChatFolder(root, "team", chat);
  mkdirSync(path.join(dir, "turns"), { recursive: true });
  writeFileSync(
    path.join(dir, "chat.json"),
    JSON.stringify({
      id: chat,
      projectId: project,
      title: "Club",
      createdAt: "2026-12-01T00:00:00.000Z",
    }),
  );
});
afterAll(() => {
  for (const [name, value] of Object.entries(before))
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  rmSync(home, { recursive: true, force: true });
});
const says = (text: string) => {
  const id = randomUUID();
  writeFileSync(
    path.join(projectChatFolder(root, "team", chat), "turns", id + ".json"),
    JSON.stringify({
      id,
      at: new Date().toISOString(),
      text,
      answer: "Noted.",
      by: "Ann",
      author,
    }),
  );
};
const options = [
  { key: "blue", label: "Blue" },
  { key: "red", label: "Red" },
];
const answer = (args: Record<string, unknown>) =>
  personalTool(ann, {
    name: "decision_answer",
    args: { workspace: "team", ...args },
  });

test("the personal agent sees every open decision and closes one only with what the person decided", async () => {
  const asked = ["Boat", "Flag", "Dock", "Oars", "Song"].map((title) =>
    ask(
      team,
      title,
      "Which colour?",
      options,
      true,
      undefined,
      undefined,
      undefined,
      undefined,
      project,
    ),
  );
  const state = await liveState(ann);
  for (const { id, title } of asked)
    expect(state).toContain(title + " (Club, " + id + ")");
  const boat = asked[0]!.id;
  expect(
    (
      await personalTool(ann, {
        name: "decision_read",
        args: { workspace: "team", decision: boat },
      })
    ).content,
  ).toContain("Which colour?");
  // Words the person never wrote decide nothing, neither as the reason nor as a note.
  expect(
    await answer({
      decision: boat,
      answer: JSON.stringify({ key: "blue" }),
      words: "Take the blue one.",
    }),
  ).toMatchObject({ isError: true });
  says("Take the blue boat, it is easier to see.");
  expect(
    await answer({
      decision: boat,
      answer: JSON.stringify({ key: "blue", note: "It is also cheaper." }),
      words: "Take the blue boat, it is easier to see.",
    }),
  ).toMatchObject({ isError: true });
  expect(wait(team, boat)).toBeNull();
  const done = await answer({
    decision: boat,
    answer: JSON.stringify({ key: "blue" }),
    words: "Take the blue boat, it is easier to see.",
  });
  expect(done.isError).toBeFalsy();
  expect(wait(team, boat)).toMatchObject({ key: "blue", by: "Ann", author });
  expect(await liveState(ann)).not.toContain(boat);
  // It is closed: a second answer from the conversation never replaces the first.
  expect(
    await answer({
      decision: boat,
      answer: JSON.stringify({ key: "red" }),
      words: "Take the blue boat, it is easier to see.",
    }),
  ).toMatchObject({ isError: true });
  expect(wait(team, boat)).toMatchObject({ key: "blue" });
});

test("several questions close together, and one without an answer is asked first", async () => {
  const many = ask(
    team,
    "Regatta",
    "",
    [],
    true,
    undefined,
    undefined,
    [
      { key: "day", question: "Which day?", options, text: true },
      { key: "place", question: "Which place?", options, text: true },
    ],
    undefined,
    project,
  );
  says("The day is red, and the place I leave open.");
  const given = {
    decision: many.id,
    answer: JSON.stringify({ day: { key: "red" } }),
    words: "The day is red, and the place I leave open.",
  };
  const first = await answer(given);
  expect(first.isError).toBe(true);
  expect(first.content).toContain("Which place?");
  expect(wait(team, many.id)).toBeNull();
  expect((await answer({ ...given, leave_rest: "yes" })).isError).toBeFalsy();
  expect(wait(team, many.id)).toMatchObject({
    answers: { day: { key: "red" } },
  });
});

test("an urgent message starts before everything else that waits, and the others keep their order", () => {
  const busy = () => {
      throw new ChatError("busy", 409);
    },
    started: string[] = [],
    start = ((_root: string, _ray: string, _id: string, input: any) => {
      started.push(input.text);
      return { id: input.id };
    }) as any;
  for (const [text, urgent] of [
    ["one", false],
    ["two", false],
    ["now", true],
  ] as const)
    expect(
      sendToChat(
        root,
        "team",
        chat,
        text,
        busy as any,
        undefined,
        {},
        { by: "Ann", author, urgent },
      ),
    ).toBe("queued");
  while (startQueuedTurn(root, "team", chat, start));
  expect(started).toEqual(["now", "one", "two"]);
});

test("the way of working a workspace agreed on reaches every agent there and no other workspace", () => {
  expect(rulesFor(ann)).toBe("");
  expect(projectAgentContext(root, "team", project)).not.toContain(
    "How everyone works",
  );
  mkdirSync(path.join(team, "docs"), { recursive: true });
  writeFileSync(path.join(team, RULES_FILE), "Always name the wind first.");
  for (const told of [
    rulesFor(ann),
    rulesFor("owner"),
    projectAgentContext(root, "team", project),
  ]) {
    expect(told).toContain("Always name the wind first.");
    expect(told).toContain("How everyone works in team");
  }
  mkdirSync(path.join(root, "other", ".board"), { recursive: true });
  writeFileSync(path.join(root, "other", "GOALS.md"), "# other");
  mkdirSync(path.join(root, "other", "docs"), { recursive: true });
  writeFileSync(path.join(root, "other", RULES_FILE), "Never row alone.");
  expect(rulesFor(ann)).not.toContain("Never row alone.");
  expect(rulesFor("owner")).toContain("Never row alone.");
});
