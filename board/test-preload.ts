// Tests never touch the owner's board or folders. A turn inherits the running board's APETOWN_HOME or
// APETOWN_TEST_DIR, whose settings name the real folder for new repositories: by 14 Dec test runs had left 99
// "guide" repositories there. Every test process gets an empty data folder of its own instead.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

delete process.env.APETOWN_HOME;
delete process.env.APETOWN_FRAME_ANCESTORS;
const data = mkdtempSync(path.join(tmpdir(), "apetown-test-home-"));
process.env.APETOWN_TEST_DIR = data;
// Every temporary folder of the run (fixtures, Chrome profiles) is inside its own one, so nothing is left behind and
// test-reaper.ts can tell the run's processes from others.
process.env.TMPDIR = path.join(data, "t");
mkdirSync(process.env.TMPDIR);
if (process.platform !== "win32")
  spawn(process.execPath, [path.join(import.meta.dir, "test-reaper.ts"), String(process.pid), data], { detached: true, stdio: "ignore", cwd: "/" }).unref();
process.on("exit", () => { try { rmSync(data, { recursive: true, force: true }); } catch {} });
