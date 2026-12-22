import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { BUILT_IN_DEFAULTS, readModelDefaults, saveModelDefaults } from "./model-defaults.ts";
import { older } from "./cli-versions.ts";
import { createNewProject } from "../new-project.ts";

test("new workspaces start on Opus 5.6 high or GPT-6.3-Astra, and Settings changes either", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "model-defaults-")), file = path.join(dir, "model-defaults.json");
  try {
    expect(readModelDefaults(file)).toEqual({ claude:{ model:"claude-opus-5-6", effort:"high" }, codex:{ model:"gpt-6.3-astra" } });
    saveModelDefaults({ claude:{ model:"claude-sonnet-5-6", effort:"" } }, file);
    expect(readModelDefaults(file)).toEqual({ claude:{ model:"claude-sonnet-5-6" }, codex:BUILT_IN_DEFAULTS.codex });
    expect(() => saveModelDefaults({ claude:{ model:"gpt-6.3-astra" } }, file)).toThrow("Claude model");
    expect(() => saveModelDefaults({ codex:{ model:"gpt-6.3-astra", effort:"huge" } }, file)).toThrow("thinking level");
  } finally { rmSync(dir, { recursive:true, force:true }); }
});

test("a new Claude workspace's harness.json starts on claude-opus-5-6 high and a GPT one on gpt-6.3-astra", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "new-model-")), home = process.env.APETOWN_HOME;
  process.env.APETOWN_HOME = root;
  try {
    const make = async (name: string, provider: string, auth?: string) => {
      const r = await createNewProject(root, { name, mission:"Test", provider, auth }, { testConnection:async cfg => ({ ok:true, model:cfg.model, detail:"" }) });
      return JSON.parse(readFileSync(path.join(root, r.ray, ".board", "harness.json"), "utf8"));
    };
    expect(await make("one", "claude")).toMatchObject({ provider:"claude", model:"claude-opus-5-6", effort:"high" });
    expect(await make("two", "codex", "chatgpt-plan")).toMatchObject({ provider:"codex", model:"gpt-6.3-astra" });
  } finally { if (home === undefined) delete process.env.APETOWN_HOME; else process.env.APETOWN_HOME = home; rmSync(root, { recursive:true, force:true }); }
});

test("an installed CLI older than its current release is noticed", () => {
  expect(older("2.1.341", "2.1.355")).toBe(true);
  expect(older("0.23.0", "0.179.0")).toBe(true);
  expect(older("2.1.355", "2.1.355")).toBe(false);
});
