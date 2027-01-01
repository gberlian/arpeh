import { expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  changeNotices,
  handleNotices,
  mentioned,
  noticesFor,
  tell,
} from "./notices.ts";
import { TeamAccounts } from "./team-accounts.ts";

test("a person is told about their name, followed teammates and assigned decisions, only where they may read", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "arpeh-notices-")),
    root = path.join(dir, "workspaces");
  try {
    for (const ray of ["team", "other"]) {
      mkdirSync(path.join(root, ray, ".board"), { recursive: true });
      writeFileSync(path.join(root, ray, "GOALS.md"), "# " + ray);
    }
    const accounts = new TeamAccounts(dir);
    for (const [ray, name] of [
      ["team", "Ann"],
      ["team", "Ann Lee"],
      ["team", "Bob"],
      ["other", "Cid"],
    ] as const)
      await accounts.add(ray, {
        name,
        username: name.toLowerCase().replace(" ", "-"),
        password: "a-test-password-1",
      });
    const id = (name: string) =>
        accounts.all().find((m) => m.name === name)!.id,
      open = [
        {
          id: "d-1",
          ray: "team",
          state: "pending",
          decision: { title: "Pick a colour" },
        },
      ],
      decisions = {
        list: (_: unknown, ids: string[]) =>
          open.filter((d) => ids.includes(d.id)),
      } as any,
      o = { dir, root, accounts, decisions },
      chatDir = path.join(root, "team", ".board", "harness", "chats", "c1");
    mkdirSync(path.join(chatDir, "turns"), { recursive: true });
    writeFileSync(
      path.join(chatDir, "chat.json"),
      JSON.stringify({ id: "c1" }),
    );
    let n = 0;
    const says = (from: string, text: string) => {
      const turn = "m" + ++n;
      writeFileSync(
        path.join(chatDir, "turns", turn + ".json"),
        JSON.stringify({ text, ...(from === "Owner" ? {} : { by: from }) }),
      );
      tell(o, {
        id: turn,
        ray: "team",
        chat: "c1",
        text,
        from: from === "Owner" ? "owner" : id(from),
      });
      return turn;
    };
    const list = (name: string) =>
      noticesFor(o, name === "Owner" ? "owner" : id(name)).items.map((x) => [
        x.kind,
        x.who,
        x.text,
        x.ids.length,
      ]);

    // Longest name first; an address calls nobody.
    const people = [
      { id: "1", handle: "Ann" },
      { id: "2", handle: "Ann Lee" },
    ];
    expect([...mentioned("Hi @ann lee, mail ann@ann", people)]).toEqual(["2"]);
    expect([...mentioned("(@Ann) and @Annette", people)]).toEqual(["1"]);

    says("Bob", "Nobody follows this yet");
    expect(list("Ann")).toEqual([]);
    const call = says("Bob", "@Ann please look, not @Cid");
    expect(list("Ann")).toEqual([
      ["mention", "Bob", "@Ann please look, not @Cid", 1],
    ]);
    expect(list("Ann Lee")).toEqual([]);
    expect(list("Cid")).toEqual([]);
    // The words are never kept in the notices.
    expect(
      readFileSync(path.join(dir, "notices", id("Ann") + ".json"), "utf8"),
    ).not.toContain("please");

    // Whoever writes in a chat follows it; messages of one chat are one line.
    says("Owner", "I join");
    says("Bob", "one");
    says("Bob", "two");
    expect(list("Owner")).toEqual([["message", "Bob", "two", 2]]);
    // Bob wrote first, so he follows the chat as well.
    expect(list("Bob")).toEqual([["message", "Owner", "I join", 1]]);
    changeNotices(o, "owner", { seen: noticesFor(o, "owner").items[0]!.ids });
    expect(noticesFor(o, "owner").unseen).toBe(0);
    changeNotices(o, "owner", { follow: { chat: "team/c1" }, on: false });
    says("Bob", "three");
    expect(noticesFor(o, "owner").unseen).toBe(0);
    changeNotices(o, id("Ann Lee"), {
      follow: { person: id("Bob") },
      on: true,
    });
    says("Bob", "four");
    expect(list("Ann Lee")).toEqual([["message", "Bob", "four", 1]]);
    expect(() =>
      changeNotices(o, id("Cid"), { follow: { chat: "team/c1" }, on: true }),
    ).toThrow("No such chat");
    expect(() =>
      changeNotices(o, id("Cid"), { follow: { person: id("Bob") }, on: true }),
    ).toThrow("share no workspace");

    // A decision given to someone, until it is answered.
    writeFileSync(
      path.join(root, "team", ".board", "assignments.json"),
      JSON.stringify({
        "d-1": {
          to: id("Ann"),
          event: "e1",
          by: "owner",
          at: new Date(Date.now() + 1000).toISOString(),
        },
      }),
    );
    expect(list("Ann")[0]).toEqual(["assigned", "Owner", "Pick a colour", 1]);
    open.length = 0;
    expect(list("Ann").some(([kind]) => kind === "assigned")).toBe(false);

    // A deleted message and withdrawn access take the words away.
    rmSync(path.join(chatDir, "turns", call + ".json"));
    expect(list("Ann")).toEqual([]);
    const lee = id("Ann Lee");
    accounts.revoke("team", lee);
    expect(noticesFor(o, lee).items).toEqual([]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 60_000);

test("a connected board is not polled or changed by reading and clearing notifications; @ can still find its contacts", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "local-notices-")),
    root = path.join(dir, "workspaces"),
    before = process.env.APETOWN_HOME,
    requests: string[] = [],
    server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch(req) {
        const url = new URL(req.url);
        requests.push(req.method + " " + url.pathname + url.search);
        if (url.searchParams.has("contacts"))
          return Response.json({ here: [{ id: "dan", handle: "Dan" }] });
        return Response.json({
          unseen: 1,
          items: [{ ids: ["far-1"], text: "Only there" }],
          people: [{ id: "dan", name: "Dan", follows: true }],
        });
      },
    });
  process.env.APETOWN_HOME = dir;
  try {
    mkdirSync(path.join(root, "team", ".board"), { recursive: true });
    writeFileSync(path.join(root, "team", "GOALS.md"), "# Team");
    writeFileSync(
      path.join(dir, "remote-boards.json"),
      JSON.stringify([
        { name: "server", url: "http://127.0.0.1:" + server.port },
      ]),
    );
    const accounts = new TeamAccounts(dir),
      ask = (query = "", body?: object) =>
        handleNotices(
          new Request(
            "http://board.test/api/personal/notices" + query,
            body ? { method: "POST", body: JSON.stringify(body) } : {},
          ),
          "owner",
          true,
          root,
          accounts,
          { list: () => [] } as any,
        );
    for (const response of [
      await ask(),
      await ask("", { seen: ["far-1", "near-1"] }),
      await ask(),
    ]) {
      expect(await response.json()).toMatchObject({
        unseen: 0,
        items: [],
        people: [],
      });
    }
    expect(
      (await ask("", { board: "server", follow: { person: "dan" }, on: true }))
        .status,
    ).toBe(400);
    expect(requests).toEqual([]);
    expect(await (await ask("?contacts=1&ray=*")).json()).toEqual({
      here: [{ id: "dan", handle: "Dan" }],
    });
    expect(await (await ask("?contacts=1&ray=*&local=1")).json()).toEqual({
      here: [],
    });
    expect(requests).toEqual([
      "GET /api/personal/notices?local=1&ray=*&contacts=1",
    ]);
  } finally {
    server.stop(true);
    if (before === undefined) delete process.env.APETOWN_HOME;
    else process.env.APETOWN_HOME = before;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("@ offers everyone a person can write to, whatever page is open, and nobody else", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "arpeh-tags-")),
    root = path.join(dir, "workspaces"),
    before = process.env.APETOWN_HOME;
  process.env.APETOWN_HOME = dir;
  try {
    const accounts = new TeamAccounts(dir);
    for (const [ray, name] of [
      ["team", "Ann"],
      ["team", "Bob"],
      ["other", "Cid"],
    ] as const) {
      mkdirSync(path.join(root, ray, ".board"), { recursive: true });
      writeFileSync(path.join(root, ray, "GOALS.md"), "# " + ray);
      await accounts.add(ray, {
        name,
        username: name.toLowerCase(),
        password: "a-test-password-1",
      });
    }
    const offered = async (person: string, ray: string) => {
      const answer = await handleNotices(
        new Request(
          "http://board.test/api/personal/notices?local=1&ray=" +
            encodeURIComponent(ray),
        ),
        person,
        true,
        root,
        accounts,
        { list: () => [] } as any,
      );
      return (await answer.json()).here
        ?.map((one: { handle: string }) => one.handle)
        .sort();
    };
    const ann = accounts.all().find(({ name }) => name === "Ann")!.id;
    expect(await offered("owner", "*")).toEqual(["Ann", "Bob", "Cid"]);
    expect(await offered("owner", "team")).toEqual(["Ann", "Bob"]);
    expect(await offered(ann, "*")).toEqual(["Bob", "Owner"]);
    expect(await offered(ann, "other")).toBeUndefined();
  } finally {
    if (before === undefined) delete process.env.APETOWN_HOME;
    else process.env.APETOWN_HOME = before;
    rmSync(dir, { recursive: true, force: true });
  }
});
