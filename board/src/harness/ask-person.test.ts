import { afterAll, expect, test } from "bun:test";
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
import { DecisionService } from "../decisions.ts";
import { deliveryProjectFolder } from "../delivery-projects.ts";
import { noticesFor, tell } from "../notices.ts";
import { authorIn } from "../people.ts";
import { TeamAccounts } from "../team-accounts.ts";
import { askTeammate } from "./ask-person.ts";
import {
  askedOf,
  liveState,
  personalTool,
  personFolder,
} from "./personal-agent.ts";
import { projectChatFolder } from "./project-chats.ts";

// Invented people of an invented rowing club.
const home = realpathSync(mkdtempSync(path.join(tmpdir(), "arpeh-ask-"))),
  root = path.join(home, "workspaces"),
  data = path.join(home, "data"),
  before = {
    APETOWN_HOME: process.env.APETOWN_HOME,
    APETOWN_PERSONAL_ROOT: process.env.APETOWN_PERSONAL_ROOT,
  };
afterAll(() => {
  for (const [name, value] of Object.entries(before))
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  rmSync(home, { recursive: true, force: true });
});

test("what one person wants from another reaches them as that person's question, and the answer goes back", async () => {
  process.env.APETOWN_HOME = data;
  process.env.APETOWN_PERSONAL_ROOT = path.join(home, "personal");
  mkdirSync(data, { recursive: true });
  writeFileSync(
    path.join(data, "settings.json"),
    JSON.stringify({ port: 59997, root }),
  );
  mkdirSync(path.join(root, "team", ".board"), { recursive: true });
  writeFileSync(path.join(root, "team", "GOALS.md"), "# team");
  const project = randomUUID(),
    folder = deliveryProjectFolder(root, "team", project);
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
  for (const name of ["Ann", "Bob"])
    await accounts.add("team", {
      name,
      username: name.toLowerCase(),
      password: "a-test-password-1",
    });
  const file = path.join(data, "team-accounts.json"),
    logins = JSON.parse(readFileSync(file, "utf8"));
  for (const login of logins) login.mustChange = false;
  writeFileSync(file, JSON.stringify(logins));

  const id = (name: string) => accounts.all().find((m) => m.name === name)!.id,
    o = { dir: data, root, accounts, decisions: new DecisionService(root) },
    list = (name: string) =>
      noticesFor(o, name === "Owner" ? "owner" : id(name)),
    chat = randomUUID(),
    dir = projectChatFolder(root, "team", chat);
  mkdirSync(path.join(dir, "turns"), { recursive: true });
  writeFileSync(
    path.join(dir, "chat.json"),
    JSON.stringify({ id: chat, projectId: project, title: "Club" }),
  );
  let minute = 0;
  const start = Date.now() - 3_600_000;
  const wrote = (text: string, more: object) => {
    const turn = randomUUID();
    writeFileSync(
      path.join(dir, "turns", turn + ".json"),
      JSON.stringify({
        id: turn,
        at: new Date(start + ++minute * 60_000).toISOString(),
        text,
        answer: "Noted.",
        ...more,
      }),
    );
    return turn;
  };
  const as = (name: string) => ({
      by: name,
      author: authorIn("team", id(name)),
    }),
    ask = (turn: string, to: string, text: string) =>
      askTeammate(root, "team", chat, turn, { to, text });

  const wish = wrote("Ask Bob to let me post on the club page.", as("Ann"));
  for (const [to, text] of [
    ["Cid", "Let Ann post."],
    ["Ann", "Let Ann post."],
    ["Bob", "  "],
    ["Bob", "x".repeat(2001)],
  ] as const)
    expect(() => ask(wish, to, text)).toThrow("NOT ASKED");
  expect(list("Bob").items).toEqual([]);

  const question =
    "Can you let me post on the club page? Press Invite and enter ann@club.";
  expect(ask(wish, "bob", question)).toContain("Asked Bob.");
  expect(list("Bob").items).toMatchObject([
    {
      kind: "asked",
      who: "Ann",
      ray: "team",
      project: "Club",
      text: question,
      seen: false,
    },
  ]);
  expect(list("Bob").items[0]!.href).toBe(
    "/board/p/team?project=" + project + "#turn-" + wish,
  );
  // No decision was made of it, and nobody else is told.
  expect(o.decisions.list(["team"])).toEqual([]);
  for (const name of ["Ann", "Owner"]) expect(list(name).items).toEqual([]);

  // Bob's own agent knows who asks what, and puts nothing under it that he did not write.
  const bob = personFolder(id("Bob"));
  expect(askedOf(bob)).toMatchObject([{ answered: false }]);
  const state = await liveState(bob);
  expect(state).toContain(question);
  expect(state).toContain("| Ann |");
  expect(await liveState(personFolder(id("Ann")))).not.toContain(question);
  expect(
    await personalTool(bob, {
      name: "answer_person",
      args: { question: askedOf(bob)[0]!.id, words: "Yes, done." },
    }),
  ).toMatchObject({ isError: true });

  // His answer in that discussion reaches Ann, and the question is no longer open.
  const reply = wrote("How do I do that?", { ...as("Bob"), follows: wish });
  tell(o, {
    id: reply,
    ray: "team",
    chat,
    text: "How do I do that?",
    from: id("Bob"),
  });
  expect(list("Ann").items).toMatchObject([
    { kind: "message", who: "Bob", text: "How do I do that?" },
  ]);
  expect(askedOf(bob)).toMatchObject([{ answered: true }]);

  // A name after an @ already told him.
  const named = wrote("@Bob open the club page", as("Ann"));
  expect(() => ask(named, "Bob", "Open the club page.")).toThrow(
    "NOT ASKED AGAIN",
  );

  // The owner is named as the owner, a reply that went on still speaks for its writer, and a turn no person started for nobody.
  ask(wrote("Ask Bob for the key", { ownerAccess: true }), "Bob", "The key?");
  expect(list("Bob").items[0]).toMatchObject({ who: "Owner" });
  ask(
    wrote("Continue", { source: "event", originTurn: wish }),
    "Bob",
    "Still the page?",
  );
  expect(list("Bob").items[0]).toMatchObject({ who: "Ann" });
  ask(wrote("A check failed", { source: "event" }), "Owner", "Which key?");
  expect(list("Owner").items[0]).toMatchObject({ kind: "asked", who: "" });
}, 60_000);
