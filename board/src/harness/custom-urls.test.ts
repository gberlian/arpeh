import { afterAll, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fakeRelay } from "../custom-url-fixture.ts";
import { connectCustomUrl, saveCustomUrl } from "../custom-url-routes.ts";
import { modelRoute } from "../workspace-chat.ts";
import {
  chatConnection,
  chatModels,
  profiles,
  turnProfiles,
} from "./chat-models.ts";
import { callClaudeCode } from "./claude-code.ts";
import { callCustomUrl, testCustomUrl } from "./custom-url-call.ts";
import { customAddress, readCustomUrls } from "./custom-urls.ts";
import { readConfig, testConnection } from "./provider.ts";
import {
  listSubscriptions,
  moveWorkspaceSubscriptions,
  removeSubscription,
  subscriptionInUse,
  useSubscription,
} from "./subscriptions.ts";
import { turnRouter, type RouteState } from "./turn-routing.ts";
const { jsx } = (await import("jsx-ai/jsx-runtime")) as any;

const dir = mkdtempSync(path.join(tmpdir(), "custom-urls-")),
  root = path.join(dir, "workspaces"),
  bin = path.join(dir, "bin");
const before = {
  APETOWN_HOME: process.env.APETOWN_HOME,
  HOME: process.env.HOME,
  PATH: process.env.PATH,
  // A connection test sets these for its whole process; the next test file must not inherit them.
  JSX_AI_ANTHROPIC_AUTH: process.env.JSX_AI_ANTHROPIC_AUTH,
  JSX_AI_ANTHROPIC_BASE_URL: process.env.JSX_AI_ANTHROPIC_BASE_URL,
  JSX_AI_PROMPT_CACHE: process.env.JSX_AI_PROMPT_CACHE,
};
mkdirSync(bin);
writeFileSync(
  path.join(bin, "claude"),
  '#!/bin/sh\n[ "$1" = auth ] && echo \'{"loggedIn":false}\' && exit 0\ntouch "' +
    dir +
    '/cli-used"\nexit 97\n',
  { mode: 0o755 },
);
process.env.HOME = dir;
process.env.PATH = bin + ":/usr/bin:/bin";
let home = 0;
beforeEach(() => {
  process.env.APETOWN_HOME = path.join(dir, "home-" + ++home);
  rmSync(root, { recursive: true, force: true });
  mkdirSync(path.join(root, "team", ".board"), { recursive: true });
  writeFileSync(
    path.join(root, "team", ".board", "harness.json"),
    JSON.stringify({
      provider: "claude",
      auth: "oauth",
      model: "claude-opus-5-6",
    }),
  );
});
afterAll(() => {
  for (const [name, value] of Object.entries(before))
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  rmSync(dir, { recursive: true, force: true });
});
const prompt = jsx("message", { role: "user", children: "Say OK." });
const add = async (
  relay: { url: string },
  name: string,
  key = "key-" + name,
) => {
  await saveCustomUrl(root, {
    action: "custom-add",
    url: relay.url,
    key,
    name,
  });
  return readCustomUrls().at(-1)!.id;
};

test("an address needs https unless it is this computer", () => {
  expect(customAddress("relay.example.com/")).toBe("https://relay.example.com");
  expect(customAddress(" https://relay.example.com/v1/ ")).toBe(
    "https://relay.example.com",
  );
  expect(customAddress("http://127.0.0.1:41450")).toBe(
    "http://127.0.0.1:41450",
  );
  for (const wrong of [
    "http://relay.example.com",
    "http://127.0.0.1.example.com",
    "http://192.168.1.2",
    "ftp://relay.example.com",
  ])
    expect(() => customAddress(wrong)).toThrow("https://");
  expect(() => customAddress("https://me:pass@relay.example.com")).toThrow(
    "without a sign-in",
  );
});

test("a failed connection says why, and a redirect never receives the key", async () => {
  const relay = fakeRelay("right"),
    other: string[] = [];
  const target = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (r) => {
      other.push(r.url);
      return Response.json({ data: [] });
    },
  });
  const moved = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (r) =>
      Response.redirect(
        "http://127.0.0.1:" + target.port + new URL(r.url).pathname,
        307,
      ),
  });
  try {
    const why = (url: string, key = "right") =>
      testCustomUrl({ name: "R", url, key }).then(
        () => "connected",
        (e) => (e as Error).message,
      );
    expect(await why(relay.url)).toBe("connected");
    expect(await why(relay.url, "wrong")).toBe("The key is wrong.");
    expect(await why("http://127.0.0.1:1")).toContain("does not answer");
    expect(await why("http://127.0.0.1:" + moved.port)).toContain(
      "the key was not sent there",
    );
    expect(other).toEqual([]);
    relay.state.refuseList = {
      status: 503,
      message: "No Claude subscription is signed in on the server.",
    };
    expect(await why(relay.url)).toBe(
      "No Claude subscription is signed in on the server.",
    );
    delete relay.state.refuseList;
    relay.state.refuse = {
      status: 429,
      message: "Out of quota.",
      retryAfter: 3600,
    };
    expect(await why(relay.url)).toMatch(
      /^The subscriptions there are out of quota until 20\d\d-/,
    );
    expect(readCustomUrls()).toEqual([]);
  } finally {
    relay.stop();
    target.stop(true);
    moved.stop(true);
  }
}, 20_000);

test("out of quota moves the turn to another custom URL that has the model, and waits when none is left", async () => {
  const first = fakeRelay("key-first"),
    second = fakeRelay("key-second"),
    other = fakeRelay("key-other", ["claude-haiku-5-5"]);
  try {
    const a = await add(first, "first"),
      c = await add(other, "other"),
      b = await add(second, "second"),
      cfg = readConfig(root, "team")!,
      states: RouteState[] = [];
    expect(await profiles("team", cfg, true)).toMatchObject([
      { id: a },
      { id: c },
      { id: b },
    ]);
    first.state.refuse = {
      status: 429,
      message: "Out of quota.",
      retryAfter: 3600,
    };
    const used: string[] = [],
      ask = (signal?: AbortSignal) =>
        turnRouter("team", cfg, true, undefined, (s) => states.push(s))((p) => {
          used.push(p.id);
          return callCustomUrl(p.id, prompt, { model: cfg.model });
        }, signal);
    expect((await ask()).text).toBe("OK");
    expect(used).toEqual([a, b]);
    expect(states.at(-1)!.switchReason).toContain("quota");
    second.state.refuse = first.state.refuse;
    used.length = 0;
    await expect(ask(AbortSignal.timeout(400))).rejects.toThrow();
    expect(used).toEqual([b]);
    const wait = states.at(-1)!.waitUntil! - Date.now();
    expect(wait).toBeGreaterThan(3_000_000);
    expect(wait).toBeLessThan(3_700_000);
    // The workspace's pick is asked first, not alone, and a grant decides which ones it may use at all.
    useSubscription("", b, "team");
    expect((await profiles("team", cfg, true)).map((p) => p.id)).toEqual([
      b,
      a,
      c,
    ]);
    useSubscription("claude", "", "team");
    writeFileSync(
      path.join(process.env.APETOWN_HOME!, "subscriptions", "routing.json"),
      JSON.stringify({ team: { claude: [a] } }),
    );
    expect((await profiles("team", cfg, true)).map((p) => p.id)).toEqual([a]);
  } finally {
    first.stop();
    second.stop();
    other.stop();
  }
}, 20_000);

test("every other model call uses the custom URL and never the local Claude command", async () => {
  const relay = fakeRelay("key-only");
  try {
    const id = await add(relay, "only"),
      cfg = readConfig(root, "team")!;
    expect(subscriptionInUse("claude", "team")).toBe(id);
    relay.seen.length = 0;
    expect(await testConnection(cfg, 5000, "team")).toMatchObject({
      ok: true,
      model: "claude-opus-5-6",
    });
    expect(
      (
        await modelRoute(root, "team", "About one", [
          {
            id: "one",
            title: "One",
            purpose: "",
            expectations: [],
            cards: [],
            last: "",
          } as any,
        ])
      )?.project.id,
    ).toBe("one");
    expect(
      (
        await callClaudeCode(prompt, {
          model: "claude-haiku-5-5",
          codex: { workingDirectory: path.join(root, "team", ".board") },
        })
      ).text,
    ).toBe("OK");
    expect(relay.seen.map((r) => r.path)).toEqual([
      "/v1/messages",
      "/v1/messages",
      "/v1/messages",
    ]);
    expect((await chatModels(root, "team", cfg)).map((m) => m.id)).toEqual([
      "claude-opus-5-6",
      "claude-haiku-5-5",
      "gpt-6.3-astra",
    ]);
    expect(chatConnection(cfg, "gpt-6.3-astra", "team")).toMatchObject({
      provider: "codex",
      auth: "oauth",
      model: "gpt-6.3-astra",
    });
    expect(JSON.stringify(await listSubscriptions("team"))).not.toContain(
      "key-only",
    );
    // A removed address fails; it does not become a local sign-in in the middle of a turn.
    removeSubscription("", id);
    await expect(
      callClaudeCode(prompt, { model: "claude-haiku-5-5" }, undefined, id),
    ).rejects.toThrow("was removed");
    expect(await Bun.file(path.join(dir, "cli-used")).exists()).toBe(false);
  } finally {
    relay.stop();
  }
}, 20_000);

test("a custom URL that serves one provider is chosen for that provider only", async () => {
  const gpt = fakeRelay("key-gpt", ["gpt-6.3-astra"]),
    both = fakeRelay("key-both");
  try {
    const id = await add(gpt, "gpt"),
      all = await add(both, "both"),
      before = readConfig(root, "team");
    useSubscription("claude", "own", "team");
    useSubscription("", id, "team");
    connectCustomUrl(root, "team", id);
    expect(readConfig(root, "team")).toEqual(before);
    expect((await listSubscriptions("team")).choice).toEqual({
      claude: "own",
      codex: id,
    });
    // Another Claude choice leaves the GPT one alone.
    useSubscription("claude", "", "team");
    useSubscription("claude", "own", "team");
    expect((await listSubscriptions("team")).choice).toEqual({
      claude: "own",
      codex: id,
    });
    // One that serves both is chosen for both, and ends for both.
    useSubscription("", all, "team");
    expect((await listSubscriptions("team")).choice).toEqual({
      claude: all,
      codex: all,
    });
    useSubscription("claude", "own", "team");
    expect((await listSubscriptions("team")).choice).toEqual({
      claude: "own",
      codex: null,
    });
    // As the only subscription there is, it gives the workspace a model it offers.
    connectCustomUrl(root, "team", id, true);
    expect(readConfig(root, "team")).toMatchObject({
      provider: "codex",
      model: "gpt-6.3-astra",
    });
  } finally {
    gpt.stop();
    both.stop();
  }
}, 20_000);

test("the board ChatGPT connection out of quota hands a GPT call to a custom URL, unless the workspace is not granted it", async () => {
  const relay = fakeRelay("key-relay", ["gpt-6.3-astra"]),
    home = process.env.APETOWN_HOME!,
    resets = Date.now() + 3 * 86_400_000;
  try {
    const id = await add(relay, "relay");
    useSubscription("codex", "own");
    mkdirSync(path.join(home, "chatgpt-plan"), { recursive: true });
    writeFileSync(
      path.join(home, "chatgpt-plan", "profile.json"),
      JSON.stringify({
        scope: "chatgpt.tokens.use.direct",
        expiry: Date.now() + 3_600_000,
        access: "fixture",
      }),
    );
    const cfg = chatConnection(
      readConfig(root, "team")!,
      "gpt-6.3-astra",
      "team",
    );
    expect(cfg.auth).toBe("chatgpt-plan");
    // profiles() is what a single-project teammate chat uses, turnProfiles() every other chat.
    for (const pool of [profiles, turnProfiles]) {
      expect((await pool("team", cfg, false)).map((p) => p.id)).toEqual([
        "plan",
        id,
      ]);
      const used: string[] = [];
      const ask = turnRouter("team", cfg, false, undefined, () => {}, {
        pool: () => pool("team", cfg, false),
        usage: async (p) => (p.id === "plan" ? resets : 0),
      });
      expect(
        (
          await ask((p) => {
            used.push(p.id);
            return callCustomUrl(p.id, prompt, { model: cfg.model });
          })
        ).text,
      ).toBe("OK");
      expect(used).toEqual([id]);
    }
    useSubscription("codex", "own", "team");
    for (const pool of [profiles, turnProfiles])
      expect((await pool("team", cfg, false)).map((p) => p.id)).toEqual([
        "plan",
        id,
      ]);
    useSubscription("codex", "", "team");
    writeFileSync(
      path.join(home, "subscriptions", "routing.json"),
      JSON.stringify({ team: { codex: ["own"] } }),
    );
    for (const pool of [profiles, turnProfiles])
      expect((await pool("team", cfg, false)).map((p) => p.id)).toEqual([
        "plan",
      ]);
  } finally {
    relay.stop();
  }
}, 20_000);

test("a custom URL a teammate adds stays in their workspace through a rename and a deletion", async () => {
  const relay = fakeRelay("team-key"),
    real = globalThis.fetch;
  mkdirSync(path.join(root, "other", ".board"), { recursive: true });
  globalThis.fetch = ((input: any, init: any) =>
    real(
      String(input).replace("https://relay.example.com", relay.url),
      init,
    )) as typeof fetch;
  try {
    const body = {
      action: "custom-add",
      url: "https://relay.example.com",
      key: "team-key",
      name: "Team relay",
    };
    for (const url of [
      relay.url,
      "https://localhost",
      "https://127.0.0.1",
      "https://[::1]",
      "https://intranet",
    ])
      await expect(
        saveCustomUrl(root, { ...body, url }, "team", true),
      ).rejects.toThrow("public https address");
    await saveCustomUrl(root, body, "team", true);
    const row = readCustomUrls()[0]!;
    expect(row.workspace).toBe("team");
    expect(
      (await listSubscriptions("team")).customUrls.map((u) => u.id),
    ).toEqual([row.id]);
    for (const elsewhere of [undefined, "other"]) {
      expect((await listSubscriptions(elsewhere)).customUrls).toEqual([]);
      expect(() => useSubscription("", row.id, elsewhere)).toThrow("not found");
    }
    await expect(
      saveCustomUrl(
        root,
        { action: "custom-key", account: row.id, key: "team-key" },
        "other",
        true,
      ),
    ).rejects.toThrow("not found");
    useSubscription("", row.id, "team");
    moveWorkspaceSubscriptions("team", "renamed");
    expect(readCustomUrls()[0]!.workspace).toBe("renamed");
    expect(subscriptionInUse("claude", "renamed")).toBe(row.id);
    expect(subscriptionInUse("claude", "team")).toBe("own");
    moveWorkspaceSubscriptions("renamed", "renamed-2026-12-24T00-00-00-000Z");
    for (const name of [undefined, "renamed"])
      expect((await listSubscriptions(name)).customUrls).toEqual([]);
    expect(Object.hasOwn(readCustomUrls()[0]!, "workspace")).toBe(true);
  } finally {
    globalThis.fetch = real;
  }
});
