import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { jsx } from "jsx-ai/jsx-runtime";
import { chatConnection, turnProfiles } from "./chat-models";
import { turnRouter, type RouteUpdate } from "./turn-routing";
import { useSubscription, subscriptionInUse } from "./subscriptions";
import { createChatGPTPlanCall } from "./chatgpt-responses";
import { modelCall } from "./model-call";
import { callOptions } from "./provider";
import { handleChatGPTPlan } from "../chatgpt-plan-routes";

const model = "gpt-6.3-astra",
  saved = { provider: "codex", model, auth: "oauth", effort: "high" } as const;
test("a legacy GPT workspace uses direct Responses, respects a workspace pin and grants, and retries on the right account", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "direct-gpt-")),
    old = process.env.APETOWN_HOME,
    home = process.env.HOME,
    real = fetch;
  process.env.APETOWN_HOME = dir;
  process.env.HOME = dir;
  const write = (name: string, obj: unknown) => {
    const f = path.join(dir, name);
    mkdirSync(path.dirname(f), { recursive: true });
    writeFileSync(f, JSON.stringify(obj));
  };
  try {
    write("team/.board/harness.json", saved);
    write("chatgpt-plan/profile.json", {
      scope: "chatgpt.tokens.use.direct",
      expiry: Date.now() + 300000,
      access: "board",
      email: "same@test",
    });
    const accounts = ["extra", "private", "denied"].map((id) => ({
      id,
      provider: "codex",
      ...(id === "extra"
        ? {}
        : { workspace: id === "private" ? "team" : "other" }),
    }));
    for (const { id } of accounts)
      write("subscriptions/codex-" + id + "/auth.json", {
        tokens: {
          id_token:
            "x." +
            Buffer.from(JSON.stringify({ email: "same@test" })).toString(
              "base64url",
            ) +
            ".x",
          access_token: id,
          refresh_token: "r",
          account_id: id + "-id",
        },
      });
    write("subscriptions/state.json", { active: {}, accounts });
    const cfg = chatConnection(saved, model, "team"),
      pool = () => turnProfiles("team", cfg, true);
    const ids = async () => (await pool()).map((p) => p.id);
    expect(cfg.auth).toBe("chatgpt-plan");
    expect(callOptions(saved).runtime).toBe("api");
    expect(await ids()).toEqual(["plan", "extra", "private"]);
    const calls: string[] = [];
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      if (url.endsWith("/v1/models"))
        return Response.json({ models: [{ slug: model, visibility: "list" }] });
      const h = new Headers(init.headers),
        id = h.get("authorization")!.slice(7);
      expect(url).toBe(
        id === "board"
          ? "https://api.openai.com/v1/responses"
          : "https://chatgpt.com/backend-api/codex/responses",
      );
      expect(h.get("chatgpt-account-id")).toBe(
        id === "board" ? null : id + "-id",
      );
      expect(JSON.parse(String(init.body))).toMatchObject({
        model,
        reasoning: { effort: "high" },
      });
      calls.push(id);
      if (id === "board" && calls.length === 1)
        return Response.json(
          { error: { code: "usage_limit_reached" } },
          { status: 429 },
        );
      const event = {
        type: "response.completed",
        response: {
          status: "completed",
          output: [
            {
              type: "message",
              role: "assistant",
              content: [{ type: "output_text", text: "ok" }],
            },
          ],
        },
      };
      return new Response("data: " + JSON.stringify(event) + "\n\n");
    }) as unknown as typeof fetch;
    const prompt = jsx("message", { role: "user", children: "hello" }),
      opts = callOptions(cfg);
    const updates: RouteUpdate[] = [];
    const ask = turnRouter(
      "team",
      cfg,
      true,
      undefined,
      (s) => updates.push(s),
      { pool, usage: async () => 0 },
    );
    await ask((p) => createChatGPTPlanCall({ account: p.id })(prompt, opts));
    expect(calls).toEqual(["board", "extra"]);
    expect(updates.at(-1)).toMatchObject({
      auth: "chatgpt-plan",
      transport: "ChatGPT direct",
      switchReason: "Subscription changed · quota reached",
    });
    expect(
      await turnRouter("team", cfg, true, updates.at(-1), () => {}, {
        pool,
        usage: async () => 0,
      })(async (p) => p.id),
    ).toBe("plan");
    useSubscription("codex", "extra");
    expect((await ids())[0]).toBe("extra");
    useSubscription("codex", "private", "team");
    // Owner 1 Jan: the workspace's choice is asked first, not alone.
    expect((await ids())[0]).toBe("private");
    expect((await ids()).sort()).toEqual(["extra", "plan", "private"]);
    expect(() => useSubscription("codex", "private", "other")).toThrow();
    await modelCall(saved, "team")(prompt, opts);
    expect(calls.at(-1)).toBe("private");
    const select = () =>
      handleChatGPTPlan(
        new Request("http://127.0.0.1/api/rays/team/chatgpt-plan", {
          method: "POST",
          body: JSON.stringify({ action: "direct" }),
        }),
        dir,
        ["team"],
        5197,
        true,
      );
    expect((await select()).status).toBe(200);
    expect((await ids())[0]).toBe("plan");
    expect((await ids()).sort()).toEqual(["extra", "plan", "private"]);
    expect(subscriptionInUse("codex")).toBe("extra");
    await modelCall(saved, "team")(prompt, opts);
    expect(calls.at(-1)).toBe("board");
    // A grant limits the board's subscriptions; the one added for this workspace still answers.
    write("subscriptions/routing.json", { team: { codex: [] } });
    expect(await ids()).toEqual(["private"]);
    expect((await select()).status).toBe(409);
    await modelCall(saved, "team")(prompt, opts);
    expect(calls.at(-1)).toBe("private");
    useSubscription("codex", "", "team");
    expect(await ids()).toEqual(["private"]);
  } finally {
    globalThis.fetch = real;
    if (old) process.env.APETOWN_HOME = old;
    else delete process.env.APETOWN_HOME;
    if (home) process.env.HOME = home;
    else delete process.env.HOME;
    rmSync(dir, { recursive: true, force: true });
  }
});
