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
import { changeRemote, withRemote } from "./remote-notices.ts";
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

test("the owner's notices of a connected board are shown here and marked as seen there", async () => {
  const sent: Record<string, unknown>[] = [],
    server = Bun.serve({
      port: 0,
      async fetch(req) {
        const url = new URL(req.url);
        if (url.pathname === "/board/p/far")
          return new Response(
            '<script id="board-page-data">{"token":"t"}</script>',
          );
        if (url.pathname === "/api/board/projects")
          return Response.json({ projects: [{ ray: "far" }] });
        if (
          url.pathname !== "/api/personal/notices" ||
          !url.searchParams.has("local")
        )
          return new Response(null, { status: 404 });
        if (req.method === "POST")
          sent.push({
            ...((await req.json()) as object),
            token: req.headers.get("x-decision-token"),
          });
        const seen = sent.some((change) => change.seen);
        return Response.json({
          unseen: seen ? 0 : 1,
          items: [
            {
              ids: ["far-1"],
              kind: "mention",
              who: "Dan",
              ray: "far",
              project: "Boat",
              text: "@Owner look",
              at: "2026-12-02T00:00:00.000Z",
              seen,
              href: "/board/p/far#turn-far-1",
            },
          ],
          people: [{ id: "dan", name: "Dan", follows: false }],
          chats: {},
        });
      },
    }),
    url = "http://127.0.0.1:" + server.port,
    boards = [
      { name: "Server", url },
      { name: "Gone", url: "http://127.0.0.1:1" },
    ],
    here = () =>
      withRemote({ unseen: 0, items: [], people: [], chats: {} }, boards);
  try {
    // The first answer never waits for the other board.
    expect(here().items).toEqual([]);
    for (
      let i = 0;
      i < 100 && !(here().items.length && here().away!.length);
      i++
    )
      await Bun.sleep(20);
    const got = here();
    expect([got.unseen, got.away]).toEqual([1, ["Gone"]]);
    expect(got.items[0]).toMatchObject({
      board: "Server",
      href: url + "/board/p/far#turn-far-1",
    });
    expect(got.people).toEqual([
      { id: "dan", name: "Dan", follows: false, board: "Server" },
    ]);
    expect(await changeRemote({ seen: ["far-1", "near-1"] }, boards)).toEqual({
      seen: ["near-1"],
    });
    expect(here().unseen).toBe(0);
    await changeRemote(
      { follow: { person: "dan" }, on: true, board: "Server" },
      boards,
    );
    expect(sent).toEqual([
      { seen: ["far-1"], token: "t" },
      { follow: { person: "dan" }, on: true, token: "t" },
    ]);
  } finally {
    server.stop(true);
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
