import { cleanEnv } from "./lib/clean-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { reap, startWatcher } from "./lib/reaper.mjs";
import { createServer } from "node:net";
const repo = fileURLToPath(new URL("../", import.meta.url));
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
test(
  "packed npm CLI starts and stops the board",
  { timeout: 300000 },
  async () => {
    const temp = mkdtempSync(path.join(tmpdir(), "apetown-"));
    const home = path.join(temp, "home with spaces");
    mkdirSync(home);
    const server = createServer();
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "localhost", resolve);
    });
    const port = server.address().port;
    await new Promise((resolve) => server.close(resolve));
    // The board is detached from this test: a reaper outside the test's process tree stops it if the runner is killed.
    startWatcher(process.pid, temp, port);
    const env = {
      ...cleanEnv(),
      HOME: home,
      USERPROFILE: home,
      RAY_BOARD_PORT: String(port),
      RAY_NO_BROWSER: "1",
      RAY_TEST_NO_USER_PATH: "1",
      RAY_RESTORE_MANUAL: "1",
      npm_config_cache: path.join(temp, "cache"),
      npm_config_offline: "true",
      npm_config_audit: "false",
      npm_config_fund: "false",
    };
    delete env.RAYS_ROOT;
    delete env.BUN_INSTALL;
    function run(args, cwd = temp, check = true) {
      // Windows cmd quoting is needed for the tarball path.
      const win = process.platform === "win32";
      const result = spawnSync(npm, win ? args.map((a) => `"${a}"`) : args, {
        cwd,
        env,
        encoding: "utf8",
        timeout: 240000,
        shell: win,
      });
      if (check)
        assert.equal(
          result.status,
          0,
          `${npm} ${args.join(" ")}: ${result.error || ""}\n${result.stdout}\n${result.stderr}`,
        );
      return result;
    }
    let tgz;
    try {
      const packed = run(
        ["pack", "--json", "--ignore-scripts", "--pack-destination", temp],
        repo,
      );
      tgz = path.join(temp, JSON.parse(packed.stdout)[0].filename);
      const cli = (...args) =>
        run(["exec", "--yes", "--package", tgz, "--", "apetown", ...args]);
      const start = cli("--no-open");
      console.log(start.stdout);
      const base = `http://localhost:${port}`;
      assert.ok(start.stdout.includes(`${base}/board`));
      const response = await fetch(`${base}/board`, {
        signal: AbortSignal.timeout(5000),
      });
      assert.equal(response.status, 200);
      assert.match(await response.text(), /id="list"/);
      console.log("PASS board answered HTTP 200");
      const stop = cli("stop");
      console.log(stop.stdout);
      await assert.rejects(
        fetch(`${base}/health`, { signal: AbortSignal.timeout(2000) }),
      );
      console.log("PASS board stopped");
    } finally {
      if (tgz) {
        const cleanup = run(
          [
            "exec",
            "--yes",
            "--package",
            tgz,
            "--",
            "apetown",
            "uninstall",
            "--purge",
          ],
          temp,
          false,
        );
        if (cleanup.status !== 0) console.error("Cleanup:", cleanup.stderr);
      }
      const left = await reap(temp, port);
      rmSync(temp, { recursive: true, force: true });
      assert.deepEqual(
        { left: left.left, open: left.open },
        { left: [], open: false },
        "the run left processes behind",
      );
    }
  },
);
