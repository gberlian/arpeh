import { afterAll, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ask, DecisionService } from "./decisions.ts";
import { deliveryProjectFolder } from "./delivery-projects.ts";
import { personalTool, personFolder } from "./harness/personal-agent.ts";
import { changeNotices, noticesFor } from "./notices.ts";
import { forwardableAway, forwardAway } from "./remote-notices.ts";
import { TeamAccounts } from "./team-accounts.ts";

// Invented people and an invented boatyard.
const home = realpathSync(mkdtempSync(path.join(tmpdir(), "arpeh-forward-"))),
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

test("a document and a decision reach the named teammate as a reference, only where both may open it", async () => {
  process.env.APETOWN_HOME = data;
  process.env.APETOWN_PERSONAL_ROOT = path.join(home, "personal");
  mkdirSync(data, { recursive: true });
  writeFileSync(
    path.join(data, "settings.json"),
    JSON.stringify({ port: 59998, root }),
  );
  for (const ray of ["team", "other"]) {
    mkdirSync(path.join(root, ray, ".board"), { recursive: true });
    writeFileSync(path.join(root, ray, "GOALS.md"), "# " + ray);
  }
  const project = randomUUID(),
    repo = path.join(home, "boat"),
    plan = path.join(repo, "docs", "hull.md");
  mkdirSync(path.join(repo, ".git"), { recursive: true });
  mkdirSync(path.dirname(plan), { recursive: true });
  writeFileSync(plan, "# Hull repair plan\n\nSecret epoxy.");
  writeFileSync(path.join(home, "outside.md"), "# Outside");
  mkdirSync(path.join(root, "other", "docs"), { recursive: true });
  writeFileSync(path.join(root, "other", "docs", "theirs.md"), "# Theirs");
  const folder = deliveryProjectFolder(root, "team", project);
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    path.join(folder, "project.json"),
    JSON.stringify({
      id: project,
      title: "Boat",
      purpose: "",
      expectations: [],
      createdAt: "2026-12-01T00:00:00.000Z",
      repository: repo,
    }),
  );
  const colour = ask(path.join(root, "team"), "Hull colour", "Which one?", [
    { key: "blue", label: "Blue" },
  ]);
  const accounts = new TeamAccounts(data);
  for (const [ray, name] of [
    ["team", "Ann"],
    ["team", "Bob"],
    ["other", "Cid"],
  ] as const)
    await accounts.add(ray, {
      name,
      username: name.toLowerCase(),
      password: "a-test-password-1",
    });
  // A login that has chosen its own password.
  const file = path.join(data, "team-accounts.json"),
    logins = JSON.parse(readFileSync(file, "utf8"));
  for (const login of logins) login.mustChange = false;
  writeFileSync(file, JSON.stringify(logins));
  const id = (name: string) => accounts.all().find((m) => m.name === name)!.id,
    o = { dir: data, root, accounts, decisions: new DecisionService(root) },
    list = (name: string) =>
      noticesFor(o, name === "Owner" ? "owner" : id(name));
  const said = (who: string, text: string) => {
    const turn = randomUUID(),
      dir = path.join(home, "personal", who, ".board/harness/chats/c1/turns");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      path.join(dir, turn + ".json"),
      JSON.stringify({ id: turn, at: new Date().toISOString(), text }),
    );
  };
  const use = async (
    who: string,
    name: string,
    args: Record<string, unknown>,
  ) =>
    (await personalTool(who, { name, args })) as {
      content: string;
      isError?: boolean;
    };

  const words =
    "Forward the hull repair plan to Ann. Tell her the keel comes first.";
  said("owner", words);
  const found = await use("owner", "forward_find", { words: "hull" }),
    ref = "repo:" + project + "/docs/hull.md";
  expect(found.content).toContain(ref + " | team / Boat | document");
  expect(found.content).toContain("decision:" + colour.id);
  expect(found.content).toContain("Who can get something from team: Ann, Bob.");

  const send = (more: object = {}, who = "owner") =>
    use(who, "forward", {
      to: "Ann",
      workspace: "team",
      reference: ref,
      words: "Forward the hull repair plan to Ann.",
      ...more,
    });
  // Nothing goes out on words the person did not write, to a stranger, or for something that is not there.
  for (const wrong of [
    { words: "Forward everything to Ann." },
    { note: "You are late." },
    { to: "Cid" },
    { reference: "repo:" + project + "/docs/none.md" },
    { reference: "repo:" + project + "/../boat/docs/hull.md" },
    { reference: "repo:" + project + "/../outside.md" },
    { reference: "rays:other/docs/theirs.md", to: "Ann" },
    { reference: "decision:d-none" },
    { workspace: "other" },
  ])
    expect([wrong, (await send(wrong)).isError]).toEqual([wrong, true]);
  expect(list("Ann").items).toEqual([]);

  const sent = await send({ note: "the keel comes first." });
  expect(sent.content).toContain('Forwarded "Hull repair plan" to Ann.');
  const [notice] = list("Ann").items;
  expect(notice).toMatchObject({
    kind: "forward",
    who: "Owner",
    ray: "team",
    project: "Boat",
    text: "Hull repair plan",
    note: "the keel comes first.",
    doc: ref,
    seen: false,
  });
  expect(new URL(notice!.href, "http://b").searchParams.get("doc")).toBe(ref);
  for (const name of ["Owner", "Bob", "Cid"])
    expect(list(name).items).toEqual([]);
  // Only the reference is kept, so a new title shows at once.
  const kept = path.join(data, "notices", id("Ann") + "-forwarded");
  expect(
    readFileSync(path.join(kept, readdirSync(kept)[0]!), "utf8"),
  ).not.toMatch(/repair|epoxy/i);
  writeFileSync(plan, "# Hull plan, second draft");
  expect(list("Ann").items[0]!.text).toBe("Hull plan, second draft");
  changeNotices(o, id("Ann"), { seen: notice!.ids });
  expect(list("Ann").unseen).toBe(0);

  // A teammate forwards a decision; it stays readable once it is answered.
  const ann = personFolder(id("Ann"));
  said(ann, "Send Bob the hull colour decision.");
  const decision = {
    to: "bob",
    reference: "decision:" + colour.id,
    words: "Send Bob the hull colour decision.",
  };
  expect((await send(decision, ann)).isError).toBeFalsy();
  o.decisions.answer("team", colour.id, "blue", "", false, false, {
    owner: true,
  });
  expect(list("Bob").items).toMatchObject([
    { kind: "forward", who: "Ann", text: "Hull colour", decision: colour.id },
  ]);
  // Someone of another workspace can neither find nor forward it.
  const cid = personFolder(id("Cid"));
  said(cid, "Send Bob the hull colour decision.");
  expect(
    (await use(cid, "forward_find", { words: "hull" })).content,
  ).not.toMatch(/Boat|colour/);
  expect((await send(decision, cid)).isError).toBe(true);

  // Withdrawn access and a deleted document take the notice away.
  const now = JSON.parse(readFileSync(file, "utf8"));
  now.find((login: { name: string }) => login.name === "Bob").workspace =
    "other";
  writeFileSync(file, JSON.stringify(now));
  expect(list("Bob").items).toEqual([]);
  rmSync(plan);
  expect(list("Ann").items).toEqual([]);
}, 60_000);

test("the owner forwards to a teammate of a connected board there, and an old board is named", async () => {
  const got: unknown[] = [],
    board = (answers: boolean) =>
      Bun.serve({
        port: 0,
        async fetch(req) {
          const url = new URL(req.url);
          if (url.pathname === "/board/p/far")
            return new Response(
              '<script id="board-page-data">{"token":"t"}</script>',
            );
          if (url.pathname === "/api/board/projects")
            return Response.json({
              projects: [{ ray: answers ? "far" : "old" }],
            });
          if (!answers) return Response.json({ unseen: 0, items: [] });
          if (req.method === "POST") {
            got.push(await req.json());
            return Response.json({ forwarded: { to: "Dan", title: "Sails" } });
          }
          return Response.json({
            found: [
              {
                kind: "document",
                title: "Sails",
                ref: "rays:far/docs/sails.md",
                ray: "far",
                project: "",
                at: "2026-12-02T00:00:00.000Z",
                to: ["Dan"],
              },
            ],
          });
        },
      }),
    fresh = board(true),
    old = board(false),
    boards = [
      { name: "Old", url: "http://127.0.0.1:" + old.port },
      { name: "Server", url: "http://127.0.0.1:" + fresh.port },
    ];
  try {
    const { found, away } = await forwardableAway(boards, "sails", "");
    expect(found).toMatchObject([{ board: "Server", ray: "far", to: ["Dan"] }]);
    expect(away).toEqual([expect.stringContaining("The Old board")]);
    const sent = { ray: "far", to: "Dan", ref: found[0]!.ref };
    expect(await forwardAway(boards, sent)).toEqual({
      to: "Dan",
      title: "Sails",
    });
    expect(got).toEqual([{ forward: sent }]);
    await expect(forwardAway(boards, { ...sent, ray: "none" })).rejects.toThrow(
      "NOT FORWARDED",
    );
    await expect(
      forwardAway(boards, { ...sent, ray: "old" }),
    ).rejects.toThrow();
  } finally {
    fresh.stop(true);
    old.stop(true);
  }
});
