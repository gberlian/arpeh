// Owner 20 Dec: a message sent while the agent works waits; when the reply ends, every waiting message is one next turn.
import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  ChatError,
  createProjectChat,
  listProjectChats,
  projectChatView,
  queueProjectChat,
  resumeQuotaWaits,
  scanQuotaWaits,
  runProjectChatTurn,
  stopWaitingForQuota,
} from "./project-chats.ts";
import { QuotaOut } from "./turn-routing.ts";

function workspace() {
  const root = mkdtempSync(path.join(tmpdir(), "apetown-queue-"));
  const dir = path.join(root, "museum");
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

test("a message sent while the agent works waits and several merge into one next turn", async () => {
  const { root, dir } = workspace();
  try {
    const chat = await createProjectChat(root, "museum", { title: "Release" });
    const chatDir = path.join(dir, ".board", "harness", "chats", chat.id),
      turns = path.join(chatDir, "turns");
    const running = crypto.randomUUID(),
      first = crypto.randomUUID(),
      second = crypto.randomUUID();
    writeFileSync(
      path.join(turns, running + ".json"),
      JSON.stringify({
        id: running,
        at: new Date().toISOString(),
        text: "Check the build",
        pid: process.pid,
      }),
    );
    expect(
      queueProjectChat(root, "museum", chat.id, {
        id: first,
        text: "Also fix the footer",
        queue: true,
        ownerAccess: true,
      }),
    ).toEqual({ id: first, queued: true });
    await Bun.sleep(5);
    expect(
      queueProjectChat(root, "museum", chat.id, {
        id: second,
        text: "And the header",
        queue: true,
        ownerAccess: true,
      }),
    ).toEqual({ id: second, queued: true });
    // A resend of the same message is not queued twice; a caller that does not queue is still refused.
    expect(
      queueProjectChat(root, "museum", chat.id, {
        id: first,
        text: "Also fix the footer",
        queue: true,
        ownerAccess: true,
      }),
    ).toEqual({ id: first, queued: true });
    expect(() =>
      queueProjectChat(root, "museum", chat.id, {
        id: crypto.randomUUID(),
        text: "x",
      }),
    ).toThrow("still working");
    const view = await projectChatView(root, "museum", chat.id);
    expect(view.busy).toBe(true);
    expect(view.waiting.map((item) => [item.id, item.text])).toEqual([
      [first, "Also fix the footer"],
      [second, "And the header"],
    ]);
    // The running turn is never interrupted: it replies, then the two waiting messages start as one turn.
    await runProjectChatTurn(
      root,
      "museum",
      chat.id,
      running,
      async () => "Build is green.",
    );
    expect(
      JSON.parse(readFileSync(path.join(turns, running + ".json"), "utf8"))
        .answer,
    ).toContain("Build is green.");
    const next = readdirSync(turns).filter(
      (f) => /^[0-9a-f-]{36}\.json$/.test(f) && f !== running + ".json",
    );
    expect(next).toEqual([first + ".json"]);
    const turn = JSON.parse(
      readFileSync(path.join(turns, first + ".json"), "utf8"),
    );
    expect(turn.text).toBe("Also fix the footer\n\nAnd the header");
    expect(turn.ownerAccess).toBe(true);
    expect(readdirSync(path.join(chatDir, "queued"))).toEqual([]);
    if (turn.pid) {
      try {
        process.kill(turn.pid);
      } catch {}
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// Owner 21 Dec: turn 153 stopped on a used-up subscription and turn 154 took the next message onto it, so both were lost.
test("a turn that stops for quota keeps its request and every waiting message, starts nothing more, and resumes when the quota resets", async () => {
  delete process.env.APETOWN_CLAUDE_SUBSCRIPTION;
  const quotaDir = mkdtempSync(path.join(tmpdir(), "apetown-quota-"));
  process.env.APETOWN_QUOTA_FILE = path.join(quotaDir, "usage.json");
  const { root } = workspace();
  try {
    const chat = await createProjectChat(root, "museum", { title: "Release" });
    const turns = path.join(
      root,
      "museum",
      ".board",
      "harness",
      "chats",
      chat.id,
      "turns",
    );
    const running = crypto.randomUUID(),
      waiting = crypto.randomUUID();
    writeFileSync(
      path.join(turns, running + ".json"),
      JSON.stringify({
        id: running,
        at: new Date().toISOString(),
        text: "Publish the release",
        pid: process.pid,
        provider: "claude",
        ownerAccess: true,
      }),
    );
    queueProjectChat(root, "museum", chat.id, {
      id: waiting,
      text: "Then update the changelog",
      queue: true,
      ownerAccess: true,
    });
    await runProjectChatTurn(root, "museum", chat.id, running, async () => {
      throw Error("The Claude subscription reached its usage limit.");
    });
    // Nothing started on the used-up subscription: both requests wait, in order, and the chat says it waits for quota.
    expect(
      readdirSync(turns).filter((f) => /^[0-9a-f-]{36}\.json$/.test(f)),
    ).toEqual([]);
    const view: any = await projectChatView(root, "museum", chat.id);
    expect(view.quotaWait).toBeTruthy();
    expect(view.waiting.map((item: any) => item.text)).toEqual([
      "Publish the release",
      "Then update the changelog",
    ]);
    expect(view.waiting[0].id).toBe(running);
    // A message sent now waits too, and nothing starts while the quota is used up.
    expect(
      queueProjectChat(root, "museum", chat.id, {
        id: crypto.randomUUID(),
        text: "And tag it",
        queue: true,
        ownerAccess: true,
      }),
    ).toMatchObject({ queued: true });
    expect(
      resumeQuotaWaits(root, "museum", {
        start: (() => {
          throw Error("started too early");
        }) as any,
      }),
    ).toEqual([]);
    // When the quota resets (no reading: half an hour later) the waiting messages start as one turn, in the order sent.
    const started: string[] = [];
    expect(
      resumeQuotaWaits(root, "museum", {
        now: Date.now() + 31 * 60_000,
        start: ((_r: string, _w: string, _c: string, input: any) => {
          started.push(String(input.text));
          return { id: String(input.id) };
        }) as any,
      }),
    ).toEqual([chat.id]);
    expect(started).toHaveLength(1);
    expect(started[0]).toBe(
      "Publish the release\n\nThen update the changelog\n\nAnd tag it",
    );
    console.log(
      "waiting while out of quota:",
      view.waiting.length,
      "| resumed as one turn:",
      started.length,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(quotaDir, { recursive: true, force: true });
    delete process.env.APETOWN_QUOTA_FILE;
  }
});

// Owner 24 Dec: "wtf with arpeh project being stuck for 10hrs": a turn slept on its quota with seven messages behind it.
test("a turn that finds no quota steps aside: a message on another model starts, it goes on from its finished steps later, and Stop ends it for good", async () => {
  const { root } = workspace();
  try {
    const chat = await createProjectChat(root, "museum", { title: "Release" });
    const turns = path.join(
        root,
        "museum",
        ".board",
        "harness",
        "chats",
        chat.id,
        "turns",
      ),
      saved = (id: string) =>
        JSON.parse(readFileSync(path.join(turns, id + ".json"), "utf8"));
    const running = crypto.randomUUID(),
      behind = crypto.randomUUID(),
      hours = 3_600_000,
      until = Date.now() + 50 * hours;
    writeFileSync(
      path.join(turns, running + ".json"),
      JSON.stringify({
        id: running,
        at: new Date().toISOString(),
        text: "Publish the release",
        pid: process.pid,
        provider: "codex",
        auth: "chatgpt-plan",
        model: "gpt-6.3-astra",
        effort: "high",
        ownerAccess: true,
      }),
    );
    queueProjectChat(root, "museum", chat.id, {
      id: behind,
      text: "Fix the footer",
      queue: true,
      ownerAccess: true,
      model: "claude-sonnet-5-5",
    });
    await runProjectChatTurn(
      root,
      "museum",
      chat.id,
      running,
      async ({ record }) => {
        record({
          kind: "start",
          id: "s1",
          name: "run",
          title: "Build the site",
          input: {},
        });
        record({ kind: "end", id: "s1", output: "built", failed: false });
        throw new QuotaOut({ until, guessed: false });
      },
    );
    expect(saved(running).error).toContain(
      "waiting for ChatGPT quota, so this turn paused after 1 step",
    );
    expect(saved(behind)).toMatchObject({
      text: "Fix the footer",
      model: "claude-sonnet-5-5",
    });
    try {
      process.kill(saved(behind).pid);
    } catch {}
    await Bun.sleep(100);
    writeFileSync(
      path.join(turns, behind + ".json"),
      JSON.stringify({
        ...saved(behind),
        answer: "Fixed.",
        error: undefined,
        endedAt: new Date().toISOString(),
      }),
    );
    const view = await projectChatView(root, "museum", chat.id);
    expect(view.busy).toBe(false);
    expect(view.waiting).toMatchObject([
      {
        quota: true,
        model: "gpt-6.3-astra",
        effort: "high",
        text: expect.stringContaining("Publish the release"),
      },
    ]);
    expect(view.quotaWait).toMatchObject({ resetsAt: until, count: 1 });
    expect(listProjectChats(root, "museum")[0]).toMatchObject({
      running: false,
      quotaWait: { resetsAt: until, scope: "ChatGPT" },
    });
    const seen: any[] = [],
      start = ((_r: string, _w: string, _c: string, input: any) => {
        seen.push(input);
        throw new ChatError("busy", 409);
      }) as any;
    resumeQuotaWaits(root, "museum", { now: until - 60_000, start });
    expect(seen).toEqual([]);
    resumeQuotaWaits(root, "museum", { now: until + 1, start });
    expect(seen).toMatchObject([
      { model: "gpt-6.3-astra", continues: { from: running, origin: running } },
    ]);
    // A slow probe must not put a message back after the owner stopped it.
    const probing = scanQuotaWaits(root, "museum", {
      start,
      available: async () => {
        expect(stopWaitingForQuota(root, "museum", chat.id).line).toBe(
          "Stopped 1 waiting message.",
        );
        return true;
      },
    });
    expect(await probing).toEqual([]);
    resumeQuotaWaits(root, "museum", { now: until + 1, start });
    expect(seen).toHaveLength(1);
    const after = await projectChatView(root, "museum", chat.id);
    expect(after.waiting).toEqual([]);
    expect(after.quotaWait).toBeUndefined();
    expect(after.turns.filter((t) => t.stopped).map((t) => t.error)).toEqual([
      "Stopped by the owner while it waited for quota.",
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// Owner 25 Dec: a provider that only asks to slow down is not out of quota, and the page must not say so.
test("a turn the provider keeps asking to slow down waits on its own model and is not called out of quota", async () => {
  const { root } = workspace();
  try {
    const chat = await createProjectChat(root, "museum", { title: "Release" }),
      running = crypto.randomUUID(),
      until = Date.now() + 300_000;
    const file = path.join(
      root,
      "museum",
      ".board",
      "harness",
      "chats",
      chat.id,
      "turns",
      running + ".json",
    );
    writeFileSync(
      file,
      JSON.stringify({
        id: running,
        at: new Date().toISOString(),
        text: "Publish the release",
        pid: process.pid,
        provider: "codex",
        auth: "chatgpt-plan",
        model: "gpt-6.3-astra",
        effort: "high",
        ownerAccess: true,
      }),
    );
    await runProjectChatTurn(
      root,
      "museum",
      chat.id,
      running,
      async ({ record }) => {
        record({
          kind: "start",
          id: "s1",
          name: "run",
          title: "Build the site",
          input: {},
        });
        record({ kind: "end", id: "s1", output: "built", failed: false });
        throw new QuotaOut({ until, guessed: true }, true);
      },
    );
    expect(JSON.parse(readFileSync(file, "utf8")).error).toBe(
      "The provider is not taking requests for this model right now, so this turn paused after 1 step. It goes on from there by itself.",
    );
    const view = await projectChatView(root, "museum", chat.id);
    let probes = 0;
    await scanQuotaWaits(root, "museum", {
      available: async () => {
        probes++;
        return false;
      },
    });
    expect(probes).toBe(0);
    expect(view.quotaWait).toMatchObject({
      slow: true,
      resetsAt: until,
      count: 1,
    });
    expect(view.waiting).toMatchObject([
      { model: "gpt-6.3-astra", effort: "high" },
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

import { MemoryOut } from "./claude-code.ts";
// Owner 29 Dec: the reply blamed the sign-in when the system had ended Claude for memory.
test("a reply whose AI program was ended for memory is left for the board to continue", async () => {
  const { root } = workspace();
  try {
    const chat = await createProjectChat(root, "museum", { title: "Release" });
    const turns = path.join(
        root,
        "museum",
        ".board",
        "harness",
        "chats",
        chat.id,
        "turns",
      ),
      running = crypto.randomUUID();
    writeFileSync(
      path.join(turns, running + ".json"),
      JSON.stringify({
        id: running,
        at: new Date().toISOString(),
        text: "Check the build",
        pid: process.pid,
      }),
    );
    await runProjectChatTurn(root, "museum", chat.id, running, async () => {
      throw new MemoryOut();
    });
    const turn = JSON.parse(
      readFileSync(path.join(turns, running + ".json"), "utf8"),
    );
    expect(turn.memoryOut).toBe(true);
    expect(turn.error).toBeUndefined();
    expect(turn.answer).toBeUndefined();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a reviewer limit parks just the submission, keeps its work and retries it on reset", async () => {
  const { root } = workspace();
  try {
    const chat = await createProjectChat(root, "museum", { title: "Check" });
    const id = crypto.randomUUID(),
      until = Date.now() + 3600000;
    const turns = path.join(
      root,
      "museum",
      ".board",
      "harness",
      "chats",
      chat.id,
      "turns",
    );
    writeFileSync(
      path.join(turns, id + ".json"),
      JSON.stringify({
        id,
        at: new Date().toISOString(),
        text: "Save the check",
        pid: process.pid,
        provider: "codex",
        auth: "chatgpt-plan",
        model: "gpt-6.3-astra",
        effort: "high",
        ownerAccess: true,
      }),
    );
    await runProjectChatTurn(
      root,
      "museum",
      chat.id,
      id,
      async ({ record }) => {
        record({
          kind: "start",
          id: "save",
          name: "check_save",
          title: "Verify",
          input: { card: "example" },
        });
        record({
          kind: "end",
          id: "save",
          output:
            "The check was not saved. The authorized reviewers are out of quota.",
          failed: true,
        });
        throw new QuotaOut({ until, guessed: false }, false, until, true);
      },
    );
    const view = await projectChatView(root, "museum", chat.id);
    expect(view.quotaWait).toMatchObject({
      scope: "reviewer",
      review: true,
      count: 1,
      resetsAt: until,
    });
    const seen: any[] = [];
    const start = ((_r: string, _w: string, _c: string, input: any) => {
      seen.push(input);
      throw new ChatError("busy", 409);
    }) as any;
    let probes = 0;
    await scanQuotaWaits(root, "museum", {
      start,
      available: async () => {
        probes++;
        return true;
      },
    });
    expect(probes).toBe(0);
    expect(seen).toEqual([]);
    resumeQuotaWaits(root, "museum", { now: until + 1, start });
    expect(seen).toMatchObject([
      {
        model: "gpt-6.3-astra",
        effort: "high",
        continues: { from: id, origin: id },
      },
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
