import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { appendTurnRecord, parseContextFile, renderContextFile } from "jsx-ai";
import { autoCompact } from "./harness/chat-context.ts";
import { handleChatGPTPlan } from "./chatgpt-plan-routes.ts";
import { readConfig } from "./harness/provider.ts";
import { DEFAULT_FOLD_TOKENS, DEFAULT_KEEP_TURNS, estimateTokens, handleWorkspaceSettings, midTurnFoldTokens, modelContextWindow, readWorkspaceSettings, turnDurationMs, workspaceDisplayName, writeWorkspaceSettings, workspaceSettingsFile } from "./workspace-settings.ts";

test("the owner can switch with a working Claude subscription", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "ws-connection-"));
  try {
    const dir = path.join(root, "demo", ".board");
    mkdirSync(dir, { recursive:true });
    writeFileSync(path.join(dir, "harness.json"), JSON.stringify({ provider:"codex", auth:"oauth", model:"gpt-6.2-astra", workflow:"delivery" }));
    let works = false;
    const request = (action?: string, trusted = true) => handleChatGPTPlan(new Request("https://board.example.ts.net/api/rays/demo/chatgpt-plan",
      action ? { method:"POST", body:JSON.stringify({ action }) } : undefined), root, ["demo"], 5197, trusted, false,
      async cfg => {
        assert.equal(cfg.provider, "claude");
        assert.ok(cfg.auth === "oauth" || cfg.auth === "relay");
        return { ok:works, model:cfg.model, detail:works ? "OK" : "Sign in first." };
      });
    assert.equal((await (await request()).json()).provider, "codex");
    assert.equal((await request("claude")).status, 409);
    assert.equal((await request("connect")).status, 403);
    assert.equal(readConfig(root, "demo")?.provider, "codex");

    works = true;
    assert.equal((await request("claude", false)).status, 403);
    const selected = await request("claude");
    assert.equal(selected.status, 200);
    assert.equal((await selected.json()).provider, "claude");
    assert.ok(["oauth","relay"].includes(readConfig(root, "demo")!.auth));
    assert.equal(readConfig(root, "demo")?.workflow, "delivery");
    assert.equal((await request("codex")).status, 200);
    assert.equal(readConfig(root, "demo")?.model, "gpt-6.2-astra");
  } finally {
    rmSync(root, { recursive:true, force:true });
  }
});

test("defaults: fold past 20k tokens, keep 8 turns, no display name", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ws-settings-"));
  try {
    assert.deepEqual(readWorkspaceSettings(dir), { foldTokens: 20_000, keepTurns: 8, maxSteps: 100, maxTurnMinutes:90, foldPercent: 90, noProgressSteps: 15 });
    assert.equal(turnDurationMs(readWorkspaceSettings(dir)), 90 * 60_000);
    assert.equal(DEFAULT_FOLD_TOKENS, 20_000);
    assert.equal(DEFAULT_KEEP_TURNS, 8);
    assert.equal(estimateTokens("x".repeat(4001)), 1001);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("display name and limits are stored in the workspace's .board settings; bad values are refused", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ws-settings-"));
  try {
    writeWorkspaceSettings(dir, { displayName: "  Apetown ", foldTokens: 30_000, keepTurns: 5 });
    assert.equal(workspaceDisplayName(dir), "Apetown");
    assert.deepEqual(JSON.parse(readFileSync(workspaceSettingsFile(dir), "utf8")), { displayName: "Apetown", foldTokens: 30_000, keepTurns: 5 });
    assert.throws(() => writeWorkspaceSettings(dir, { foldTokens: 10 }), /fold limit/);
    assert.throws(() => writeWorkspaceSettings(dir, { keepTurns: 0 }), /kept in full/);
    assert.throws(() => writeWorkspaceSettings(dir, { maxSteps: 0 }), /Steps per turn/);
    assert.equal(writeWorkspaceSettings(dir, { maxSteps: 60 }).maxSteps, 60);
    assert.equal(turnDurationMs(writeWorkspaceSettings(dir, { maxTurnMinutes:180 })), 180 * 60_000);
    assert.equal(turnDurationMs(writeWorkspaceSettings(dir, { maxTurnMinutes:0 })), undefined);
    assert.throws(() => writeWorkspaceSettings(dir, { maxTurnMinutes:-1 }), /whole number of minutes/);
    assert.throws(() => writeWorkspaceSettings(dir, { displayName: "<b>" }), /name/);
    writeWorkspaceSettings(dir, { displayName: "" });
    assert.equal(workspaceDisplayName(dir), undefined);
    assert.equal(readWorkspaceSettings(dir).foldTokens, 30_000);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the settings route reads for anyone and saves only for the owner", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "ws-settings-"));
  try {
    const url = "http://localhost/api/rays/alpha/settings";
    const put = (owner: boolean, body: unknown) => handleWorkspaceSettings(new Request(url, { method: "PUT", body: JSON.stringify(body) }), root, ["alpha"], () => owner);
    assert.equal((await put(false, { keepTurns: 3 }))!.status, 403);
    assert.equal((await (await put(true, { keepTurns: 3 }))!.json()).keepTurns, 3);
    assert.equal((await put(true, { keepTurns: "many" }))!.status, 400);
    assert.equal((await (await handleWorkspaceSettings(new Request(url), root, ["alpha"], () => false))!.json()).keepTurns, 3);
    assert.equal((await handleWorkspaceSettings(new Request("http://localhost/api/rays/beta/settings"), root, ["alpha"], () => true))!.status, 404);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a chat context folds by the workspace's token limit and keeps its number of turns", () => {
  let text = renderContextFile({ brief: "Chat: test", memory: "", earlier: "" });
  for (let i = 0; i < 12; i++) text = appendTurnRecord(text, { at: new Date(Date.UTC(2026, 11, 6, 10, i)).toISOString(), message: "question " + i, from: "Owner", reply: "answer " + i + " " + "z".repeat(4000), tools: [] });
  assert.ok(estimateTokens(text) > 12_000 && estimateTokens(text) < 20_000);
  // Under the default 20k tokens: nothing folds.
  assert.equal(parseContextFile(autoCompact(text)).turns.length, 12);
  // A lower limit folds all but the kept turns.
  assert.equal(parseContextFile(autoCompact(text, { foldTokens: 5_000, keepTurns: 3 })).turns.length, 3);
  assert.equal(parseContextFile(autoCompact(text, { foldTokens: 5_000, keepTurns: 8 })).turns.length, 8);
});

test("the mid-turn fold is a share of the model's window, default 90%", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ws-settings-"));
  try {
    assert.equal(modelContextWindow("claude", "claude-sonnet-4-5"), 200_000);
    assert.equal(modelContextWindow("codex", "gpt-5-codex"), 272_000);
    assert.equal(midTurnFoldTokens(readWorkspaceSettings(dir), "claude", "claude-sonnet-4-5"), 180_000);
    assert.equal(writeWorkspaceSettings(dir, { foldPercent: 80 }).foldPercent, 80);
    assert.equal(midTurnFoldTokens(readWorkspaceSettings(dir), "claude", "claude-opus"), 160_000);
    assert.throws(() => writeWorkspaceSettings(dir, { foldPercent: 100 }), /mid-turn fold/);
    assert.throws(() => writeWorkspaceSettings(dir, { foldPercent: 10 }), /mid-turn fold/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
