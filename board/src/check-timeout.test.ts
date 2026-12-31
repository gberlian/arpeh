import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { runCollect } from "./run-collect.ts";

test(
  "a timed out result check also ends a detached child which holds its pipes",
  { skip: process.platform === "win32" },
  async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "detached-check-"));
    try {
      const script = `const p = require('node:child_process').spawn('sleep', ['20'], {detached:true, stdio:'inherit'}); require('node:fs').writeFileSync('pid',String(p.pid)); setInterval(()=>{},1000);`;
      const result = await runCollect(
        [process.execPath, "-e", script],
        dir,
        1200,
        512,
      );
      assert.equal(result.timedOut, true);
      const pid = Number(readFileSync(path.join(dir, "pid"), "utf8"));
      assert.ok(pid > 1);
      assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
