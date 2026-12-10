import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { handleHarnessRoutes } from "../harness-routes.ts";
import { safeArtifact } from "../project-arpe.ts";
import { capturePayload, shellCommand, traceFile, turnDetails, type RuntimeCapture } from "./turn-trace.ts";

test("shell input displays the command even when an older trace cut off the JSON", () => {
  const command = 'set -e\nprintf "%s" "$PORT"\n';
  const args = JSON.stringify({ description:"Check the port", command, cwd:"/test" });
  expect(shellCommand(args)).toBe(command);
  expect(shellCommand(args.slice(0, args.indexOf(',"cwd"') + 1))).toBe(command);
  expect(shellCommand(args.slice(0, args.indexOf('$PORT') + 5) + "…")).toBe('set -e\nprintf "%s" "$PORT\n…');
});

test("an exact Codex turn exposes the saved payloads only to the board owner", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "apetown-trace-"));
  try {
    const ray = "museum", at = "2026-12-04T10:59:01.280Z";
    const board = path.join(root, ray, ".board");
    const file = traceFile(root, ray, at);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(path.join(board, "harness.json"), '{"provider":"codex"}');
    const capture: RuntimeCapture = {};
    capturePayload(capture, "request", { prompt: "Cabinet" });
    capturePayload(capture, "response", { finalResponse: "Complete" });
    writeFileSync(file, JSON.stringify([capture]));
    const record = {
      at, provider: "codex", model: "gpt-5.6-sol", auth: "oauth", ms: 61941,
      message: "Cabinet", answer: "Complete",
      usage: { inputTokens: 287348, cacheReadTokens: 259072, outputTokens: 2124, thinkingTokens: 496 },
      steps: [{ index: 0, ms: 61881, tools: [
        { name: "run", args: "{}", startedMs: 300, ms: 400 },
        { name: "read_file", args: "{}", startedMs: 500, ms: 200 },
        { name: "screenshot", args: "{}", startedMs: 700, ms: 80 },
        { name: "run", args: "{}", ms: 50 },
      ] }],
    };
    writeFileSync(path.join(board, "harness", "turns.jsonl"), JSON.stringify(record) + "\n");
    const request = () => new Request("http://localhost/api/rays/museum/requests", { method: "POST", body: JSON.stringify({ turnId: at }) });
    expect((await handleHarnessRoutes(request(), root, [ray], false))?.status).toBe(403);
    const response = await handleHarnessRoutes(request(), root, [ray], true);
    expect(response?.status).toBe(200);
    const { turn } = await response!.json();
    expect(turn.input).toEqual({ total: 287348, fresh: 28276, cached: 259072, written: 0 });
    expect(turn.output).toBe(2124);
    expect(turn.reasoning).toBe(496);
    expect(turn.estimate[0]).toBeCloseTo(0.2592, 4);
    expect(turn.estimate[1]).toBeCloseTo(0.4972, 4);
    expect(turn.steps[0].capture).toEqual(capture);
    expect(turn.modelResponseBoundaries).toBe(false);
    expect(safeArtifact(root, ray, path.relative(path.join(root, ray), file))).toBeNull();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("each step carries its own tokens and cost, from the trace or the captured response (owner 7 Dec)", () => {
  const usage = { inputTokens: 300, outputTokens: 450, thinkingTokens: 0, cacheReadTokens: 12_000, cacheWriteTokens: 1_200 };
  const details = turnDetails({ at: "2026-12-07T10:00:00.000Z", provider: "claude", model: "claude-opus-4-1", message: "hi", answer: "ok", steps: [
    { index: 0, ms: 4000, tools: [], modelTokens: usage } as any,
    { index: 1, ms: 2000, tools: [] } as any,
  ] }, [{}, { response: JSON.stringify({ usage: { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 500, cache_creation_input_tokens: 0 } }) }]);
  expect(details.steps[0]!.tokens).toMatchObject({ fresh: 300, cached: 12_000, written: 1_200, output: 450 });
  expect(details.steps[1]!.tokens).toMatchObject({ fresh: 10, cached: 500, written: 0, output: 20 });
});
