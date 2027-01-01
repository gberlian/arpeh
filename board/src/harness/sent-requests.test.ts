import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { addBoardTask } from "../board-tasks.ts";
import { createDeliveryProject } from "../delivery-projects.ts";
import { createNewProject } from "../new-project.ts";
import { handleProjectChats } from "../project-chat-routes.ts";
import { projectChatTools } from "./project-chat-agent.tsx";
import {
  changeRequest,
  ChatError,
  enableDeliveryAgent,
  ensureWorkspaceAgent,
  openCardTopic,
  projectChatFolder,
  projectChatView,
  queueProjectChat,
  sendToChat,
  startQueuedTurn,
} from "./project-chats.ts";
import { passFollowUp, personalTool } from "./personal-agent.ts";
import { rememberSent, sentTool } from "./sent-requests.ts";
import { sendToWorkspace } from "./workspace-messages.ts";

const temp = () =>
  realpathSync(mkdtempSync(path.join(tmpdir(), "arpeh-sent-")));
async function workspace(name: string) {
  const root = temp();
  await createNewProject(
    root,
    { name, mission: "Guide", provider: "codex" },
    { testConnection: async () => ({ ok: true, model: "test", detail: "" }) },
  );
  const project = async (title: string) => {
    const made = createDeliveryProject(root, name, { id: randomUUID(), title });
    return { ...made, chat: await enableDeliveryAgent(root, name, made) };
  };
  const turn = (chat: string, id: string, more: object) => {
    const dir = path.join(projectChatFolder(root, name, chat), "turns");
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, id + ".json");
    writeFileSync(
      file,
      JSON.stringify({
        id,
        at: new Date().toISOString(),
        text: "Running",
        ...more,
      }),
    );
    return file;
  };
  /** What the chat would start now, in order. Nothing really starts. */
  const started = (chat: string) => {
    const seen: any[] = [];
    while (
      startQueuedTurn(root, name, chat, ((
        _r: string,
        _w: string,
        _c: string,
        input: any,
      ) => {
        seen.push(input);
        return { id: input.id };
      }) as any)
    );
    return seen;
  };
  return { root, project, turn, started };
}
const idOf = (content: unknown) =>
  /[(]turn ([0-9a-f-]{36})[)]/.exec(String(content))![1]!;

test("an agent edits a waiting request in its place, takes one back, and is told when one has started", async () => {
  const { root, project, turn, started } = await workspace("team");
  const child = Bun.spawn([process.execPath, "-e", "await Bun.sleep(60000)"]);
  try {
    const guide = await project("Guide"),
      site = await project("Site"),
      boss = await ensureWorkspaceAgent(root, "team");
    const tools = (chat: any, ownerAccess: boolean) => {
        const run = projectChatTools(root, "team", root, undefined, chat, {
          ownerAccess,
        });
        return (name: string, args: Record<string, unknown> = {}) =>
          run({ name, id: randomUUID(), args } as any);
      },
      agent = tools(guide.chat, true);
    const busy = randomUUID();
    turn(site.chat.id, busy, { pid: process.pid });
    const send = async (text: string) =>
      idOf(
        (await agent("project_message", { project: site.id, text })).content,
      );
    const first = await send("Move the server");
    await Bun.sleep(3);
    const typed = randomUUID();
    queueProjectChat(root, "team", site.chat.id, {
      id: typed,
      text: "Typed by the owner",
      ownerAccess: true,
      queue: true,
    });
    await Bun.sleep(3);
    const second = await send("Delete the old page");
    const waiting = async () =>
      (await projectChatView(root, "team", site.chat.id)).waiting;
    const before = await waiting();
    expect(before.map((m) => m.id)).toEqual([first, typed, second]);
    const listed = String((await agent("requests_sent")).content);
    expect(listed.match(/WAITING/g)).toHaveLength(2);

    // Nobody else changes it: another agent, a person's message, a turn without the owner's rights.
    for (const [who, id] of [
      [tools(boss, true), first],
      [agent, typed],
      [tools(guide.chat, false), first],
    ] as const)
      for (const name of ["request_edit", "request_take_back"]) {
        const no = await who(name, { turn: id, text: "Mine now", stop: "yes" });
        expect(no.isError).toBe(true);
      }
    expect(await waiting()).toEqual(before);

    const edited = await agent("request_edit", {
      turn: first,
      text: "[Workspace agent] Leave the server where it is",
    });
    expect(String(edited.content)).toStartWith("Changed.");
    const back = await agent("request_take_back", { turn: second });
    expect(String(back.content)).toContain("never runs there");
    expect(
      (await agent("request_edit", { turn: second, text: "x" })).isError,
    ).toBe(true);
    const after = await waiting();
    expect(after).toHaveLength(2);
    const { edited: mark, ...rest } = after[0]!;
    expect(mark?.at).toBeTruthy();
    const { edited: _none, ...old } = before[0]!;
    expect(rest).toEqual({
      ...old,
      text: "[Guide project's agent] Leave the server where it is",
    });

    turn(site.chat.id, busy, { answer: "done" });
    const ran = started(site.chat.id);
    expect(ran.map((m) => [m.id, m.text])).toEqual([
      [first, "[Guide project's agent] Leave the server where it is"],
      [typed, "Typed by the owner"],
    ]);
    expect(ran[0].edited.at).toBeTruthy();

    // Started: the agent hears so and nothing changes, until it chooses to stop that reply.
    const file = turn(site.chat.id, first, {
      text: ran[0].text,
      ownerAccess: true,
      pid: child.pid,
    });
    const later = randomUUID();
    queueProjectChat(root, "team", site.chat.id, {
      id: later,
      text: "Typed later",
      ownerAccess: true,
      queue: true,
    });
    const saved = readFileSync(file, "utf8");
    for (const name of ["request_edit", "request_take_back"]) {
      const late = await agent(name, { turn: first, text: "Too late" });
      expect(late.isError).toBe(true);
      expect(String(late.content)).toContain("has already started");
    }
    expect(readFileSync(file, "utf8")).toBe(saved);
    expect(String((await agent("requests_sent")).content)).toContain("STARTED");
    const stop = path.join(path.dirname(file), first + ".stop.json");
    // Stands in for the reply's own program, which ends when it is told to stop.
    const program = setInterval(() => {
      if (!existsSync(stop)) return;
      clearInterval(program);
      const { by, at } = JSON.parse(readFileSync(stop, "utf8"));
      writeFileSync(
        file,
        JSON.stringify({
          ...JSON.parse(saved),
          error: "Stopped by the " + by,
          stopped: { by, at, ran: [] },
          endedAt: new Date().toISOString(),
        }),
      );
    }, 10);
    const stopped = await agent("request_edit", {
      turn: first,
      text: "Only write the plan",
      stop: "yes",
    });
    expect(stopped.isError).toBe(false);
    expect(String(stopped.content)).toContain("already changed stays");
    const next = idOf(stopped.content);
    expect(JSON.parse(readFileSync(file, "utf8")).stopped.by).toBe(
      "Guide project's agent",
    );
    expect(started(site.chat.id).map((m) => [m.id, m.text])).toEqual([
      [next, "[Guide project's agent] Only write the plan"],
      [later, "Typed later"],
    ]);
    console.log(
      "edited in place: 1, taken back: 1, told it had started: 2, stopped and corrected: 1",
    );
  } finally {
    child.kill();
    rmSync(root, { recursive: true, force: true });
  }
});

test("a request that starts at the moment it is edited runs with the words its sender was told", async () => {
  const { root, project } = await workspace("team");
  const chat = (await project("Site")).chat.id,
    dir = projectChatFolder(root, "team", chat),
    module = path.join(import.meta.dir, "project-chats.ts");
  const rounds = 60;
  // Another process takes the queue, as the program of a reply that ends does.
  const child = Bun.spawn(
    [
      process.execPath,
      "-e",
      `import { startQueuedTurn } from ${JSON.stringify(module)};
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
const dir = ${JSON.stringify(dir)};
mkdirSync(dir + "/turns", { recursive: true });
writeFileSync(dir + "/ready", "");
for (let n = 0; n < ${rounds}; n++) {
  while (!existsSync(dir + "/go-" + n)) await Bun.sleep(0);
  const from = performance.now() + Number(readFileSync(dir + "/go-" + n, "utf8"));
  while (performance.now() < from);
  startQueuedTurn(${JSON.stringify(root)}, "team", ${JSON.stringify(chat)}, (_r, _w, _c, input) => {
    writeFileSync(dir + "/turns/" + input.id + ".json", JSON.stringify({ id: input.id, at: new Date().toISOString(), text: input.text, answer: "ok" }));
    return { id: input.id };
  });
  writeFileSync(dir + "/out-" + n, "");
}`,
    ],
    { stderr: "inherit" },
  );
  const until = async (file: string) => {
    for (const end = Date.now() + 10_000; !existsSync(file);) {
      if (Date.now() > end) throw Error("No " + file);
      await Bun.sleep(1);
    }
  };
  try {
    await until(path.join(dir, "ready"));
    const told: Record<string, number> = {};
    // The start is moved towards the moment of the edit, so that each of them is first about half the time.
    let delay = 2;
    for (let n = 0; n < rounds; n++) {
      const id = randomUUID();
      sendToChat(
        root,
        "team",
        chat,
        "[Guide project's agent] old " + n,
        (() => {
          throw new ChatError("busy", 409);
        }) as any,
        id,
      );
      const go = path.join(dir, "go-" + n);
      writeFileSync(go + ".new", String(delay));
      renameSync(go + ".new", go);
      const { change } = await changeRequest(root, "team", chat, id, {
        text: "new " + n,
      });
      await until(path.join(dir, "out-" + n));
      told[change] = (told[change] ?? 0) + 1;
      delay = Math.max(0, delay + (change === "edited" ? -0.3 : 0.3));
      const ran = JSON.parse(
        readFileSync(path.join(dir, "turns", id + ".json"), "utf8"),
      ).text;
      expect([change, ran]).toEqual([
        change,
        "[Guide project's agent] " +
          (change === "edited" ? "new " : "old ") +
          n,
      ]);
    }
    expect(told.edited).toBeGreaterThan(5);
    expect(told.ended).toBeGreaterThan(5);
    console.log("what the sender was told, always true:", JSON.stringify(told));
  } finally {
    child.kill();
    rmSync(root, { recursive: true, force: true });
  }
}, 60_000);

test("a request on another board is edited and taken back there, and an older board never counts as changed", async () => {
  const here = await workspace("team"),
    there = await workspace("away");
  const guide = await here.project("Guide"),
    infra = await there.project("infra");
  let older = false;
  const server = Bun.serve({
    port: 0,
    fetch: async (req) => {
      const at = new URL(req.url).pathname;
      if (at === "/api/board/projects")
        return Response.json({ projects: [{ ray: "away" }] });
      if (at === "/board/p/away")
        return new Response(
          '<script id="board-page-data">{"token":"tok"}</script>',
        );
      if (at === "/api/rays/away/projects")
        return Response.json({ projects: [{ id: infra.id, title: "infra" }] });
      if (at === "/api/rays/away/projects/" + infra.id + "/chat") {
        const { id, text } = (await req.json()) as any;
        return Response.json(
          queueProjectChat(there.root, "away", infra.chat.id, {
            id,
            text,
            ownerAccess: true,
            queue: true,
          }),
          { status: 202 },
        );
      }
      if (older && req.method === "POST") return Response.json({ events: [] });
      return handleProjectChats(req, there.root, ["away"], true, true);
    },
  });
  const remotes = [{ name: "server", url: "http://127.0.0.1:" + server.port }];
  try {
    const busy = randomUUID();
    there.turn(infra.chat.id, busy, { pid: process.pid });
    const send = async (text: string) =>
      idOf(
        await sendToWorkspace(
          here.root,
          "team",
          { workspace: "away", project: "infra", text },
          "workspace agent",
          {
            remotes,
            sent: (placed) =>
              rememberSent(
                here.root,
                "team",
                guide.chat.id,
                placed,
                text,
                true,
              ),
          },
        ),
      );
    const use = (name: string, args: Record<string, unknown> = {}) =>
      sentTool(here.root, "team", guide.chat.id, { name, args }, true, remotes);
    const first = await send("Prepare the move");
    await Bun.sleep(3);
    const second = await send("Order a server");
    expect((await use("requests_sent")).content.match(/WAITING/g)).toHaveLength(
      2,
    );
    older = true;
    for (const name of ["request_edit", "request_take_back"])
      await expect(use(name, { turn: first, text: "x" })).rejects.toThrow(
        "NOT CHANGED",
      );
    older = false;
    expect(
      (await use("request_edit", { turn: first, text: "Do not move it" }))
        .content,
    ).toStartWith("Changed.");
    expect(
      (await use("request_take_back", { turn: second })).content,
    ).toContain("never runs there");
    there.turn(infra.chat.id, busy, { answer: "done" });
    expect(there.started(infra.chat.id).map((m) => [m.id, m.text])).toEqual([
      [first, "[from team workspace agent] Do not move it"],
    ]);
    there.turn(infra.chat.id, first, { pid: process.pid });
    const late = await use("request_take_back", { turn: first });
    expect([
      late.isError,
      late.content.includes("has already started"),
    ]).toEqual([true, true]);
    server.stop(true);
    expect((await use("requests_sent")).content).toContain("NOT KNOWN");
    await expect(use("request_take_back", { turn: first })).rejects.toThrow(
      "NOT KNOWN",
    );
    console.log(
      "on the other board: 1 edited, 1 taken back, older board refused 2",
    );
  } finally {
    server.stop(true);
    for (const { root } of [here, there])
      rmSync(root, { recursive: true, force: true });
  }
});

test("the personal agent edits a waiting order with the person's own words, takes one back, and is told when one has started", async () => {
  const { root, project, turn, started } = await workspace("team"),
    home = temp(),
    names = ["APETOWN_HOME", "APETOWN_PERSONAL_ROOT"] as const,
    before = names.map((name) => process.env[name]);
  try {
    writeFileSync(
      path.join(home, "settings.json"),
      JSON.stringify({ port: 59999, root }),
    );
    process.env.APETOWN_HOME = home;
    process.env.APETOWN_PERSONAL_ROOT = path.join(home, "personal");
    const site = await project("Site"),
      said = [
        "Paint the door green.",
        "Paint the door blue instead.",
        "Order new chairs.",
      ],
      busy = randomUUID(),
      card = randomUUID();
    addBoardTask(root, "team", site.id, {
      id: card,
      text: "Furnish the house",
    });
    const branch = await openCardTopic(root, "team", site, card);
    said.forEach((text) =>
      turn(site.chat.id, randomUUID(), {
        text,
        ownerAccess: true,
        answer: "ok",
      }),
    );
    const original = randomUUID();
    turn(site.chat.id, original, { text: "Earlier question", answer: "ok" });
    turn(branch.id, busy, { pid: process.pid });
    const checked = new Set<string>();
    const use = async (name: string, args: Record<string, unknown> = {}) =>
      (await personalTool("owner", { name, args }, checked)) as {
        content: string;
        isError?: boolean;
      };
    const model = "gpt-6.3-astra",
      thinking = "high";
    writeFileSync(
      path.join(root, "team", ".board", "harness.json"),
      JSON.stringify({ provider: "codex", auth: "chatgpt-plan", model }),
    );
    mkdirSync(path.join(home, "chatgpt-plan"), { recursive: true });
    writeFileSync(
      path.join(home, "chatgpt-plan", "profile.json"),
      JSON.stringify({
        scope: "chatgpt.tokens.use.direct",
        expiry: Date.now() + 3600000,
        access: "test-only",
      }),
    );
    const args = {
      workspace: "team",
      project: site.id,
      card,
      words: said[0],
      text: said[0],
      model,
      effort: thinking,
    };
    const listEntry = {
      at: Date.now(),
      models: [{ id: model, name: model, efforts: ["low", "high"] }],
    };
    writeFileSync(
      path.join(root, "team", ".board", "model-catalog.json"),
      JSON.stringify({ codex: listEntry, "chatgpt-plan": listEntry }),
    );
    expect((await use("workspace_message", args)).content).toContain(
      "NOT SENT",
    );
    const choices = await use("task_models", { workspace: "team" });
    expect(choices.content).toContain(model);
    for (const missing of [{ project: "" }, { project: site.id }]) {
      const rejected = await use("workspace_message", {
        ...args,
        ...missing,
        card: "  ",
      });
      expect(rejected.isError).toBe(true);
      expect(rejected.content).toContain("choose a branch");
    }
    // Trust the stored message, not a card ID supplied by an old tab.
    expect(() =>
      passFollowUp(
        "owner",
        { ray: "team", project: site.id, turn: original, card },
        { id: randomUUID(), text: "Try again" },
      ),
    ).toThrow("read-only");
    expect(
      (await projectChatView(root, "team", site.chat.id)).waiting,
    ).toHaveLength(0);
    for (const bad of [
      { model: "claude-none" },
      { effort: "nonsense" },
      { effort: "" },
      { model: "default" },
    ])
      expect(
        (await use("workspace_message", { ...args, ...bad })).isError,
      ).toBe(true);
    expect(
      (await projectChatView(root, "team", branch.id)).waiting,
    ).toHaveLength(0);
    const send = async (words: string) =>
      idOf(
        (
          await use("workspace_message", {
            workspace: "team",
            project: site.id,
            card,
            model,
            effort: thinking,
            words,
            text: words,
          })
        ).content,
      );
    const door = await send(said[0]!);
    await Bun.sleep(3);
    const chairs = await send(said[2]!);
    const waiting = async () =>
      (await projectChatView(root, "team", branch.id)).waiting;
    const old = await waiting();
    expect(old.map((m) => m.id)).toEqual([door, chairs]);
    const move = await use("order_move", { turn: door, project: site.id });
    expect(move.isError).toBe(true);
    expect(move.content).toContain("choose a branch");
    expect(await waiting()).toEqual(old);
    // Words the person never said change nothing.
    const invented = await use("order_edit", {
      turn: door,
      words: "Burn the door.",
      text: "Burn the door.",
    });
    expect(invented.isError).toBe(true);
    expect(await waiting()).toEqual(old);
    const edited = await use("order_edit", {
      turn: door,
      words: said[1],
      text: said[1],
    });
    expect(edited.content).toStartWith("Changed.");
    expect((await use("order_take_back", { turn: chairs })).content).toContain(
      "never runs there",
    );
    const [left, ...none] = await waiting();
    expect(none).toEqual([]);
    expect([left!.id, left!.sender]).toEqual([door, old[0]!.sender]);
    expect(left!.text).toContain("> " + said[1]);
    expect(left!.text).not.toContain("green");
    const list = (await use("orders_list")).content;
    expect(list).toContain("WAITING");
    expect(list).toContain(model + " high");
    expect(list).toContain("taken back");
    turn(branch.id, busy, { answer: "done" });
    const ran = started(branch.id);
    expect(ran.map((m) => m.id)).toEqual([door]);
    expect(ran[0]).toMatchObject({ model, effort: thinking, keepModel: true });
    turn(branch.id, door, { text: ran[0].text, pid: process.pid });
    const late = await use("order_take_back", { turn: door });
    expect(late.isError).toBe(true);
    expect(late.content).toContain("has already started");
    console.log(
      "personal orders: 1 edited, 1 taken back, 1 told it had started",
    );
  } finally {
    names.forEach((name, i) => {
      if (before[i] === undefined) delete process.env[name];
      else process.env[name] = before[i];
    });
    for (const dir of [root, home])
      rmSync(dir, { recursive: true, force: true });
  }
});
