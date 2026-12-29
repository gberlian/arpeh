import { test, expect } from "bun:test";
import { jsx } from "jsx-ai/jsx-runtime";
import type { LLMResponse } from "jsx-ai";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { reviewCall, reviewFailure } from "./check-review";
import { QuotaOut } from "./turn-routing";
import { useSubscription } from "./subscriptions";
import { easierCheck } from "../board-validator";

test("a quota refusal can reroute only the independent comparison, not a negative verdict or a pinned endpoint", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "check-review-")),
    old = {
      HOME: process.env.HOME,
      APETOWN_HOME: process.env.APETOWN_HOME,
      APETOWN_QUOTA_FILE: process.env.APETOWN_QUOTA_FILE,
      CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR,
      PATH: process.env.PATH,
      BOARD_CHECK_MODEL: process.env.BOARD_CHECK_MODEL,
    };
  const cfg = {
    provider: "claude",
    auth: "oauth",
    model: "claude-haiku-5-5",
  } as const;
  const signal = AbortSignal.timeout(5000);
  const prompt = jsx("message", { role: "user", children: "Check the door." });
  const save = (name: string, value: unknown) => {
    const file = path.join(dir, "subscriptions", name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(value));
  };
  try {
    Object.assign(process.env, {
      HOME: dir,
      APETOWN_HOME: dir,
      PATH: "",
      APETOWN_QUOTA_FILE: path.join(dir, "quota.json"),
      CLAUDE_CONFIG_DIR: path.join(dir, ".claude"),
      BOARD_CHECK_MODEL: cfg.model,
    });
    const custom = "url-1234abcd";
    save("custom-urls.json", [
      {
        id: custom,
        key: "fixture",
        url: "https://unused.invalid",
        models: [{ id: cfg.model, name: "Haiku" }],
      },
    ]);
    save("state.json", {
      active: { claude: "chosen" },
      accounts: ["chosen", "spare", "forbidden"].map((id) => ({
        id,
        provider: "claude",
      })),
    });
    for (const id of ["chosen", "spare", "forbidden"])
      save(`claude-${id}/.credentials.json`, {
        claudeAiOauth: { refreshToken: "fixture" },
      });
    save("routing.json", { team: { claude: ["chosen", "spare", custom] } });
    useSubscription("claude", "chosen", "team");
    const ids: string[] = [];
    const review = () =>
      reviewCall(
        dir,
        "team",
        cfg,
        cfg.model,
        prompt,
        signal,
        async (p, built, options) => {
          ids.push(p.id);
          expect(built).toBe(prompt);
          expect(options.codex?.sandboxMode).toBe("read-only");
          expect(options.model).toBe(cfg.model);
          if (p.id !== "spare")
            throw Error("The Claude subscription reached its usage limit.");
          return { text: '{"enough":false}' } as LLMResponse;
        },
      );
    expect((await review()).text).toBe('{"enough":false}');
    expect(ids).toEqual(["chosen", "spare"]);
    ids.length = 0;
    useSubscription("claude", custom, "team");
    await expect(review()).rejects.toThrow("No connected subscription");
    expect(ids).toEqual([custom]);
    ids.length = 0;
    save("routing.json", { team: { claude: [] } });
    await expect(review()).rejects.toThrow("No authorized subscription");
    expect(ids).toEqual([]);
    await expect(
      easierCheck(dir, "absent", { text: "The door opens." }, "echo ok"),
    ).rejects.toThrow("not saved");
    expect(
      reviewFailure(
        new QuotaOut({ until: Date.now() + 50000, guessed: false }),
        signal,
      ),
    ).toContain("quota");
    expect(reviewFailure(Error("private details"), signal)).not.toContain(
      "private details",
    );
  } finally {
    for (const [key, value] of Object.entries(old))
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    rmSync(dir, { recursive: true, force: true });
  }
});
