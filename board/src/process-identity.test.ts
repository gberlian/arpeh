import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  markedProcess,
  processBirth,
  processMark,
  replyRuns,
  stillRuns,
} from "./process-identity.ts";
import { endService, serviceAlive, type ServiceState } from "./services.ts";

const posix = test.skipIf(process.platform === "win32");

test("a saved program counts as running until it ends", async () => {
  const child = Bun.spawn([process.execPath, "-e", "await Bun.sleep(60000)"]);
  const saved = { pid: child.pid, birth: processBirth(child.pid) };
  expect(stillRuns(saved)).toBe(true);
  child.kill("SIGKILL");
  await child.exited;
  expect(stillRuns(saved)).toBe(false);
});

posix("another program with the same number is not the saved one", () => {
  const birth = processBirth()!;
  expect(birth).toStartWith(process.pid + "@");
  expect(stillRuns({ pid: process.pid, birth })).toBe(true);
  expect(stillRuns({ pid: process.pid, birth: birth + "1" })).toBe(false);
});

posix("an older record without a birth is judged by when it was made", () => {
  const pid = process.pid;
  expect(stillRuns({ pid }, new Date().toISOString())).toBe(true);
  expect(stillRuns({ pid }, Date.now() - 86_400_000 * 30)).toBe(false);
  // A birth of another number says nothing about this one.
  expect(stillRuns({ pid, birth: "1@x" }, Date.now())).toBe(true);
});

test("no number, no program", () => {
  for (const pid of [undefined, null, 0, -1, NaN, 1.5])
    expect(stillRuns({ pid })).toBe(false);
  expect(stillRuns(null)).toBe(false);
});

posix("a lock of another program with the same number is free", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "arpeh-lock-")),
    lock = path.join(dir, "lock");
  try {
    for (const [text, owner] of [
      [processMark(), process.pid],
      [String(process.pid), process.pid],
      [process.pid + "@0", 0],
      ["", 0],
    ] as const) {
      writeFileSync(lock, text);
      expect(markedProcess(lock)).toBe(owner);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

posix("a reply is over when its number belongs to another program", () => {
  const at = new Date().toISOString(),
    pid = process.pid;
  expect(replyRuns({ pid, birth: processBirth(), at })).toBe(true);
  expect(replyRuns({ pid, birth: pid + "@0", at })).toBe(false);
  expect(replyRuns({ pid, at: "2026-01-01T00:00:00.000Z" })).toBe(false);
  // Saved by an older version, and its message waited before the program started.
  const waited = new Date(Date.now() - 11 * 60_000).toISOString();
  expect(replyRuns({ pid, at: waited })).toBe(true);
});

posix(
  "stopping a service never ends another program that got its number",
  async () => {
    const other = Bun.spawn([process.execPath, "-e", "await Bun.sleep(60000)"]);
    const saved: ServiceState = {
      name: "preview",
      pid: other.pid,
      birth: other.pid + "@0",
      wanted: "up",
      status: "running",
      restarts: 0,
      startedAt: new Date().toISOString(),
      lastExit: null,
      signature: "",
    };
    try {
      expect(serviceAlive(saved)).toBe(false);
      endService(saved);
      await Bun.sleep(200);
      expect(stillRuns({ pid: other.pid })).toBe(true);
      endService({ ...saved, birth: processBirth(other.pid) });
      await other.exited;
      expect(stillRuns({ pid: other.pid })).toBe(false);
    } finally {
      other.kill("SIGKILL");
    }
  },
  15_000,
);
