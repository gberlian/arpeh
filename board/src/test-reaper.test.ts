import { expect, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const CHROME = process.env.HARNESS_CHROME || (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "/usr/bin/chromium");
const board = path.resolve(import.meta.dir, "..");
const using = (home: string) => spawnSync("ps", ["axeww", "-o", "pid=,command="], { encoding: "utf8", maxBuffer: 1 << 26 }).stdout.split("\n").filter(line => line.includes(home));
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

for (const how of ["the test process is killed", "the shell that started it is killed while the test spins", "it finishes without closing them"]) {
  test.skipIf(process.platform === "win32" || !existsSync(CHROME))("a test run leaves no process or folder behind when " + how, async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "reap-")), out = path.join(dir, "out.json"), file = path.join(dir, "stuck.test.ts");
    writeFileSync(file, `import { test } from "bun:test"; import { tmpdir } from "node:os"; import { mkdtempSync, writeFileSync } from "node:fs";
import puppeteer from ${JSON.stringify(Bun.resolveSync("puppeteer-core", import.meta.dir))};
test("stuck", async () => {
  Bun.spawn([process.execPath, "-e", "setInterval(() => {}, 1000)"], { env: { APETOWN_HOME: mkdtempSync(tmpdir() + "/board-") } }).unref();
  await puppeteer.launch({ executablePath: ${JSON.stringify(CHROME)}, headless: true, args: ["--no-sandbox"] });
  writeFileSync(${JSON.stringify(out)}, JSON.stringify({ pid: process.pid, home: process.env.APETOWN_TEST_DIR }));
  if (${!how.startsWith("it finishes")}) for (;;) {}
  await Bun.sleep(3000);
}, 60000);`);
    const shell = spawn("bash", ["-c", `"${process.execPath}" test "${file}"; true`], { cwd: board, stdio: "ignore", detached: true });
    for (let i = 0; i < 200 && !existsSync(out); i++) await Bun.sleep(100);
    const { pid, home } = JSON.parse(readFileSync(out, "utf8")) as { pid: number; home: string };
    // The watcher, the stand-in board and Chrome with its helpers.
    expect(using(home).length).toBeGreaterThan(3);
    if (how.startsWith("the test")) process.kill(pid, "SIGKILL");
    else if (how.startsWith("the shell")) process.kill(shell.pid!, "SIGKILL");
    for (let i = 0; i < 150 && (alive(pid) || using(home).length || existsSync(home)); i++) await Bun.sleep(100);
    expect({ running: alive(pid), left: using(home).map(line => line.slice(0, 160)), folder: existsSync(home) }).toEqual({ running: false, left: [], folder: false });
  }, 45000);
}
