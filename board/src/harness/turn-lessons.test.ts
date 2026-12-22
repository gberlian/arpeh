import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { lessonsText, recentLessons } from "./turn-lessons.ts";

const dir = mkdtempSync(path.join(tmpdir(), "lessons-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
mkdirSync(path.join(dir, "turns"), { recursive: true });
function turn(id: string, at: string, calls: [string, object, boolean, string][], ended = true) {
  writeFileSync(path.join(dir, "turns", id + ".json"), JSON.stringify({ id, at, text: "x", ...(ended ? { endedAt: at, answer: "ok" } : {}) }));
  writeFileSync(path.join(dir, "turns", id + ".jsonl"), calls.flatMap(([name, input, failed, output], i) => [
    { kind: "start", id: "c" + i, at, name, input }, { kind: "end", id: "c" + i, at, output, failed }]).map(e => JSON.stringify(e)).join("\n") + "\n");
}
const font = "montage: unable to read font `' @ error/annotate.c/RenderFreetype/1665.";
turn("t1", "2026-12-21T15:58:00.000Z", [
  ["run", { description: "Typeset the eight slides with montage" }, true, "exit 1 · 19.3 s\n400 Figtree Regular\n" + font],
  ["run", { description: "List the fonts" }, false, "exit 0 · 0.1 s\nFigtree"],
  ["run", { description: "Typeset the eight slides with Pillow" }, false, "exit 0 · 3 s\nok"]]);
turn("t2", "2026-12-21T16:05:00.000Z", [
  ["run", { description: "Prepare exact slides with montage" }, true, "exit 1 · 0.7 s\n" + font],
  ["task_check", { task: "3aa80bf9" }, true, '{"exit":1,"output":"curl: (22) The requested URL returned error: 404"}']]);
turn("t3", "2026-12-21T16:10:00.000Z", [["run", { description: "Running now" }, true, "exit 1\nerror: still running"]], false);

test("a call that failed the same way in two turns reaches the next turn's context with what worked after it", () => {
  const [lesson] = recentLessons(dir);
  expect(lesson).toMatchObject({ tool: "run", times: 2, turns: [1, 2], then: "Typeset the eight slides with Pillow" });
  expect(lesson!.error).toContain("unable to read font");
  const text = lessonsText(dir);
  expect(text).toContain("failed 2 times (turns 1, 2): montage: unable to read font");
  expect(text).not.toContain("task_check");
  expect(text).not.toContain("Running now");
});

test("only the newest turns count, so an older failure drops out", () => {
  expect(recentLessons(dir, 1)).toMatchObject([{ times: 1, turns: [2] }]);
});

test("the error line skips the shell profile's warning and a passing 'No errors' line", async () => {
  const { firstErrorLine, callTitle } = await import("./turn-lessons.ts");
  expect(firstErrorLine("exit 1 · 0.2 s\n/Users/x/.bash_profile: line 26: /Users/x/.cargo/env: No such file or directory\nok\nfatal: not a git repository")).toBe("fatal: not a git repository");
  expect(firstErrorLine("exit 28 · 4 s\nNo errors detected in compressed data\ncurl: (28) Connection timed out after 4000 milliseconds")).toContain("curl: (28)");
  expect(callTitle('{"description":"Build the deck","command":"python3 - <<PY')).toBe("Build the deck");
});
