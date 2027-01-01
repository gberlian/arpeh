import { test, expect } from "bun:test";
import { usageText } from "./delegation-choice.ts";
import { turnRouter, QuotaOut } from "./turn-routing.ts";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

test("remaining usage excludes expired and unrelated windows and distinguishes missing from full", () => {
  const now = Date.now(),
    q = {
      at: now - 3000,
      windows: [
        { key: "five_hour", percent: 40, resetsAt: now },
        { key: "seven_day", percent: 77.6, resetsAt: now + 10000 },
        { key: "seven_day_opus", percent: 100, resetsAt: now + 10000 },
      ],
    };
  expect(usageText(q, "claude-sonnet-5-6", now)).toContain("week 22.4% left");
  expect(usageText(q, "claude-sonnet-5-6", now)).not.toContain("opus");
  expect(usageText(q, "claude-opus-5-6", now)).toContain("week opus 0% left");
  expect(usageText(q, "claude-opus-5-6", now)).not.toContain("5h");
  expect(usageText(q, "claude-opus-5-6", now + 11000)).toBe("unknown");
  expect(usageText(null, "gpt-6.3-astra")).toBe("unknown");
});

test("a delegated order changes only subscriptions after a tool, then waits instead of trying another model", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "task-choice-")),
    old = process.env.APETOWN_HOME;
  process.env.APETOWN_HOME = dir;
  try {
    for (const cfg of [
      {
        provider: "codex",
        auth: "chatgpt-plan",
        model: "gpt-6.3-astra",
        effort: "high",
      },
      {
        provider: "claude",
        auth: "oauth",
        model: "claude-opus-5-6",
        effort: "low",
      },
    ] as const) {
      const tried: string[] = [],
        blocked = new Set<string>();
      let backups = 0;
      const route = turnRouter("team", cfg, true, undefined, () => {}, {
        keepModel: true,
        pool: async () => ["one", "two"].map((id) => ({ ...cfg, id })),
        usage: async (p) => (blocked.has(p.id) ? Date.now() + 900000 : 0),
        other: async () => {
          backups++;
          return [];
        },
      });
      const ask = () =>
        route(async (p, c) => {
          expect(c.model).toBe(cfg.model);
          expect(c.effort).toBe(cfg.effort);
          tried.push(p.id);
          return p.id;
        });
      expect(await ask()).toBe("one");
      blocked.add("one");
      expect(await ask()).toBe("two");
      blocked.add("two");
      await expect(ask()).rejects.toBeInstanceOf(QuotaOut);
      expect(tried).toEqual(["one", "two"]);
      expect(backups).toBe(0);
    }
  } finally {
    if (old === undefined) delete process.env.APETOWN_HOME;
    else process.env.APETOWN_HOME = old;
    rmSync(dir, { recursive: true, force: true });
  }
});
