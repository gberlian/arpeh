import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { handOver } from "./hand-over.ts";

test.skipIf(process.platform === "win32")(
  "a reply starts outside the process tree of the board and without the marks of bgrun",
  async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "hand-over-")),
      out = path.join(dir, "names");
    const { pid, outlives } = handOver(
      [
        process.execPath,
        "-e",
        "require(`fs`).writeFileSync(process.env.OUT, Object.keys(process.env).join(` `) + ` end`); setTimeout(() => {}, 20000)",
      ],
      {
        env: {
          ...process.env,
          OUT: out,
          BGR_RUN_ID: "one",
          BGR_PROCESS_NAME: "board",
        },
        cwd: dir,
      },
    );
    try {
      expect(outlives === true).toBe(process.platform === "darwin");
      const read = () => (existsSync(out) ? readFileSync(out, "utf8") : "");
      for (let i = 0; i < 200 && !read().endsWith(" end"); i++)
        await Bun.sleep(50);
      const names = read().split(" ");
      expect(names).toContain("OUT");
      expect(names.filter((name) => name.startsWith("BGR_"))).toEqual([]);
      const [parent, group] = Bun.spawnSync([
        "ps",
        "-o",
        "ppid=,pgid=",
        "-p",
        String(pid),
      ])
        .stdout.toString()
        .trim()
        .split(/ +/)
        .map(Number);
      expect(parent).not.toBe(process.pid);
      expect(group).toBe(pid);
    } finally {
      process.kill(pid, "SIGKILL");
      rmSync(dir, { recursive: true, force: true });
    }
  },
  20_000,
);
