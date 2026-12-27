// Owner 27 Dec: one heavy command took the server's board and every running reply down, twice. Real programs, small limits.
import { afterAll, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { runBoardValidation } from "../board-tasks.ts";
import {
  commandLimits,
  endCommands,
  groupLeft,
  openCommandsNote,
  sweepCommands,
  system,
} from "./command-guard.ts";
import { Confined, executeTool } from "./tool-execution.ts";

const guarded = test.skipIf(process.platform === "win32");
const dir = realpathSync(mkdtempSync(path.join(tmpdir(), "arpeh-guard-")));
const KEYS = [
  "APETOWN_HOME",
  "APETOWN_COMMAND_MEMORY_MB",
  "APETOWN_COMMANDS_MEMORY_MB",
];
const before = KEYS.map((key) => process.env[key]);
const set = (...values: (string | undefined)[]) =>
  KEYS.forEach((key, i) => {
    const value = values[i];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  });
const limits = (one: number, together: number) =>
  set(dir, String(one), String(together));
afterAll(() => {
  set(...before);
  rmSync(dir, { recursive: true, force: true });
});

const bun = process.execPath;
const script = (name: string, text: string) => {
  writeFileSync(path.join(dir, name), text);
  return path.join(dir, name);
};
const program = (name: string, text: string) =>
  `'${bun}' '${script(name, text)}'`;
const hog = program(
  "hog.js",
  "const x = []; setInterval(() => x.push(Buffer.alloc(5e6, 1)), 5);",
);
const hold = program(
  "hold.js",
  `const x = Buffer.alloc(120e6, 1); setTimeout(() => console.log('held', x.length), 4000);`,
);
// Ignores a polite stop.
const stay = program(
  "stay.js",
  `process.on('SIGTERM', () => {}); setInterval(() => {}, 1000);`,
);
// Starts it outside the command's process group and ends.
const away = program(
  "away.js",
  `const c = require('node:child_process').spawn(process.execPath, [__dirname + '/stay.js'], { detached: true, stdio: 'ignore' }); c.unref(); console.log(c.pid);`,
);
const quiet = " >/dev/null 2>&1 ";
const run = async (
  command: string,
  more = {},
  onOutput?: (s: string) => void,
) =>
  (
    await executeTool(
      new Confined(dir, "x", undefined, [dir]),
      { id: "r", name: "run", args: { command, ...more } } as never,
      undefined,
      onOutput,
    )
  ).content;
/** A reply of its own process, as the board starts them. */
const reply = script(
  "reply.ts",
  `const [code, dir, turn, command] = process.argv.slice(2);
const { commandsBelongTo } = await import(code + '/command-guard.ts');
const { Confined, executeTool } = await import(code + '/tool-execution.ts');
commandsBelongTo(turn);
const r = await executeTool(new Confined(dir, 'x', undefined, [dir]), { id: 'r', name: 'run', args: { command, description: 'Run the whole suite' } });
console.log(r.content);
process.exit(0);`,
);
const startReply = (turn: string, command: string) =>
  Bun.spawn([bun, reply, import.meta.dir, dir, turn, command], {
    env: { ...process.env },
    stdout: "pipe",
    stderr: "inherit",
  });
const alive = (pid: number) => system().programs().has(pid);
const records = (): any[] => {
  try {
    return readdirSync(path.join(dir, "commands"))
      .filter((name) => name.endsWith(".json"))
      .map((name) =>
        JSON.parse(readFileSync(path.join(dir, "commands", name), "utf8")),
      );
  } catch {
    return [];
  }
};
async function until(ok: () => boolean, what: string) {
  for (let i = 0; i < 300; i++) {
    if (ok()) return;
    await Bun.sleep(50);
  }
  throw Error("waited in vain for " + what);
}
const numbers = (text: string) =>
  (text.match(/[0-9]+/g) ?? []).map(Number).filter((n) => n > 100);

guarded(
  "a command that uses too much memory is stopped alone",
  async () => {
    limits(250, 4000);
    const [large, other] = await Promise.all([
      run(hog),
      run("sleep 3; echo the other one finished"),
    ]);
    expect(large).toStartWith("exit 137");
    expect(large).toContain("the command ran out of memory");
    expect(large).toContain("one command may use 250 MB here");
    expect(other).toStartWith("exit 0");
    expect(other).toContain("the other one finished");
    expect(await run("echo next")).toContain("next");
    expect(records()).toEqual([]);
  },
  60_000,
);

guarded(
  "the commands of all replies share one limit and the largest gives way",
  async () => {
    limits(3000, 450);
    const other = startReply("sharing", hold);
    await until(() => records().some((r) => r.used > 100), "the other reply");
    const large = await run(hog);
    expect(large).toStartWith("exit 137");
    expect(large).toContain("of the 450 MB they share here");
    expect(await new Response(other.stdout).text()).toContain("held 120000000");
  },
  60_000,
);

guarded(
  "a build waits until the one that runs leaves enough memory",
  async () => {
    limits(900, 1000);
    const build = { timeout_seconds: 90, reason: "bun test" };
    const said: string[] = [];
    const first = run(hold, build).then((text) => ({ text, at: Date.now() }));
    await Bun.sleep(600);
    const second = await run("echo second", build, (text) => said.push(text));
    expect((await first).text).toContain("held");
    expect(said.join("")).toContain("Waiting for memory");
    expect(second).toContain("It started after");
    expect(second).toStartWith("exit 0");
  },
  60_000,
);

guarded(
  "what a command leaves running is named and ends with the reply, a service goes on",
  async () => {
    limits(900, 4000);
    const left = await run(`${stay}${quiet}& echo $!; ${away}`);
    const mine = numbers(left.split("Still running")[0]!.split(" s")[1]!);
    expect(mine.length).toBe(2);
    for (const pid of mine) expect(left).toContain(`(PID ${pid})`);
    const service = numbers(
      (await run(`BGR_RUN_ID=other ${away}`)).split(" s")[1]!,
    );
    const release = numbers(
      (await run(`ARPEH_RELEASE=other ${away}`)).split(" s")[1]!,
    );
    try {
      expect(mine.every(alive)).toBe(true);
      await endCommands();
      expect(mine.filter(alive)).toEqual([]);
      expect([service, release].map((l) => l.map(alive))).toEqual([
        [true],
        [true],
      ]);
      expect(records()).toEqual([]);
    } finally {
      for (const pid of [...mine, ...service, ...release])
        if (alive(pid)) process.kill(pid, "SIGKILL");
    }
  },
  60_000,
);

guarded(
  "a reply whose process is killed leaves nothing, and the next one knows what was open",
  async () => {
    limits(900, 4000);
    const pids = path.join(dir, "pids");
    writeFileSync(pids, "");
    const child = startReply(
      "cut-off",
      `${stay}${quiet}& echo $! >'${pids}'; ${away} >>'${pids}'; ${stay}${quiet}`,
    );
    const mine = () => records().find((r) => r.turn === "cut-off")?.known ?? [];
    await until(
      () =>
        mine().length >= 4 && numbers(readFileSync(pids, "utf8")).length >= 2,
      "its programs",
    );
    const open = [
      ...mine().map(([pid]: [number]) => pid),
      ...numbers(readFileSync(pids, "utf8")),
    ];
    child.kill("SIGKILL");
    await child.exited;
    expect(open.some(alive)).toBe(true);
    await sweepCommands();
    expect(open.filter(alive)).toEqual([]);
    expect(openCommandsNote("cut-off")).toContain("- Run the whole suite (");
    expect(openCommandsNote("another")).toBe("");
  },
  60_000,
);

guarded(
  "a requirement check leaves nothing running and says when it ran out of memory",
  async () => {
    limits(250, 4000);
    const passed = await runBoardValidation(
      `${stay}${quiet}& echo $!; ${away}`,
      dir,
    );
    expect(passed.exit).toBe(0);
    expect(numbers(passed.output).length).toBe(2);
    expect(numbers(passed.output).filter(alive)).toEqual([]);
    const large = await runBoardValidation(hog, dir);
    expect(large.exit).toBe(2);
    expect(large.output).toContain("The check ran out of memory");
  },
  60_000,
);

guarded(
  "a service is known from the list of bgrun, and without an answer nothing is ended",
  async () => {
    limits(900, 4000);
    const bin = path.join(dir, "bin"),
      list = path.join(dir, "services.json"),
      old = process.env.PATH;
    mkdirSync(bin, { recursive: true });
    writeFileSync(
      path.join(bin, "bgrun"),
      ["#!/bin/sh", `cat '${list}'`, ""].join(String.fromCharCode(10)),
    );
    chmodSync(path.join(bin, "bgrun"), 0o755);
    writeFileSync(list, "[]");
    process.env.PATH = bin + ":" + old;
    let pids: number[] = [];
    try {
      const said = await run(
        `${stay}${quiet}& echo $!; ${stay}${quiet}& echo $!`,
      );
      pids = numbers(said.split("Still running")[0]!.split(" s")[1]!);
      expect(pids.length).toBe(2);
      rmSync(list);
      await endCommands();
      expect(pids.map(alive)).toEqual([true, true]);
      writeFileSync(list, JSON.stringify([{ name: "service", pid: pids[0] }]));
      // The board tries again by itself.
      await sweepCommands();
      expect(pids.map(alive)).toEqual([true, false]);
    } finally {
      process.env.PATH = old;
      for (const pid of pids) if (alive(pid)) process.kill(pid, "SIGKILL");
    }
  },
  60_000,
);

guarded(
  "without limits set, one command may use four fifths of what all share",
  () => {
    set(dir);
    const { one, together } = commandLimits();
    expect(together).toBeGreaterThan(500);
    expect(Math.abs(one - together * 0.8)).toBeLessThan(2);
  },
);

test("the limit of the board's service counts, with files Linux can drop as free", () => {
  const group = path.join(dir, "group");
  mkdirSync(group, { recursive: true });
  const put = (name: string, text: string) =>
    writeFileSync(path.join(group, name), text + String.fromCharCode(10));
  const MB = 1048576;
  put("memory.max", "max");
  put("memory.current", String(1400 * MB));
  expect(groupLeft(group, 500)).toBeUndefined();
  put("memory.max", String(2200 * MB));
  put(
    "memory.stat",
    [
      `file ${800 * MB}`,
      `shmem ${200 * MB}`,
      `inactive_file ${250 * MB}`,
      `active_file ${350 * MB}`,
      `slab_reclaimable ${20 * MB}`,
    ].join(String.fromCharCode(10)),
  );
  put("memory.swap.max", String(256 * MB));
  put("memory.swap.current", String(156 * MB));
  expect(groupLeft(group, 500)).toBe(1520);
  expect(groupLeft(group, 40)).toBe(1460);
  put("memory.swap.current", String(256 * MB));
  expect(groupLeft(group, 500)).toBe(1420);
});

// A real limit like the one on the server's service, on a disposable Linux machine only.
test.skipIf(
  process.platform !== "linux" ||
    !process.env.CI ||
    spawnSync("sudo", ["-n", "systemd-run", "--version"]).status !== 0,
)(
  "close to the limit of the board's service the large command goes and the reply goes on",
  async () => {
    set(dir);
    const slow = program(
      "slow.js",
      "const x = []; setInterval(() => x.push(Buffer.alloc(5e6, 1)), 50);",
    );
    // Holds what a board with several replies uses, then runs each command beside another one.
    const service = script(
      "service.ts",
      `const [code, dir, ...commands] = process.argv.slice(2);
const { commandLimits } = await import(code + '/command-guard.ts');
const { Confined, executeTool } = await import(code + '/tool-execution.ts');
const own = Buffer.alloc(750e6, 1);
const run = async (command) => (await executeTool(new Confined(dir, 'x', undefined, [dir]), { id: 'r', name: 'run', args: { command } })).content;
const said = [];
for (const command of commands)
  said.push(await Promise.all([run(command), run('sleep 5; echo the other one finished')]));
console.log(JSON.stringify({ limits: commandLimits(), said, own: own.length }));
process.exit(0);`,
    );
    const child = Bun.spawn(
      [
        ...["sudo", "-n", "systemd-run", "--scope", "--quiet"],
        `--uid=${process.getuid!()}`,
        `--gid=${process.getgid!()}`,
        ...["-p", "MemoryMax=1200M", "-p", "MemorySwapMax=0"],
        ...["-p", "OOMPolicy=continue", "env", `HOME=${dir}`],
        ...[`PATH=${process.env.PATH}`, `APETOWN_HOME=${dir}`],
        ...[bun, service, import.meta.dir, dir, slow, hog],
      ],
      { stdout: "pipe", stderr: "inherit" },
    );
    const text = await new Response(child.stdout).text();
    console.log("In a service limited to 1,200 MB: " + text);
    expect(await child.exited).toBe(0);
    const { limits: chosen, said } = JSON.parse(text);
    expect(chosen).toEqual({ one: 400, together: 500 });
    // Under its own limit of 400 MB, but the service had no room left.
    expect(said[0][0]).toContain("left for the board and all commands");
    // Grows faster than it can be measured: the board or the kernel ends it, never the reply.
    expect(said[1][0]).toContain("the command ran out of memory");
    for (const [, other] of said)
      expect(other).toContain("the other one finished");
  },
  120_000,
);

test.skipIf(process.platform !== "darwin" || !!process.env.CI)(
  "an app the agent opens on the Mac stays open",
  async () => {
    limits(900, 4000);
    const app = path.join(dir, "Probe.app"),
      bin = path.join(app, "Contents", "MacOS"),
      pidFile = path.join(dir, "app.pid");
    mkdirSync(bin, { recursive: true });
    writeFileSync(
      path.join(app, "Contents", "Info.plist"),
      `<?xml version='1.0' encoding='UTF-8'?><plist version='1.0'><dict><key>CFBundleExecutable</key><string>probe</string><key>CFBundleIdentifier</key><string>xyz.arpeh.guardprobe</string><key>CFBundlePackageType</key><string>APPL</string><key>LSUIElement</key><true/></dict></plist>`,
    );
    writeFileSync(
      path.join(bin, "probe"),
      ["#!/bin/sh", `echo $$ >'${pidFile}'`, "exec " + stay, ""].join(
        String.fromCharCode(10),
      ),
    );
    chmodSync(path.join(bin, "probe"), 0o755);
    const said = await run(`open -g -j -n '${app}'; sleep 2`);
    await until(() => existsSync(pidFile), "the app");
    const pid = Number(readFileSync(pidFile, "utf8"));
    try {
      expect(said).not.toContain("Still running");
      await endCommands();
      expect(alive(pid)).toBe(true);
    } finally {
      if (alive(pid)) process.kill(pid, "SIGKILL");
    }
  },
  60_000,
);
