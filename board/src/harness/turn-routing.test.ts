import { Interrupted } from "./chatgpt-responses.ts";
import { test, expect } from "bun:test";
import { runAgent } from "jsx-ai";
import { jsx } from "jsx-ai/jsx-runtime";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import {
  QuotaOut,
  turnRouter,
  exhaustedUntil,
  type Reading,
  type RouteState,
} from "./turn-routing.ts";
import {
  comparableModels,
  chatConnection,
  profiles,
  type Profile,
} from "./chat-models.ts";
import { parseQuota } from "./subscription-usage.ts";
import { createChatGPTPlanCall } from "./chatgpt-responses.ts";
import { ModelCallError, RefusedRequest } from "./model-fetch.ts";
const cfg = {
  provider: "claude",
  auth: "oauth",
  model: "claude-opus-5-6",
} as const;
const pool = async () => ["one", "two"].map((id) => ({ ...cfg, id }));
async function sandbox(check: (dir: string) => Promise<void>) {
  const old = process.env.APETOWN_HOME,
    dir = mkdtempSync(path.join(tmpdir(), "route-test-"));
  process.env.APETOWN_HOME = dir;
  try {
    await check(dir);
  } finally {
    if (old) process.env.APETOWN_HOME = old;
    else delete process.env.APETOWN_HOME;
    rmSync(dir, { recursive: true, force: true });
  }
}
test("quota exhaustion after a tool retries only the unanswered step, then sticks to the working profile", () =>
  sandbox(async () => {
    const state: RouteState = {},
      used: string[] = [],
      prompts: number[] = [];
    const route = turnRouter(
      "team",
      cfg,
      true,
      undefined,
      (s) => Object.assign(state, s),
      { pool, usage: async () => 0 },
    );
    let writes = 0;
    const result = await runAgent({
      history: [{ role: "user", content: "Save once" }],
      buildPrompt: (messages) => {
        prompts.push(messages.length);
        return jsx("message", { role: "user", children: "Save once" });
      },
      call: () =>
        route(async (p) => {
          used.push(p.id);
          if (!writes)
            return {
              raw: {},
              text: "",
              toolCalls: [{ id: "once", name: "save", args: {} }],
            };
          if (p.id === "one")
            throw Error("The Claude subscription reached its usage limit.");
          return { raw: {}, text: "saved", toolCalls: [] };
        }),
      executeTool: async () => {
        writes++;
        return "written";
      },
      maxSteps: 3,
      maxDurationMs: 3000,
    });
    expect(result.steps.at(-1)?.response.text).toBe("saved");
    expect(writes).toBe(1);
    expect(prompts).toEqual([1, 3]);
    expect(used).toEqual(["one", "one", "two"]);
    expect(state.switchReason).toContain("quota");
    const next = turnRouter("team", cfg, true, state, () => {}, {
      pool,
      usage: async () => 0,
    });
    rmSync(path.join(process.env.APETOWN_HOME!, "subscriptions", "limits"), {
      recursive: true,
      force: true,
    });
    expect(await next(async (p) => p.id)).toBe("two");
  }));
test("quota known before starting, visible wait and real ChatGPT HTTP 429 reset resume without changing model", () =>
  sandbox(async () => {
    const states: RouteState[] = [];
    const route = turnRouter(
      "team",
      cfg,
      true,
      undefined,
      (s) => states.push(s),
      { pool, usage: async (p) => (p.id === "one" ? Date.now() + 60000 : 0) },
    );
    expect(await route(async (p) => p.id)).toBe("two");
    const gpt = {
      provider: "codex",
      auth: "chatgpt-plan",
      model: "gpt-6.3-astra",
    } as const;
    const response = createChatGPTPlanCall({
      credential: async () => "",
      fetcher: (async () =>
        new Response("{}", {
          status: 429,
          headers: { "retry-after": "0.08" },
        })) as unknown as typeof fetch,
    });
    const ask = turnRouter(
      "team",
      gpt,
      true,
      undefined,
      (s) => states.push(s),
      { pool: async () => [{ ...gpt, id: "plan" }], usage: async () => 0 },
    );
    let attempts = 0;
    await ask(async (p) => {
      expect(p.id).toBe("plan");
      if (++attempts === 1)
        await response(jsx("message", { role: "user", children: "test" }), {
          model: gpt.model,
        });
    });
    expect(attempts).toBe(2);
    expect(states.some((s) => !!s.waitUntil)).toBe(true);
    expect(states.at(-1)?.waitUntil).toBeUndefined();
    const until = Math.round(Date.now() / 1000) + 30;
    const q = parseQuota(
      JSON.stringify({
        type: "rate_limit_event",
        rate_limit_info: {
          unifiedWindows: {
            seven_day_opus: { utilization: 1, resetsAt: until },
          },
        },
      }),
    );
    expect(exhaustedUntil(q, cfg.model)).toBe(until * 1000);
    expect(exhaustedUntil(q, "claude-sonnet-5-6")).toBe(0);
  }));
test("quota never escapes a workspace grant or pin and a provider change keeps the exact model", () =>
  sandbox(async (dir) => {
    const sub = path.join(dir, "subscriptions");
    mkdirSync(sub);
    writeFileSync(
      path.join(sub, "routing.json"),
      JSON.stringify({ team: { claude: [] } }),
    );
    expect(await profiles("team", cfg, true)).toEqual([]);
    const other = chatConnection(cfg, "gpt-6.3-astra");
    expect(other.provider).toBe("codex");
    expect(other.model).toBe("gpt-6.3-astra");
    expect(chatConnection(other, cfg.model)).toMatchObject(cfg);
    const pinned: Profile = { id: "pinned", provider: "claude", auth: "oauth" };
    let calls = 0;
    const route = turnRouter("team", cfg, true, undefined, () => {}, {
      pool: async () => [pinned],
      usage: async () => Date.now() + 10000,
    });
    await expect(
      route(async () => ++calls, AbortSignal.timeout(25)),
    ).rejects.toThrow();
    expect(calls).toBe(0);
  }));

test("quota queue preserves two authors, one-shot model, saved choice and subsequent IDs in order", () =>
  sandbox(async (root) => {
    const { createNewProject } = await import("../new-project.ts");
    const { createDeliveryProject } = await import("../delivery-projects.ts");
    const {
      enableDeliveryAgent,
      startQueuedTurn,
      queueProjectChat,
      updateProjectChatModel,
      projectChatView,
    } = await import("./project-chats.ts");
    await createNewProject(
      root,
      { name: "team", mission: "Test", provider: "codex" },
      { testConnection: async () => ({ ok: true, model: "test", detail: "" }) },
    );
    const project = createDeliveryProject(root, "team", {
      id: crypto.randomUUID(),
      title: "Shared",
    });
    const chat = await enableDeliveryAgent(root, "team", project);
    const running = crypto.randomUUID(),
      first = crypto.randomUUID(),
      second = crypto.randomUUID(),
      saved = "gpt-6.3-astra";
    const file = path.join(
      root,
      "team",
      ".board",
      "harness",
      "chats",
      chat.id,
      "turns",
      running + ".json",
    );
    const busy = {
      id: running,
      text: "first",
      at: new Date().toISOString(),
      pid: process.pid,
      waitUntil: Date.now() + 10000,
    };
    writeFileSync(file, JSON.stringify(busy));
    updateProjectChatModel(root, "team", chat.id, saved, "high");
    queueProjectChat(root, "team", chat.id, {
      id: first,
      queue: true,
      text: "override",
      author: "A",
      by: "Ann",
      model: cfg.model,
      effort: "low",
    });
    await Bun.sleep(5);
    queueProjectChat(root, "team", chat.id, {
      id: second,
      queue: true,
      text: "normal",
      author: "B",
      by: "Bob",
    });
    updateProjectChatModel(root, "team", chat.id, "gpt-6.2-sol", "medium");
    const view = await projectChatView(root, "team", chat.id);
    expect(view.turns.at(-1)?.waitUntil).toBe(busy.waitUntil);
    expect(view.waiting.map((t) => t.id)).toEqual([first, second]);
    writeFileSync(file, JSON.stringify({ ...busy, answer: "done" }));
    const seen: unknown[] = [];
    for (const i of [1, 2])
      expect(
        startQueuedTurn(root, "team", chat.id, ((
          _r: string,
          _w: string,
          _id: string,
          t: unknown,
        ) => {
          seen.push(t);
          return { id: String(i) };
        }) as any),
      ).toBe(true);
    expect(seen[0]).toMatchObject({
      id: first,
      author: "A",
      model: cfg.model,
      effort: "low",
    });
    expect(seen[1]).toMatchObject({
      id: second,
      author: "B",
      model: saved,
      effort: "high",
    });
  }));

// Owner 24 Dec: a turn out of quota never holds its chat for hours.
test("a model out of quota goes on with the next model that has some, returns to its own, and leaves the chat when none has any", () =>
  sandbox(async (dir) => {
    const far = Date.now() + 3 * 86_400_000,
      out = new Set<string>([cfg.model]),
      states: any[] = [],
      asked: string[] = [];
    const gpt = {
        provider: "codex",
        auth: "chatgpt-plan",
        model: "gpt-6.3-astra",
      } as const,
      sonnet = { ...cfg, model: "claude-sonnet-5-6" };
    const poolOf =
      (want: { provider: string; auth: string }) =>
      async (): Promise<Profile[]> => [
        {
          id: want.provider === "codex" ? "plan" : "own",
          provider: want.provider,
          auth: want.auth,
        } as Profile,
      ];
    const route = turnRouter(
      "team",
      cfg,
      true,
      undefined,
      (s) => states.push(s),
      {
        pool: poolOf(cfg),
        usage: async (_p, model) => (out.has(model) ? far : 0),
        other: async () => [
          { cfg: gpt, fromName: "Opus", toName: "Astra", pool: poolOf(gpt) },
          {
            cfg: sonnet,
            fromName: "Opus",
            toName: "Sonnet",
            pool: poolOf(sonnet),
          },
        ],
      },
    );
    const ask = () =>
      route(async (_p, want) => {
        asked.push(want.model);
        return want.model;
      });
    // A mixed list even puts GPT first. The turn must ignore it, also when both Claude models run out.
    expect(await ask()).toBe(sonnet.model);
    expect(states.at(-1)).toMatchObject({
      model: sonnet.model,
      switched: {
        from: { model: cfg.model },
        fromName: "Opus",
        toName: "Sonnet",
        until: far,
      },
    });
    out.add(sonnet.model);
    const error = await ask().catch((e) => e);
    expect(error).toBeInstanceOf(QuotaOut);
    expect(error.until).toBe(far);
    expect(states.some((s) => s.waitUntil)).toBe(false);
    out.delete(cfg.model);
    expect(await ask()).toBe(cfg.model);
    expect(states.at(-1).switched).toBeUndefined();
    expect(asked).toEqual([sonnet.model, cfg.model]);
    // A workspace without a grant for the other provider is never moved onto it.
    const sub = path.join(dir, "subscriptions");
    mkdirSync(sub, { recursive: true });
    writeFileSync(
      path.join(sub, "routing.json"),
      JSON.stringify({ team: { claude: [], codex: [] } }),
    );
    expect(await comparableModels(dir, "team", cfg, cfg)).toEqual([]);
  }));

const astra = {
  provider: "codex",
  auth: "chatgpt-plan",
  model: "gpt-6.3-astra",
} as const;
const sol = { ...astra, model: "gpt-6.3-sol" };
const toSol = async () => [
  {
    cfg: sol,
    fromName: "Astra",
    toName: "Sol",
    pool: async () => [{ ...sol, id: "plan" }],
  },
];
const plan = async () => [{ ...astra, id: "plan" }];
// Owner 25 Dec: a chat was moved to another model on a saved guess.
test("a turn changes model only when the provider reported the quota used up, and the next message asks the chosen model again", () =>
  sandbox(async () => {
    const sse = (code: string) =>
      "data: " + JSON.stringify({ type: "error", error: { code } }) + "\n\n";
    // ChatGPT's own refusals, as it sends them.
    const refuse = (code: string) =>
      createChatGPTPlanCall({
        credential: async () => "",
        waits: [],
        fetcher: (async () =>
          new Response(sse(code))) as unknown as typeof fetch,
      })(jsx("message", { role: "user", children: "test" }), {
        model: astra.model,
      });
    const run = async (
      code: string,
      usage: (since?: number) => Reading,
      times = Infinity,
    ) => {
      const states: any[] = [],
        asked: string[] = [];
      let n = 0;
      const route = turnRouter(
        "team",
        astra,
        true,
        undefined,
        (s) => states.push(s),
        {
          pool: plan,
          usage: async (_p, _m, since) => usage(since),
          slowdown: [1, 1, 1],
          other: toSol,
        },
      );
      const answer = await route(async (_p, want) => {
        asked.push(want.model);
        if (want.model === astra.model && n++ < times) await refuse(code);
        return want.model;
      }).catch((e) => e);
      return { answer, asked, switched: states.at(-1)?.switched };
    };
    const A = astra.model,
      O = sol.model,
      used = "subscription_sharing_usage_limit_exceeded",
      none = () => ({ until: 0 }),
      left = () => ({ until: 0, leftAt: Date.now() });
    // Reported: it moves, and nothing is saved from a refusal without a reset time, so the next message asks again.
    for (let i = 0; i < 2; i++)
      expect(await run(used, none)).toMatchObject({
        answer: O,
        asked: [A, O],
        switched: { toName: "Sol", guessed: true },
      });
    expect((await run(used, none, 0)).asked).toEqual([A]);
    // Reported, and the reading names the reset time.
    const reset = Date.now() + 86_400_000;
    expect(
      await run(used, (since) => ({ until: since ? reset : 0 })),
    ).toMatchObject({ answer: O, switched: { until: reset } });
    // Quota left, or only asked to slow down: the same model is asked again, then the message waits. The model never changes.
    for (const [code, usage] of [
      [used, left],
      ["rate_limit_exceeded", none],
      ["rate_limit_exceeded", left],
    ] as const) {
      expect(await run(code, usage, 2)).toMatchObject({
        answer: A,
        asked: [A, A, A],
        switched: undefined,
      });
      const { answer, asked } = await run(code, usage);
      expect(asked).toEqual([A, A, A, A]);
      expect(answer).toBeInstanceOf(QuotaOut);
      expect(answer.slow).toBe(true);
    }
    // A guess an earlier version saved does not count.
    const limits = path.join(
      process.env.APETOWN_HOME!,
      "subscriptions",
      "limits",
    );
    mkdirSync(limits, { recursive: true });
    writeFileSync(
      path.join(
        limits,
        "codex-" +
          createHash("sha256").update("plan").digest("hex").slice(0, 24) +
          ".json",
      ),
      JSON.stringify({ until: reset, guessed: true }),
    );
    expect((await run(used, none, 0)).asked).toEqual([A]);
  }));
test("a turn out of quota goes on with the newest model of the nearest size, not the older one the workspace saved", () =>
  sandbox(async (dir) => {
    const at = Date.now(),
      saved = {
        provider: "claude",
        auth: "oauth",
        model: "claude-sonnet-5-5",
      } as const;
    const list = (...ids: string[]) => ({
      at,
      models: ids.map((id) => ({ id, name: id, efforts: ["low", "high"] })),
    });
    const names = async (ray: string, model: string, ...claude: string[]) => {
      const board = path.join(dir, ray, ".board");
      mkdirSync(board, { recursive: true });
      writeFileSync(
        path.join(board, "model-catalog.json"),
        JSON.stringify({
          "claude-code": list(...claude),
          codex: list(astra.model, "gpt-6.2-sol"),
          "chatgpt-plan": list(astra.model, "gpt-6.2-sol"),
        }),
      );
      const want = model === astra.model ? astra : { ...saved, model };
      return (await comparableModels(dir, ray, saved, want)).map(
        (next) => next.cfg.model,
      );
    };
    expect(
      await names(
        "plain",
        "claude-opus-5-6",
        "claude-sonnet-5-5",
        "claude-sonnet-5-6",
        "claude-haiku-5-5",
      ),
    ).toEqual(["claude-sonnet-5-6", "claude-haiku-5-5"]);
    expect(
      await names(
        "full",
        "claude-haiku-5-5",
        "claude-opus-5-5",
        "claude-sonnet-5-5",
        "claude-opus-5-6",
        "claude-sonnet-5-6",
      ),
    ).toEqual(["claude-sonnet-5-6", "claude-opus-5-6"]);
    // Owner 1 Jan: Claude or GPT is chosen per task, so a GPT turn is never offered a Claude model.
    const forGPT = await names("gpt", astra.model, "claude-opus-5-6");
    expect(forGPT.filter((id) => id.startsWith("claude"))).toEqual([]);
  }));

test("a request refused before any work is asked once on another model and never on a third", () =>
  sandbox(async () => {
    const gpt = {
      provider: "codex",
      auth: "chatgpt-plan",
      model: "gpt-6.3-astra",
    } as const;
    const other = (model: string) => ({
      cfg: { ...gpt, model },
      fromName: "GPT",
      toName: model,
      pool: async () => [{ ...gpt, id: "one" }],
    });
    const asked: string[] = [],
      state: RouteState = {};
    const route = turnRouter(
      "team",
      gpt,
      true,
      undefined,
      (s) => Object.assign(state, s),
      {
        pool: async () => [{ ...gpt, id: "plan" }],
        usage: async () => 0,
        other: async () => [other("gpt-6.3-sol"), other("gpt-6.3-luna")],
      },
    );
    await expect(
      route(async (_, want) => {
        asked.push(want.model!);
        throw new RefusedRequest("Refused by " + want.model, "bad level");
      }),
    ).rejects.toThrow("Refused by gpt-6.3-sol");
    expect(asked).toEqual([gpt.model, "gpt-6.3-sol"]);
    expect(state.switched?.refused).toEqual({ by: "GPT", why: "bad level" });
  }));

test("a model that does not work is replaced by the next one that does, and the chosen model's own failure is told when none does", () =>
  sandbox(async () => {
    const gpt = {
      provider: "codex",
      auth: "chatgpt-plan",
      model: "gpt-6.3-astra",
    } as const;
    const other = (model: string) => ({
      cfg: { ...gpt, model },
      fromName: "GPT",
      toName: model,
      pool: async () => [{ ...gpt, id: "one" }],
    });
    const begin = (state: RouteState) =>
      turnRouter("team", gpt, true, undefined, (s) => Object.assign(state, s), {
        pool: async () => [{ ...gpt, id: "plan" }],
        usage: async () => 0,
        other: async () => [other("gpt-6.3-sol"), other("gpt-6.3-luna")],
      });
    const down = (model: string) =>
      Object.assign(new ModelCallError("Overloaded: " + model), {
        status: 529,
      });
    const asked: string[] = [],
      state: RouteState = {},
      route = begin(state),
      step = () =>
        route(async (_, want) => {
          asked.push(want.model!);
          if (want.model !== "gpt-6.3-luna") throw down(want.model!);
          return "done";
        });
    expect(await step()).toBe("done");
    expect(asked).toEqual([gpt.model, "gpt-6.3-sol", "gpt-6.3-luna"]);
    expect(state.switched?.down).toEqual({
      by: "GPT",
      why: "Overloaded: " + gpt.model,
    });
    // The next step stays on the one that works.
    expect(await step()).toBe("done");
    expect(asked.slice(3)).toEqual(["gpt-6.3-luna"]);
    await expect(
      begin({})(async (_, want) => {
        throw down(want.model!);
      }),
    ).rejects.toThrow("Overloaded: " + gpt.model);
    // A program that broke off once is asked again on the same model.
    const again: string[] = [];
    expect(
      await begin({})(async (_, want) => {
        again.push(want.model!);
        if (again.length === 1)
          throw Error("The ChatGPT response ended before completion.");
        return "done";
      }),
    ).toBe("done");
    expect(again).toEqual([gpt.model, gpt.model]);
    // A mistake in the request itself is not taken to another model.
    const wrong: string[] = [];
    await expect(
      begin({})(async (_, want) => {
        wrong.push(want.model!);
        throw Object.assign(new ModelCallError("Bad request"), { status: 400 });
      }),
    ).rejects.toThrow("Bad request");
    expect(wrong).toEqual([gpt.model]);
  }));

test("a ChatGPT server error goes to a backup at once, and is waited out only when nothing else works", () =>
  sandbox(async () => {
    const gpt = {
      provider: "codex",
      auth: "chatgpt-plan",
      model: "gpt-6.3-astra",
    } as const;
    const run = async (backups: number, works: (model: string) => boolean) => {
      const tries: string[] = [],
        route = turnRouter("team", gpt, true, undefined, () => {}, {
          pool: async () => [{ ...gpt, id: "plan" }],
          usage: async () => 0,
          other: async () =>
            backups
              ? [
                  {
                    cfg: { ...gpt, model: "gpt-6.3-sol" },
                    fromName: "GPT",
                    toName: "Sol",
                    pool: async () => [{ ...gpt, id: "one" }],
                  },
                ]
              : [],
        });
      const said = await route(async (_, want, patient) => {
        tries.push(want.model + (patient ? " patient" : ""));
        if (works(want.model!)) return "done";
        throw new Interrupted("ChatGPT Responses returned HTTP 503.");
      }).catch((error) => (error as Error).message);
      return { said, tries };
    };
    expect(await run(1, (model) => model !== gpt.model)).toEqual({
      said: "done",
      tries: [gpt.model, "gpt-6.3-sol"],
    });
    expect(await run(0, () => false)).toEqual({
      said: "ChatGPT Responses returned HTTP 503.",
      tries: [gpt.model, gpt.model + " patient"],
    });
  }));

test("a sign-in that declines the main model still runs the backup, and one that must be renewed runs nothing", () =>
  sandbox(async () => {
    const run = async (refusal: () => Error) => {
      const asked: string[] = [];
      const said = await turnRouter("team", astra, true, undefined, () => {}, {
        pool: plan,
        usage: async () => 0,
        other: toSol,
      })(async (_, want) => {
        asked.push(want.model!);
        if (want.model === astra.model) throw refusal();
        return "done";
      }).catch((error) => (error as Error).message);
      return { said, asked };
    };
    expect(
      await run(() => Error("ChatGPT declined this model or authorization.")),
    ).toEqual({ said: "done", asked: [astra.model, sol.model] });
    expect(
      await run(() =>
        Object.assign(new ModelCallError("Reconnect this subscription."), {
          unavailable: true,
        }),
      ),
    ).toEqual({ said: "Reconnect this subscription.", asked: [astra.model] });
  }));

test("a chat that already answered moves to the newly chosen board default at its next turn", () =>
  sandbox(async () => {
    const state: RouteState = {},
      used: string[] = [];
    let chosen = "one";
    const turn = () =>
      turnRouter(
        "team",
        cfg,
        true,
        { ...state },
        (s) => Object.assign(state, s),
        {
          pool: async () =>
            ["one", "two"]
              .sort((a) => (a === chosen ? -1 : 1))
              .map((id) => ({
                ...cfg,
                id,
                ...(id === chosen ? { preferred: "default" as const } : {}),
              })),
          usage: async () => 0,
        },
      )(async (p) => {
        used.push(p.id);
        return "ok";
      });
    await turn();
    chosen = "two";
    await turn();
    expect(used).toEqual(["one", "two"]);
    expect(state.switchReason).toBe("Subscription changed · selected default");
  }));
