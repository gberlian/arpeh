import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CATALOG_TTL, claudeModels, configForModel, modelCatalog, providerOfModel } from "./model-catalog.ts";
import { CLAUDE_DEFAULT, CODEX_DEFAULT } from "./provider.ts";
import { parseClaudeCodeModels } from "./claude-code.ts";

test("old chat picks from another provider yield to the workspace connection", () => {
  const claude = { provider: "claude" as const, auth: "oauth" as const, model: "" };
  expect(configForModel(claude, "claude-opus-5-5")).toEqual({ ...claude, model: "claude-opus-5-5" });
  expect(configForModel(claude, "gpt-6.2-sol")).toMatchObject({ provider:"claude", auth:"oauth", model:CLAUDE_DEFAULT });
  expect(configForModel({ ...claude, model:"gpt-6.2-astra" }).model).toBe(CLAUDE_DEFAULT);
  const codex = { provider: "codex" as const, auth: "oauth" as const, model: "gpt-5.6-sol" };
  expect(configForModel(codex).model).toBe(CODEX_DEFAULT);
  expect(configForModel(codex, "claude-sonnet-5-5")).toMatchObject({ provider:"codex", auth:"oauth", model:CODEX_DEFAULT });
  expect(providerOfModel("Claude-haiku-5-5")).toBe("claude");
});

test("Claude's catalog is read with the Claude Code login and keeps the provider's order", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "apetown-models-"));
  const before = process.env.JSX_AI_CLAUDE_CREDENTIALS;
  try {
    process.env.JSX_AI_CLAUDE_CREDENTIALS = path.join(dir, "c.json");
    writeFileSync(process.env.JSX_AI_CLAUDE_CREDENTIALS, JSON.stringify({ claudeAiOauth: { accessToken: "t" } }));
    let auth = "";
    const fake = (async (_url: string, init: RequestInit) => {
      auth = new Headers(init.headers).get("Authorization") ?? "";
      return Response.json({ data: [{ id: "claude-opus-5-5", display_name: "Claude Opus 5.5" }, { id: "claude-haiku-5-5" }] });
    }) as unknown as typeof fetch;
    expect(await claudeModels(fake)).toEqual([{ id: "claude-opus-5-5", name: "Claude Opus 5.5" }, { id: "claude-haiku-5-5", name: "claude-haiku-5-5" }]);
    expect(auth).toBe("Bearer t");
  } finally {
    if (before === undefined) delete process.env.JSX_AI_CLAUDE_CREDENTIALS; else process.env.JSX_AI_CLAUDE_CREDENTIALS = before;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the Claude API catalog uses the configured API key", async () => {
  const fake = (async (url: string, init: RequestInit) => {
    expect(url).toBe("https://api.anthropic.com/v1/models?limit=100");
    const headers = new Headers(init.headers);
    expect(headers.get("x-api-key")).toBe("test-key");
    expect(headers.has("authorization")).toBe(false);
    return Response.json({ data:[{ id:"claude-sonnet-5-5" }] });
  }) as unknown as typeof fetch;
  expect(await claudeModels(fake, "test-key")).toEqual([{ id:"claude-sonnet-5-5", name:"claude-sonnet-5-5" }]);
});

test("the Claude Code catalog uses the CLI's resolved IDs and skips the duplicate default alias", () => {
  const output = JSON.stringify({ type:"control_response", response:{ request_id:"apetown-models", subtype:"success", response:{
    models:[
      { value:"default", resolvedModel:"claude-opus-5-5", displayName:"Default (recommended)" },
      { value:"opus", resolvedModel:"claude-opus-5-5", displayName:"Opus 5.5" },
      { value:"fable", resolvedModel:"claude-fable-5-2", displayName:"Fable 5.2" },
      { value:"claude-sonnet-5", displayName:"Sonnet 5" },
      { value:"opus-alias", resolvedModel:"claude-opus-5-5", displayName:"Duplicate" },
    ],
  } } });
  expect(parseClaudeCodeModels(output)).toEqual([
    { id:"claude-opus-5-5", name:"Opus 5.5" },
    { id:"claude-fable-5-2", name:"Fable 5.2" },
    { id:"claude-sonnet-5", name:"Sonnet 5" },
  ]);
});

test("the model lists are read once a day and kept on disk, so a restart does not read them again (owner 7 Dec)", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "apetown-catalog-"));
  const before = process.env.JSX_AI_CLAUDE_CREDENTIALS;
  try {
    process.env.JSX_AI_CLAUDE_CREDENTIALS = path.join(dir, "c.json");
    writeFileSync(process.env.JSX_AI_CLAUDE_CREDENTIALS, "{}");
    const file = path.join(dir, ".board", "model-catalog.json");
    mkdirSync(path.dirname(file), { recursive: true });
    const at = Date.now() - CATALOG_TTL / 2;
    writeFileSync(file, JSON.stringify({ claude:{ at, models:[{ id:"claude-cached-1", name:"Cached" }] },
      codex:{ at, models:[{ id:"gpt-cached", name:"GPT cached", efforts:["medium","high"] }, { id:"gpt-5.6-sol", name:"Legacy", efforts:[] }] } }));
    const claude = await modelCatalog({ provider:"claude" }, "gpt-6.2-sol", "gpt-extra", { file });
    expect(claude.map(model => model.id)).toEqual(["claude-cached-1"]);
    const codex = await modelCatalog({ provider:"codex" }, "claude-opus-5-5", "claude-extra", { file });
    expect(codex.map(model => model.id)).toEqual(["gpt-cached", CODEX_DEFAULT]);
    expect(codex.find(model => model.id === "gpt-cached")?.efforts).toEqual(["medium","high"]);
    expect(JSON.parse(readFileSync(file, "utf8")).claude.at).toBe(at);
  } finally {
    if (before === undefined) delete process.env.JSX_AI_CLAUDE_CREDENTIALS; else process.env.JSX_AI_CLAUDE_CREDENTIALS = before;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a saved GPT model offers thinking levels when the plan's model list is empty", async () => {
  const { mkdtempSync, writeFileSync } = await import("node:fs");
  const os = await import("node:os"), path = await import("node:path");
  const { modelCatalog } = await import("./model-catalog.ts");
  const file = path.join(mkdtempSync(path.join(os.tmpdir(), "catalog-")), "model-catalog.json");
  writeFileSync(file, "{}");
  const list = await modelCatalog({ provider:"codex", auth:"chatgpt-plan" }, "gpt-6.2-sol", "", { file });
  const saved = list.find(model => model.id === "gpt-6.2-sol");
  expect(saved?.efforts).toContain("low");
});
