import { expect, test } from "bun:test";
import type { execFile } from "node:child_process";
import { gitQueued } from "./git-queue.ts";
import { runFile, type ExecResult } from "./run-file.ts";

const limits = { timeout: 15_000, maxBuffer: 1 << 20 };
// Stands in for Bun 1.2.21 losing a command: it runs, it is gone, and nothing is reported.
const silent = ((file: string, args: string[]) => {
  const child = Bun.spawn([file, ...args], {
    stdout: "ignore",
    stderr: "ignore",
  });
  return { pid: child.pid, once() {} };
}) as unknown as typeof execFile;

test("a command whose end is never reported counts as lost soon after it is gone", async () => {
  const from = performance.now();
  const result = await runFile("git", ["--version"], limits, silent);
  expect(result).toMatchObject({ lost: true, status: 1, stdout: "" });
  expect(performance.now() - from).toBeLessThan(10_000);
}, 20_000);

test("a slow command is waited for, and a failing one keeps its exit code", async () => {
  const slow = await runFile(
    process.execPath,
    ["-e", "await Bun.sleep(1800); console.log(7)"],
    limits,
  );
  expect(slow).toEqual({
    stdout: "7" + String.fromCharCode(10),
    stderr: "",
    status: 0,
  });
  const failing = await runFile(
    process.execPath,
    ["-e", "process.exit(3)"],
    limits,
  );
  expect(failing.status).toBe(3);
  expect(failing.lost).toBeUndefined();
}, 20_000);

test("a lost read is asked once more, a lost write is not repeated, and the queue goes on", async () => {
  const asked: string[] = [];
  const run = async (_file: string, args: string[]): Promise<ExecResult> => {
    const what = args.slice(2).join(" "),
      first = !asked.includes(what);
    asked.push(what);
    return first
      ? { stdout: "", stderr: "lost", status: 1, lost: true }
      : { stdout: "answer", stderr: "", status: 0 };
  };
  const [log, fetched, remote] = await Promise.all([
    gitQueued("/repo", ["log", "-1"], { run }),
    gitQueued("/repo", ["fetch", "origin"], { run }),
    gitQueued("/repo", ["remote", "-v"], { run }),
  ]);
  expect(log).toEqual({ stdout: "answer", stderr: "", status: 0 });
  expect(fetched.status).toBe(1);
  expect(remote.stdout).toBe("answer");
  expect(asked).toEqual([
    "log -1",
    "log -1",
    "fetch origin",
    "remote -v",
    "remote -v",
  ]);
});
