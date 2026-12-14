// 7 Dec (after fastsh): the run tool returns 150 ms after bash exits even when a background program holds its output,
// names that program, ends it when the turn is stopped, and starts bash without re-reading the login profile.
import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Confined, executeTool, loginEnv } from "./tool-execution.ts";
import { descendants, groupMembers } from "./run-background.ts";

const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === "EPERM"; } };
function folder() {
  const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), "apetown-run-")));
  const c = new Confined(dir, "x", undefined, [dir]);
  const run = async (command: string, timeout_seconds = 20, signal?: AbortSignal) => {
    const t = performance.now();
    const r = await executeTool(c, { id: "r", name: "run", args: { command, timeout_seconds } } as never, signal);
    return { ...r, ms: performance.now() - t };
  };
  return { dir, run, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test("a background program holding the output does not hold the command until its timeout", async () => {
  const { run, done } = folder();
  try {
    // A job of the command's own shell: named for sure, and ended when the turn is stopped.
    const stop = new AbortController();
    const own = await run("(sleep 30 &) ; echo done", 20, stop.signal);
    expect(own.ms).toBeLessThan(8_000);
    expect(own.content).toStartWith("exit 0");
    expect(own.content).toContain("\ndone\n");
    expect(own.content).toMatch(/Still running: sleep(\.exe)? \(PID \d+\)/);
    const pid = Number(/PID (\d+)/.exec(own.content)?.[1]);
    expect(alive(pid)).toBe(true);
    stop.abort();
    for (let i = 0; i < 40 && alive(pid); i++) await Bun.sleep(50);
    expect(alive(pid)).toBe(false);
    // A detached native program's child: no longer in the shell's group, so it is only named and left running.
    const detached = await run(`node -e "require('child_process').spawn('sleep',['30'],{stdio:'inherit',detached:true}).unref()"`);
    expect(detached.ms).toBeLessThan(8_000);
    expect(detached.content).toStartWith("exit 0");
    expect(detached.content).toContain("still holds its output open");
    for (const m of detached.content.matchAll(/PID (\d+)/g)) try { process.kill(Number(m[1])); } catch {}
  } finally { done(); }
}, 60_000);

test("output a short-lived background job writes within the settle window is kept", async () => {
  const { run, done } = folder();
  try {
    // Starting sleep can outlast the settle window on a busy machine, so the job gets a few tries to finish inside it.
    let r = await run("(sleep 0.02; echo late) & echo now");
    for (let i = 0; i < 4 && r.content.includes("background"); i++) r = await run("(sleep 0.02; echo late) & echo now");
    expect(r.content).toContain("now");
    expect(r.content).toContain("late");
    expect(r.content).not.toContain("background");
  } finally { done(); }
});

test("each command starts in its own cwd and environment, keeps exact output, and a timeout ends only that command", async () => {
  const { dir, run, done } = folder();
  try {
    await run("true");
    for (let i = 0; i < 100 && !loginEnv("C:/Program Files/Git/bin/bash.exe", Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("JSX_AI_")))); i++) await Bun.sleep(50);
    await run("export LEAK=1; cd /");
    const r = await run("echo ${LEAK:-unset}; pwd -W 2>/dev/null || pwd; echo $MSYSTEM; type -p sleep >/dev/null && echo sleep-ok");
    expect(r.content.split("\n").slice(1).join("\n").trimEnd().toLowerCase()).toBe(["unset", dir.replace(/\\/g, "/"), process.platform === "win32" ? "MINGW64" : "", "sleep-ok"].join("\n").toLowerCase());
    expect((await run("printf 'no newline'")).content).toEndWith("\nno newline");
    expect((await run("printf 'a\\0b\\xffc'")).content).toContain("a\0b");
    const timed = await run("sleep 30", 1);
    expect(timed.content).toStartWith("exit 124");
    expect(timed.ms).toBeLessThan(6_000);
    const parallel = await Promise.all([1, 2, 3, 4].map(n => run(`sleep 0.3; echo job${n}`)));
    expect(parallel.map(p => p.content.split("\n")[1])).toEqual(["job1", "job2", "job3", "job4"]);
  } finally { done(); }
}, 60_000);

test("leftovers follow a dead parent shell only among programs started during the command", () => {
  const rows = [
    { pid: 10, parent: 1, created: 0, name: "bun.exe" },
    { pid: 20, parent: 99, created: 500, name: "sleep.exe" }, // its subshell (99) already exited
    { pid: 21, parent: 20, created: 600, name: "node.exe" },
    { pid: 30, parent: 98, created: 100, name: "old.exe" }, // older than the command
    { pid: 31, parent: 10, created: 700, name: "other.exe" }, // started by a living, unrelated program
    { pid: 32, parent: 77, created: 700, name: "conhost.exe" },
    { pid: 33, parent: 50, created: 900, name: "late.exe" }, // started after the lookup window
  ];
  expect(descendants(rows, 50, 400, 800)).toEqual([{ pid: 20, name: "sleep.exe" }, { pid: 21, name: "node.exe" }]);
});

test("Git Bash's ps names only the jobs in the command's own process group, by Windows pid", () => {
  const ps = `      PID    PPID    PGID     WINPID   TTY         UID    STIME COMMAND
   125066       1  125066      50444  ?         197609 15:28:12 /usr/bin/sleep
   125062       1  125062      33072  ?         197609 15:28:11 /usr/bin/bash
   125056  124697  124697      50044  ?         197609 15:28:11 /usr/bin/sleep
   125064       1  125062      55776  ?         197609 15:28:11 /usr/bin/sleep`;
  expect(groupMembers(ps, 125062, true)).toEqual([{ pid: 55776, name: "sleep" }]);
});

// 8 Dec: a turn hung on `cat > test/preload.ts <<'EOF' … EOF` for minutes. Commands get no open input, so a heredoc
// writes its file and returns, and a command that reads input gets end of input at once instead of waiting.
test("a heredoc command finishes and writes its file; a command reading input does not wait", async () => {
  const { dir, run, done } = folder();
  try {
    const heredoc = await run("mkdir -p test && cat > test/preload.ts <<'EOF'\nconst home = mkdtempSync(join(tmpdir(), \"x-\"));\nprocess.env.HOME = home;\nEOF\nwc -l < test/preload.ts", 20);
    expect(heredoc.ms).toBeLessThan(8_000);
    expect(heredoc.content).toStartWith("exit 0");
    expect(heredoc.content).toContain("2");
    expect(await Bun.file(path.join(dir, "test", "preload.ts")).text()).toContain("const home = mkdtempSync");
    const reads = await run("cat; echo after", 20);
    expect(reads.ms).toBeLessThan(8_000);
    expect(reads.content).toContain("after");
  } finally { done(); }
});
