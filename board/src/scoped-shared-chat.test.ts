import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createDeliveryProject } from "./delivery-projects.ts";
import { SCOPED_API, ScopedProject } from "./scoped-project.tsx";
import { extract } from "jsx-ai";

test("teammates of one project share one conversation", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "shared-chat-")),
    state = path.join(root, "state"),
    ray = "team";
  try {
    mkdirSync(path.join(root, ray, ".board"), { recursive: true });
    writeFileSync(
      path.join(root, ray, ".board", "harness.json"),
      JSON.stringify({
        provider: "codex",
        auth: "chatgpt-plan",
        model: "gpt-6.2-sol",
        workflow: "delivery",
      }),
    );
    const project = createDeliveryProject(root, ray, {
      id: randomUUID(),
      title: "Staging",
    });
    // The reply stays in progress until the test lets it end; no provider is contacted.
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chat = new ScopedProject(root, state, undefined, (() => async () => {
      await gate;
      throw Error("no provider in this test");
    }) as never);
    const person = (name: string) => ({
      id: randomUUID().replaceAll("-", ""),
      name,
      username: name.toLowerCase(),
      workspace: ray,
      projectId: project.id,
      mustChange: false,
    });
    const ann = person("Ann"),
      bob = person("Bob"),
      url = "https://team.test" + SCOPED_API;
    mkdirSync(path.join(state, "scoped-project-chat"), { recursive: true });
    writeFileSync(
      path.join(state, "scoped-project-chat", `${project.id}-${ann.id}.json`),
      JSON.stringify([
        {
          id: "old",
          at: "2026-12-01T00:00:00.000Z",
          text: "Earlier question",
          reply: "Earlier answer",
        },
      ]),
    );
    const call = (member: ReturnType<typeof person>, text?: string) =>
      chat.handle({
        member,
        url: new URL(url),
        method: text === undefined ? "GET" : "POST",
        sameOrigin: true,
        active: () => true,
        request: async () =>
          new Request(url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ text }),
          }),
      });
    const read = async (member: ReturnType<typeof person>) =>
      (await (await call(member)).json()) as {
        busy: boolean;
        turns: { text: string; by?: string }[];
      };
    const idle = async () => {
      for (let i = 0; i < 2000 && (await read(ann)).busy; i++)
        await Bun.sleep(10);
    };
    expect((await read(bob)).turns.map((turn) => turn.text)).toEqual([
      "Earlier question",
    ]);
    expect((await call(ann, "Is staging up?")).status).toBe(202);
    for (const member of [ann, bob]) {
      const seen = await read(member);
      expect(seen.busy).toBe(true);
      expect(seen.turns.at(-1)).toMatchObject({
        text: "Is staging up?",
        by: "Ann",
      });
    }
    expect((await call(bob, "Me too")).status).toBe(409);
    release();
    await idle();
    expect((await read(bob)).busy).toBe(false);
    expect((await call(bob, "Which release is live?")).status).toBe(202);
    await idle();
    expect(
      (await read(ann)).turns.map((turn) => (turn.by ?? "") + "|" + turn.text),
    ).toEqual([
      "|Earlier question",
      "Ann|Is staging up?",
      "Bob|Which release is live?",
    ]);
    console.log(
      "shared conversation: both teammates see every message with its sender, a second message waits for the reply in progress",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 35000);

test("a project-only teammate attaches a Markdown file: the agent reads its contents and the chat lists it with a download", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "scoped-file-")),
    state = path.join(root, "state"),
    ray = "team";
  try {
    mkdirSync(path.join(root, ray, ".board"), { recursive: true });
    writeFileSync(
      path.join(root, ray, ".board", "harness.json"),
      JSON.stringify({
        provider: "codex",
        auth: "chatgpt-plan",
        model: "gpt-6.2-sol",
        workflow: "delivery",
      }),
    );
    const project = createDeliveryProject(root, ray, {
      id: randomUUID(),
      title: "Staging",
    });
    let seen = "";
    const chat = new ScopedProject(root, state, undefined, (() =>
      async (prompt: never) => {
        seen = extract(prompt)
          .messages.map((m) => m.content)
          .join("\n");
        throw Error("no provider in this test");
      }) as never);
    const ann = {
      id: randomUUID().replaceAll("-", ""),
      name: "Ann",
      username: "ann",
      workspace: ray,
      projectId: project.id,
      mustChange: false,
    };
    const url = "https://team.test" + SCOPED_API,
      text = "# Plan — ü ✓\n\n- one\n";
    const call = (body?: object, at = url) =>
      chat.handle({
        member: ann,
        url: new URL(at),
        method: body ? "POST" : "GET",
        sameOrigin: true,
        active: () => true,
        request: async () =>
          new Request(url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          }),
      });
    const sent = await call({
      text: "",
      images: [
        {
          name: "plan.md",
          mimeType: "text/markdown",
          data: Buffer.from(text).toString("base64"),
        },
      ],
    });
    expect(sent.status).toBe(202);
    let view: {
      busy: boolean;
      turns: { images?: { file: string; name: string }[] }[];
    };
    for (let i = 0; ; i++) {
      view = await (await call()).json();
      if (!view.busy || i > 500) break;
      await Bun.sleep(10);
    }
    expect(seen).toContain("Attached file plan.md:\n~~~~\n" + text);
    const file = view.turns.at(-1)!.images![0]!;
    expect(file.name).toBe("plan.md");
    expect(
      await (await call(undefined, url + "/files/" + file.file)).text(),
    ).toBe(text);
    expect(
      (await call(undefined, url + "/files/" + randomUUID() + ".md")).status,
    ).toBe(404);
    const refused = await call({
      text: "x",
      images: [
        {
          name: "fake.png",
          mimeType: "image/png",
          data: Buffer.from("not a picture").toString("base64"),
        },
      ],
    });
    expect(refused.status).toBe(400);
    expect((await refused.json()).error).toBe(
      "Attach a valid PNG, JPEG, GIF or WebP image.",
    );
    console.log(
      "project-only teammate: plan.md reached the agent with its contents and downloads from the chat; a refused file says why",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 35000);

// Owner 24 Dec: a turn out of quota never holds a chat for hours, in a one-project teammate's chat too.
test("a project-only teammate's turn without any quota ends at once with the time to try again, and the chat is free", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "scoped-quota-")),
    state = path.join(root, "state"),
    ray = "team",
    home = process.env.APETOWN_HOME;
  process.env.APETOWN_HOME = path.join(root, "install");
  const device = process.env.CODEX_HOME;
  process.env.CODEX_HOME = path.join(root, "device");
  try {
    // A grant permits an account, it does not create it. Supply a direct sign-in
    // even on a clean runner, without borrowing a developer's device login.
    const plan = path.join(root, "install", "chatgpt-plan");
    mkdirSync(plan, { recursive: true });
    writeFileSync(
      path.join(plan, "profile.json"),
      JSON.stringify({
        scope: "chatgpt.tokens.use.direct",
        expiry: Date.now() + 3600000,
        access: "fixture",
      }),
    );
    // This workspace may use ChatGPT only, so the test never reaches the computer's own Claude sign-in.
    mkdirSync(path.join(root, "install", "subscriptions"), { recursive: true });
    writeFileSync(
      path.join(root, "install", "subscriptions", "routing.json"),
      JSON.stringify({ team: { codex: ["own"], claude: [] } }),
    );
    mkdirSync(path.join(root, ray, ".board"), { recursive: true });
    writeFileSync(
      path.join(root, ray, ".board", "harness.json"),
      JSON.stringify({
        provider: "codex",
        auth: "chatgpt-plan",
        model: "gpt-6.2-sol",
        workflow: "delivery",
      }),
    );
    writeFileSync(
      path.join(root, ray, ".board", "model-catalog.json"),
      JSON.stringify({
        "chatgpt-plan": {
          at: Date.now(),
          models: [{ id: "gpt-6.2-sol", name: "Sol" }],
        },
      }),
    );
    const project = createDeliveryProject(root, ray, {
        id: randomUUID(),
        title: "Staging",
      }),
      resetAt = Date.now() + 3 * 86_400_000;
    const chat = new ScopedProject(root, state, undefined, (() => async () => {
      throw Object.assign(Error("usage limit reached"), {
        status: 429,
        resetAt,
      });
    }) as never);
    const ann = {
        id: randomUUID().replaceAll("-", ""),
        name: "Ann",
        username: "ann",
        workspace: ray,
        projectId: project.id,
        mustChange: false,
      },
      url = "https://team.test" + SCOPED_API;
    const call = (body?: object) =>
      chat.handle({
        member: ann,
        url: new URL(url),
        method: body ? "POST" : "GET",
        sameOrigin: true,
        active: () => true,
        request: async () =>
          new Request(url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          }),
      });
    expect((await call({ text: "Is staging up?" })).status).toBe(202);
    let view: any;
    for (let i = 0; ; i++) {
      view = await (await call()).json();
      if (!view.busy || i > 1500) break;
      await Bun.sleep(10);
    }
    expect(view.busy).toBe(false);
    expect(view.turns.at(-1).error).toBe(
      "This request reached a ChatGPT quota limit. Try again after " +
        new Date(resetAt).toISOString().slice(0, 16).replace("T", " ") +
        " UTC.",
    );
  } finally {
    if (device === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = device;
    if (home) process.env.APETOWN_HOME = home;
    else delete process.env.APETOWN_HOME;
    rmSync(root, { recursive: true, force: true });
  }
}, 35000);
