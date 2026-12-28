import { expect, test } from "bun:test";
import { processBirth, stillRuns } from "./process-identity.ts";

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
