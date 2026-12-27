// Owner 22 Dec: a pending board restart waited for hours because new turns kept starting.
import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createProjectChat,
  projectChatView,
  queueProjectChat,
  resumeHeldTurns,
  runProjectChatTurn,
} from "./project-chats.ts";
import { endHold, holdTurns, restartHold } from "./restart-hold.ts";

function workspace() {
  const root = mkdtempSync(path.join(tmpdir(), "arpeh-hold-")),
    dir = path.join(root, "museum");
  mkdirSync(path.join(dir, ".board", "harness"), { recursive: true });
  writeFileSync(
    path.join(dir, ".board", "harness.json"),
    JSON.stringify({
      provider: "claude",
      auth: "relay",
      model: "claude-sonnet-5-5",
    }),
  );
  writeFileSync(path.join(dir, "GOALS.md"), "# Museum\n");
  for (const args of [
    ["init", "-q"],
    ["config", "user.name", "T"],
    ["config", "user.email", "t@localhost"],
    ["add", "."],
    ["commit", "-qm", "start"],
  ])
    execFileSync("git", args, { cwd: dir, stdio: "pipe" });
  return { root, dir };
}

test("a pending restart holds new turns and the restarted board starts them", async () => {
  const { root, dir } = workspace();
  try {
    const chat = await createProjectChat(root, "museum", { title: "Release" });
    const chatDir = path.join(dir, ".board", "harness", "chats", chat.id),
      turns = path.join(chatDir, "turns");
    const saved = () =>
      readdirSync(turns).filter((f) => /^[0-9a-f-]{36}\.json$/.test(f));
    const running = crypto.randomUUID(),
      later = crypto.randomUUID(),
      launched = crypto.randomUUID();
    writeFileSync(
      path.join(turns, running + ".json"),
      JSON.stringify({
        id: running,
        at: new Date().toISOString(),
        text: "Check the build",
        pid: process.pid,
      }),
    );
    // The restart is asked for while this turn works: the turn still replies, and nothing starts after it.
    await runProjectChatTurn(root, "museum", chat.id, running, async () => {
      holdTurns(root, 60_000);
      return "Build is green.";
    });
    expect(
      JSON.parse(readFileSync(path.join(turns, running + ".json"), "utf8"))
        .answer,
    ).toContain("Build is green.");
    // A board from before the hold launches a turn anyway: it goes back to the queue without calling the model.
    const image = {
      hash: "a".repeat(64),
      name: "plan.pdf",
      type: "application/pdf",
      size: 3,
    };
    const long = "Long joined request " + "x".repeat(20_000);
    writeFileSync(
      path.join(turns, launched + ".json"),
      JSON.stringify({
        id: launched,
        at: new Date().toISOString(),
        text: long,
        pid: process.pid,
        by: "Oleg",
        author: "oleg",
        model: "claude-opus-5-6",
        effort: "high",
        images: [image],
      }),
    );
    let called = false;
    await runProjectChatTurn(root, "museum", chat.id, launched, async () => {
      called = true;
      return "no";
    });
    expect(called).toBe(false);
    expect(
      queueProjectChat(root, "museum", chat.id, {
        id: later,
        text: "Then tag it",
        queue: true,
        ownerAccess: true,
      }),
    ).toEqual({ id: later, queued: true });
    expect(saved()).toEqual([running + ".json"]);
    const view: any = await projectChatView(root, "museum", chat.id);
    expect([view.busy, view.restartWait]).toEqual([false, true]);
    expect(view.waiting.map((item: any) => item.id)).toEqual([launched, later]);

    const started: any[] = [];
    const start = ((_root: string, _ray: string, _id: string, input: any) => {
      started.push(input);
      return { id: input.id };
    }) as any;
    expect(resumeHeldTurns(root, "museum", start)).toEqual([]);
    endHold(root);
    expect(resumeHeldTurns(root, "museum", start)).toEqual([chat.id]);
    expect(resumeHeldTurns(root, "museum", start)).toEqual([]);
    // Once, with its own ID, writer, model and file; the owner's message stays next in line.
    expect(started).toHaveLength(1);
    expect(started[0]).toMatchObject({
      id: launched,
      text: long,
      merged: true,
      by: "Oleg",
      author: "oleg",
      model: "claude-opus-5-6",
      effort: "high",
      retainedImages: [image],
    });
    expect(started[0].ownerAccess).toBeUndefined();
    expect(
      readdirSync(path.join(chatDir, "queued")).map((f) => f.slice(-41, -5)),
    ).toEqual([later]);
    console.log(
      "The running turn replied; two later requests waited; the restarted board started the first once, unchanged.",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("wait-idle --hold keeps the hold for the restart and lifts it when it gives up", async () => {
  const { root } = workspace();
  let left = 1;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () =>
      Response.json({
        turns:
          left-- > 0
            ? [{ ray: "museum", chat: "abcdefgh", turn: "t", at: "now" }]
            : [],
      }),
  });
  const wait = async (...args: string[]) => {
    const child = Bun.spawn(
      [
        process.execPath,
        fileURLToPath(new URL("../wait-idle.ts", import.meta.url)),
        "--port",
        String(server.port),
        "--root",
        root,
        ...args,
      ],
      { stdout: "pipe", stderr: "pipe" },
    );
    const out = await new Response(child.stdout).text();
    return { code: await child.exited, out };
  };
  try {
    expect((await wait("--hold", "--timeout", "30")).code).toBe(0);
    expect(restartHold(root)).toBeTruthy();
    expect((await wait("--release")).code).toBe(0);
    expect(restartHold(root)).toBeNull();
    left = 99;
    expect((await wait("--hold", "--timeout", "1")).code).toBe(1);
    expect(restartHold(root)).toBeNull();
    // A hold nobody lifted ends by itself.
    holdTurns(root, 1000, Date.now() - 2000);
    expect(restartHold(root)).toBeNull();
    expect(existsSync(path.join(root, "museum"))).toBe(true);
  } finally {
    server.stop(true);
    rmSync(root, { recursive: true, force: true });
  }
}, 30_000);

test("an idle chat starts while a long turn in another workspace delays the update", async () => {
  const { root, dir } = workspace();
  let pending: Promise<number> | undefined;
  const other = path.join(root, "second");
  const { cpSync } = await import("node:fs");
  cpSync(dir, other, { recursive: true });
  const a = await createProjectChat(root, "museum", { title: "Long" }),
    b = await createProjectChat(root, "second", { title: "Idle" });
  const { runningTurns } = await import("./project-chats.ts");
  let seen = false;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => {
      seen = true;
      return Response.json({ turns: runningTurns(root, "museum") });
    },
  });
  const execute = async (
    ray: string,
    chat: string,
    fn: () => Promise<string>,
  ) => {
    const id = crypto.randomUUID(),
      file = path.join(
        root,
        ray,
        ".board",
        "harness",
        "chats",
        chat,
        "turns",
        id + ".json",
      );
    writeFileSync(
      file,
      JSON.stringify({
        id,
        at: new Date().toISOString(),
        text: "work",
        pid: process.pid,
      }),
    );
    await runProjectChatTurn(root, ray, chat, id, fn);
    expect(JSON.parse(readFileSync(file, "utf8")).answer).toContain("finished");
  };
  try {
    await execute("museum", a.id, async () => {
      const child = Bun.spawn(
        [
          process.execPath,
          fileURLToPath(new URL("../wait-idle.ts", import.meta.url)),
          "--port",
          String(server.port),
          "--root",
          root,
          "--hold",
          "--timeout",
          "12",
        ],
        { stdout: "inherit" },
      );
      pending = child.exited;
      while (!seen && child.exitCode === null) await Bun.sleep(10);
      expect(runningTurns(root, "museum")).toHaveLength(1);
      const start = Date.now();
      await execute("second", b.id, async () => {
        const ms = Date.now() - start;
        console.log("Idle chat started in " + ms + " ms");
        expect(ms).toBeLessThan(60000);
        expect(restartHold(root)).toBeNull();
        return "finished";
      });
      return "finished";
    });
    expect(await pending).toBe(0);
    expect(restartHold(root)).toBeTruthy();
  } finally {
    server.stop(true);
    rmSync(root, { recursive: true, force: true });
  }
}, 20000);

test("one missed status reading does not cancel the restart", async () => {
  const { root } = workspace();
  let asked = 0;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () =>
      asked++ === 0
        ? new Response("busy", { status: 503 })
        : Response.json({ turns: [] }),
  });
  try {
    const child = Bun.spawn(
      [
        process.execPath,
        fileURLToPath(new URL("../wait-idle.ts", import.meta.url)),
        "--port",
        String(server.port),
        "--root",
        root,
        "--hold",
        "--timeout",
        "30",
      ],
      { stdout: "ignore", stderr: "ignore" },
    );
    expect(await child.exited).toBe(0);
    expect(asked).toBeGreaterThan(2);
    expect(restartHold(root)).toBeTruthy();
  } finally {
    server.stop(true);
    rmSync(root, { recursive: true, force: true });
  }
}, 30_000);

test("an update waits for a sign-in, but not for replies that go on across the restart", async () => {
  const { root } = workspace();
  let signIns = 2;
  const at = "now";
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () =>
      Response.json({
        turns: [
          { ray: "museum", chat: "marked", turn: "a", at, outlives: true },
          { ray: "museum", chat: "unmarked", turn: "b", at },
          ...(signIns-- > 0
            ? [{ ray: "museum", chat: "sign-in", turn: "sign-in", at }]
            : []),
        ],
      }),
  });
  const wait = async (...args: string[]) => {
    const child = Bun.spawn(
      [
        process.execPath,
        fileURLToPath(new URL("../wait-idle.ts", import.meta.url)),
        "--port",
        String(server.port),
        "--root",
        root,
        "--hold",
        ...args,
      ],
      { stdout: "pipe", stderr: "pipe" },
    );
    const out = await new Response(child.stdout).text();
    return { code: await child.exited, out };
  };
  try {
    const all = await wait("--timeout", "30", "--replies-outlive");
    expect(all.code).toBe(0);
    expect(all.out).toContain("museum/sign-in");
    expect(all.out).toContain("2 running turn(s) go on across the restart");
    endHold(root);
    const marked = await wait("--timeout", "1");
    expect(marked.code).toBe(1);
    expect(marked.out).toContain(
      "Waiting for 1 running turn(s): museum/unmarked",
    );
    expect(restartHold(root)).toBeNull();
  } finally {
    server.stop(true);
    rmSync(root, { recursive: true, force: true });
  }
}, 30_000);

test("moving bgrun waits for every reply and keeps the next message of its own chat back", async () => {
  const { root } = workspace();
  const turn = (chat: string) => ({
    ray: "museum",
    chat,
    turn: "t",
    at: "now",
    outlives: true,
  });
  let answers = [
    [turn("own"), turn("other")],
    [turn("own")],
    [turn("own")],
    [],
  ];
  const held: boolean[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => {
      held.push(!!restartHold(root));
      return Response.json({
        turns: answers.length > 1 ? answers.shift() : answers[0],
      });
    },
  });
  const wait = (...args: string[]) =>
    Bun.spawn(
      [
        process.execPath,
        fileURLToPath(new URL("../wait-idle.ts", import.meta.url)),
        "--port",
        String(server.port),
        "--root",
        root,
        "--timeout",
        "60",
        "--hold",
        "--every-reply",
        "--own-chat",
        "own",
        "--hold-for",
        "180",
        ...args,
      ],
      { stdout: "ignore", stderr: "inherit" },
    ).exited;
  try {
    expect(await wait()).toBe(0);
    // Chats stay open while another one replies; the hold begins when only its own reply is left.
    expect(held).toEqual([false, false, true, true, true]);
    expect(Date.parse(restartHold(root)!.until) - Date.now()).toBeGreaterThan(
      60_000,
    );
    endHold(root);
    answers = [[turn("own")]];
    expect(await wait("--own-wait", "2")).toBe(1);
    expect(restartHold(root)).toBeNull();
  } finally {
    server.stop(true);
    rmSync(root, { recursive: true, force: true });
  }
}, 60_000);
