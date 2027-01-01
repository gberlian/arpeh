import { test, expect } from "bun:test";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { profiles, turnProfiles } from "./chat-models";
import { useSubscription } from "./subscriptions";
import { askedSubscriptions, turnRouter } from "./turn-routing";

// Use the same saved workspace choice and sign-in discovery as a Linux worker,
// not a pool handed to the router by the test.
test("a Claude preference never widens a grant or adopts a foreign login, and an unselected URL is asked last", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "prefer-login-"));
  const prev = {
    HOME: process.env.HOME,
    APETOWN_HOME: process.env.APETOWN_HOME,
    PATH: process.env.PATH,
    CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR,
    CODEX_HOME: process.env.CODEX_HOME,
    APETOWN_QUOTA_FILE: process.env.APETOWN_QUOTA_FILE,
  };
  try {
    Object.assign(process.env, {
      HOME: dir,
      APETOWN_HOME: dir,
      PATH: "",
      CLAUDE_CONFIG_DIR: path.join(dir, ".claude"),
      CODEX_HOME: path.join(dir, ".codex"),
      APETOWN_QUOTA_FILE: path.join(dir, "quota.json"),
    });
    const save = (name: string, value: unknown) => {
      const f = path.join(dir, "subscriptions", name);
      mkdirSync(path.dirname(f), { recursive: true });
      writeFileSync(f, JSON.stringify(value));
    };
    const cfg = {
      provider: "claude",
      auth: "oauth",
      model: "claude-opus-5-6",
      effort: "high",
    } as const;
    const ids = async (ray = "team") =>
      (await profiles(ray, cfg, true)).map((p) => p.id);
    const relay = "url-1234abcd";
    save("custom-urls.json", [
      {
        id: relay,
        key: "fixture",
        url: "https://unused.invalid",
        models: [{ id: cfg.model, name: "Opus" }],
      },
    ]);
    save("state.json", {
      active: { claude: "spare" },
      accounts: [
        { provider: "claude", id: "spare" },
        { provider: "claude", id: "chosen" },
        { provider: "claude", id: "private", workspace: "other" },
        { provider: "claude", id: "offline" },
      ],
    });
    for (const id of ["spare", "chosen", "private"])
      save(`claude-${id}/.credentials.json`, {
        claudeAiOauth: { refreshToken: "fixture" },
      });
    useSubscription("claude", "chosen", "team");
    // Owner 1 Jan: every subscription with the model can answer, the remote one too.
    expect(await ids()).toEqual(["chosen", "spare", relay]);
    // Only the spare and the relay offer Opus. The preferred subscription is signed in but only offers Sonnet.
    const list = (id: string) => ({
      at: Date.now(),
      models: [{ id, name: id }],
    });
    const board = path.join(dir, "team", ".board");
    mkdirSync(board, { recursive: true });
    writeFileSync(
      path.join(board, "model-catalog.json"),
      JSON.stringify({
        "claude-code:chosen": list("claude-sonnet-5-6"),
        "claude-code:spare": list(cfg.model),
      }),
    );
    const eligible = () => turnProfiles("team", cfg, true, dir);
    expect((await eligible()).map((p) => p.id)).toEqual(["spare", relay]);
    const meter = await askedSubscriptions(dir, "team", cfg, true);
    expect(meter.map((a) => [a.id, a.state])).toEqual([
      ["spare", "answers"],
      [relay, "next"],
    ]);
    const reply = turnRouter("team", cfg, true, undefined, () => {}, {
      pool: eligible,
      usage: async (p) => (p.id === "spare" ? Date.now() + 3600000 : 0),
    });
    expect(
      await reply(async (p, want) => [p.id, want.model, want.effort]),
    ).toEqual([relay, cfg.model, cfg.effort]);
    expect(() => useSubscription("claude", "private", "team")).toThrow();
    save("routing.json", {
      team: { claude: ["chosen", "private", "offline", relay] },
    });
    expect(await ids()).toEqual(["chosen", relay]);
    expect(await ids("other")).toEqual(["private"]);
    const ask = turnRouter("team", cfg, true, undefined, () => {}, {
      usage: async () => Date.now() + 3600000,
      other: async () => [],
    });
    let calls = 0;
    await expect(ask(async () => ++calls)).rejects.toThrow(
      "No connected subscription",
    );
    expect(calls).toBe(0);
    useSubscription("claude", relay, "team");
    expect(await ids()).toEqual([relay, "chosen"]);
    // A choice the host does not grant is never asked; the granted ones still are.
    save("routing.json", { team: { claude: ["chosen", "spare"] } });
    expect((await ids()).sort()).toEqual(["chosen", "spare"]);
    useSubscription("claude", "chosen", "team");
    save("routing.json", { team: { claude: [] } });
    expect(await ids()).toEqual([]);
  } finally {
    for (const [k, v] of Object.entries(prev))
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    rmSync(dir, { recursive: true, force: true });
  }
});
