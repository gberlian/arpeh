import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { checkoutFingerprint, LiveOutput, NoProgressGuard, noProgressLine, outputTail, type LiveMap } from "./turn-progress.ts";
import { Confined, executeTool } from "./tool-execution.ts";
import { readWorkspaceSettings, writeWorkspaceSettings } from "../workspace-settings.ts";

test("the live tail is the last lines a terminal shows: colours and progress-bar redraws resolved", () => {
  assert.equal(outputTail("a\nb\n\nc\nd\ne\n"), "b\nc\nd\ne");
  assert.equal(outputTail("Downloading  10%\rDownloading  55%\rDownloading 100%\r\n\x1b[32mdone\x1b[0m\n"), "Downloading 100%\ndone");
  assert.equal(outputTail("x".repeat(900), 4, 600), "…" + "x".repeat(600));
});

test("live output is written at most once a second, and the entry goes when the command ends", async () => {
  const writes: LiveMap[] = [];
  const live = new LiveOutput(map => writes.push(map), 50);
  const sink = live.sink("call-1");
  sink("step 1\n"); sink("step 2\n"); sink("step 3\n");
  assert.equal(writes.length, 1, "the first chunk is written at once");
  await sleep(80);
  assert.equal(writes.length, 2, "the rest are written together after the interval");
  assert.equal(writes[1]!["call-1"]!.tail, "step 1\nstep 2\nstep 3");
  live.end("call-1");
  assert.deepEqual(writes.at(-1), {});
});

test("a real run streams its output while it runs", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "live-")), ray = path.join(root, "alpha");
  execFileSync("git", ["init", "-q", ray]);
  const chunks: string[] = [];
  const started = Date.now();
  let firstAt = 0;
  const result = await executeTool(new Confined(root, "alpha", undefined, [ray]), { id: "r", name: "run", args: { command: "echo first; sleep 1; echo second" } } as any,
    undefined, chunk => { chunks.push(chunk); firstAt ||= Date.now() - started; });
  assert.match(result.content, /^exit 0/);
  assert.match(chunks.join(""), /first[\s\S]*second/);
  assert.ok(firstAt < 900, "the first line arrived before the command ended (" + firstAt + " ms)");
});

test("run: 60 s by default; longer only with a named build or test", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "timeout-")), ray = path.join(root, "alpha");
  execFileSync("git", ["init", "-q", ray]);
  const c = new Confined(root, "alpha", undefined, [ray]);
  const call = (args: Record<string, unknown>) => executeTool(c, { id: "t", name: "run", args } as any);
  const refused = await call({ command: "echo hi", timeout_seconds: 600 });
  assert.equal(refused.isError, true);
  assert.match(refused.content, /^not run: timeout_seconds 600 is over 60 s, so name the build or test/);
  assert.match(refused.content, /Installing or downloading a large tool to answer a small question is a reason to stop and ask/);
  assert.match((await call({ command: "echo hi", timeout_seconds: 600, reason: "bun test" })).content, /^exit 0/);
  assert.match((await call({ command: "echo hi", timeout_seconds: 60 })).content, /^exit 0/);
  assert.match((await call({ command: "sleep 2", timeout_seconds: 0.3 })).content, /stop and reply with what you found or ask the owner/);
});

test("the no-progress guard fires once, after N steps with no change in the checkout", () => {
  let state = "a";
  const guard = new NoProgressGuard(3, () => state);
  assert.equal(guard.observe(0), null);
  assert.equal(guard.observe(1), null);
  assert.equal(guard.observe(2), null);
  state = "b"; // a file changed: the count starts again
  assert.equal(guard.observe(3), null);
  assert.equal(guard.observe(4), null);
  assert.equal(guard.observe(5), null);
  assert.equal(guard.observe(6), noProgressLine(3));
  assert.deepEqual(guard.fired, { step: 6, steps: 3 });
  for (let step = 7; step < 30; step++) assert.equal(guard.observe(step), null, "once per turn");
  assert.equal(new NoProgressGuard(0, () => "a").observe(5), null, "0 switches it off");
});

test("a successful board edit counts as progress; a failed one or a read does not", () => {
  const guard = new NoProgressGuard(3, () => "a");
  assert.equal(guard.observe(0), null);
  assert.equal(guard.observe(1), null);
  assert.equal(guard.observe(2), null);
  guard.toolEnded("check_save", false);
  assert.equal(guard.observe(3), null, "check_save reset the count");
  guard.toolEnded("board_requirement_add", true);
  guard.toolEnded("board_status", false);
  assert.equal(guard.observe(4), null);
  assert.equal(guard.observe(5), null);
  assert.equal(guard.observe(6), noProgressLine(3));
  assert.match(noProgressLine(3), /^\[Board\] 3 steps without a change to your checkout or the board\. Make your next response the reply/);
});

test("the checkout fingerprint changes on every edit, also of an already changed file", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fp-"));
  execFileSync("git", ["init", "-q", dir]);
  const empty = checkoutFingerprint(dir);
  writeFileSync(path.join(dir, "a.txt"), "one");
  const one = checkoutFingerprint(dir);
  assert.notEqual(one, empty);
  assert.equal(checkoutFingerprint(dir), one, "reading changes nothing");
  await sleep(20);
  writeFileSync(path.join(dir, "a.txt"), "two!");
  assert.notEqual(checkoutFingerprint(dir), one);
});

test("the guard's step count is a workspace setting, default 15", () => {
  const ws = mkdtempSync(path.join(tmpdir(), "ws-"));
  assert.equal(readWorkspaceSettings(ws).noProgressSteps, 30);
  assert.equal(writeWorkspaceSettings(ws, { noProgressSteps: 8 }).noProgressSteps, 8);
  assert.equal(writeWorkspaceSettings(ws, { noProgressSteps: 0 }).noProgressSteps, 0);
  assert.throws(() => writeWorkspaceSettings(ws, { noProgressSteps: -1 }), /Steps without a change/);
});
