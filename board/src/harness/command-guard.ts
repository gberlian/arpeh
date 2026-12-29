/** Owner 27 Dec: the server ran out of memory twice in two days, and each time one heavy command took the board and every
 * running reply down. Every command an agent or a check runs is watched here together with all programs it started: real
 * memory is counted, the command that is too large is stopped alone, and what a command leaves running ends with its
 * reply. Each reply is a process of its own, so they share what their commands use through small files. */
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { homedir, totalmem, uptime } from "node:os";
import path from "node:path";
import { installDir } from "../config.ts";
import { COMPUTER } from "./awake.ts";
import { spawnAsync } from "./tasks.ts";

const MB = 1048576,
  NUL = String.fromCharCode(0),
  NL = String.fromCharCode(10);
/** Every program a command starts inherits this mark, so it is known even after it left the command's process group. */
export const COMMAND_MARK = "ARPEH_COMMAND";
/** Each board release has its own value: one that a command starts goes on after the reply. */
export const RELEASE_MARK = "ARPEH_RELEASE";
const FIRST_TICK_MS = 60,
  TICK_MS = 250,
  IDLE_MS = 1000;
/** What a build or test is expected to need until it has shown it: one Chrome test peaked at 819 MB (27 Dec). */
const EXPECTED_MB = 800,
  SETTLING_MS = 30_000,
  MAX_WAIT_MS = 600_000;
/** With less than this left on a Linux computer the kernel is about to choose a program itself. */
const LOW_MB = 250;
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

export type Program = {
  pid: number;
  parent: number;
  group: number;
  /** When it started, in the system's own unit: with the pid it names one program for good. */
  started: number;
  name: string;
  rss?: number;
};
type System = {
  programs(): Map<number, Program>;
  /** Real memory in MB, swapped and compressed memory included, reserved addresses not. */
  memory(list: Program[]): number;
  /** Arguments and environment, each after a NUL; a Mac hides the environment of its own programs. */
  environment(pid: number): string;
};

const linux: System = {
  programs() {
    const rows = new Map<number, Program>();
    for (const entry of readdirSync("/proc")) {
      const pid = Number(entry);
      if (!pid) continue;
      try {
        const line = readFileSync("/proc/" + pid + "/stat", "latin1");
        const close = line.lastIndexOf(")"),
          rest = line.slice(close + 2).split(" ");
        if (rest[0] === "Z" || rest[0] === "X") continue;
        rows.set(pid, {
          pid,
          parent: Number(rest[1]),
          group: Number(rest[2]),
          started: Number(rest[19]),
          name: line.slice(line.indexOf("(") + 1, close),
        });
      } catch {}
    }
    return rows;
  },
  memory(list) {
    let own = 0,
      shared = 0;
    for (const { pid } of list)
      try {
        const text = readFileSync("/proc/" + pid + "/status", "latin1");
        const kb = (name: string) =>
          Number(new RegExp(name + ":[^0-9]*([0-9]+)").exec(text)?.[1] ?? 0);
        own += kb("RssAnon") + kb("VmSwap");
        shared = Math.max(shared, kb("RssShmem"));
      } catch {}
    return (own + shared) / 1024;
  },
  environment(pid) {
    try {
      return (
        NUL +
        ["cmdline", "environ"]
          .map((file) => readFileSync("/proc/" + pid + "/" + file, "latin1"))
          .join("")
      );
    } catch {
      return "";
    }
  },
};

/** On a Mac the system's own calls answer in about a millisecond; ps takes 25 and cannot see compressed memory. */
function mac(): System | undefined {
  if (process.platform !== "darwin" || !process.versions.bun) return;
  try {
    const { dlopen } = createRequire(import.meta.url)(
      "bun:ffi",
    ) as typeof import("bun:ffi");
    const { symbols: c } = dlopen("/usr/lib/libSystem.B.dylib", {
      proc_listallpids: { args: ["ptr", "i32"], returns: "i32" },
      proc_pidinfo: {
        args: ["i32", "i32", "u64", "ptr", "i32"],
        returns: "i32",
      },
      proc_pid_rusage: { args: ["i32", "i32", "ptr"], returns: "i32" },
      sysctl: {
        args: ["ptr", "u32", "ptr", "ptr", "ptr", "u64"],
        returns: "i32",
      },
    });
    const pids = new Int32Array(16384),
      info = new Uint8Array(136),
      fields = new DataView(info.buffer),
      usage = new Uint8Array(512),
      used = new DataView(usage.buffer),
      area = new Uint8Array(MB);
    const text = (from: number, length: number) =>
      Buffer.from(info.buffer, from, length).toString("utf8").split(NUL)[0]!;
    return {
      programs() {
        const rows = new Map<number, Program>();
        const count = c.proc_listallpids(pids, pids.byteLength);
        for (let i = 0; i < count; i++) {
          const pid = pids[i]!;
          // 3 asks for the basic facts of a program; 5 is one that ended and waits to be collected.
          if (pid <= 0 || c.proc_pidinfo(pid, 3, 0, info, 136) !== 136)
            continue;
          if (fields.getUint32(4, true) === 5) continue;
          rows.set(pid, {
            pid,
            parent: fields.getUint32(16, true),
            group: fields.getUint32(100, true),
            started:
              Number(fields.getBigUint64(120, true)) * 1e6 +
              Number(fields.getBigUint64(128, true)),
            name: text(64, 32) || text(48, 16),
          });
        }
        return rows;
      },
      memory(list) {
        let bytes = 0;
        for (const { pid } of list)
          if (c.proc_pid_rusage(pid, 0, usage) === 0)
            bytes += Number(used.getBigUint64(72, true));
        return bytes / MB;
      },
      environment(pid) {
        const size = new BigUint64Array([BigInt(area.length)]);
        if (
          c.sysctl(new Int32Array([1, 49, pid]), 3, area, size, null, 0) !== 0
        )
          return "";
        return Buffer.from(
          area.buffer,
          4,
          Math.max(0, Number(size[0]) - 4),
        ).toString("latin1");
      },
    };
  } catch {
    return;
  }
}

const viaPs: System = {
  programs() {
    const rows = new Map<number, Program>();
    const out = spawnSync(
      "ps",
      ["-A", "-o", "pid=,ppid=,pgid=,rss=,lstart=,comm="],
      {
        encoding: "utf8",
        env: { ...process.env, LC_ALL: "C" },
        maxBuffer: 16 * MB,
      },
    ).stdout;
    for (const line of (out ?? "").split(NL)) {
      const f = line.trim().split(/ +/);
      if (f.length < 10) continue;
      const pid = Number(f[0]);
      rows.set(pid, {
        pid,
        parent: Number(f[1]),
        group: Number(f[2]),
        rss: Number(f[3]) / 1024,
        started: Date.parse([f[5], f[6], f[8], f[7]].join(" ")),
        name: path.basename(f.slice(9).join(" ")),
      });
    }
    return rows;
  },
  memory: (list) => list.reduce((sum, p) => sum + (p.rss ?? 0), 0),
  environment: () => "",
};
let chosen: System | undefined;
export const system = () =>
  (chosen ??= process.platform === "linux" ? linux : (mac() ?? viaPs));

/** The control groups this process is in, its own first (Linux). */
function controlGroups(): string[] {
  if (process.platform !== "linux") return [];
  try {
    const line = readFileSync("/proc/self/cgroup", "utf8")
      .split(NL)
      .find((l) => l.startsWith("0::"));
    const parts = (line ?? "0::/").slice(3).split("/").filter(Boolean);
    return Array.from({ length: parts.length + 1 }, (_, i) =>
      path.join("/sys/fs/cgroup", ...parts.slice(0, parts.length - i)),
    );
  } catch {
    return [];
  }
}
const numberIn = (file: string, pattern?: RegExp) => {
  try {
    const text = readFileSync(file, "utf8");
    const n = Number(pattern ? pattern.exec(text)?.[1] : text);
    return Number.isFinite(n) ? n : undefined;
  } catch {
    return undefined;
  }
};
/** Programs of this service the kernel ended because memory ran out. */
export const systemKills = () => {
  const own = controlGroups()[0];
  return own
    ? (numberIn(path.join(own, "memory.events"), /oom_kill ([0-9]+)/) ?? 0)
    : 0;
};
/** What a control group with a memory limit may still take, in MB. Files on the disk that Linux can drop count as free;
 * files held in memory (/tmp on many servers) do not. */
export function groupLeft(dir: string, swapFree = 0): number | undefined {
  const cap = numberIn(path.join(dir, "memory.max")),
    used = numberIn(path.join(dir, "memory.current"));
  if (!cap || used === undefined) return undefined;
  let stat = "";
  try {
    stat = readFileSync(path.join(dir, "memory.stat"), "utf8");
  } catch {}
  const droppable = ["active_file", "inactive_file", "slab_reclaimable"].reduce(
    (sum, name) =>
      sum +
      Number(new RegExp("^" + name + " ([0-9]+)", "m").exec(stat)?.[1] ?? 0),
    0,
  );
  const swap =
    (numberIn(path.join(dir, "memory.swap.max")) ?? Infinity) -
    (numberIn(path.join(dir, "memory.swap.current")) ?? 0);
  return Math.max(
    0,
    (cap - used + droppable + Math.min(Math.max(0, swap), swapFree * MB)) / MB,
  );
}
/** What is left for the board and its commands: of the computer, or of the limit on the board's service if that is less. */
export const memoryLeft = () => {
  if (process.platform !== "linux") return undefined;
  const free = numberIn("/proc/meminfo", /MemAvailable:[^0-9]*([0-9]+)/),
    swap = (numberIn("/proc/meminfo", /SwapFree:[^0-9]*([0-9]+)/) ?? 0) / 1024;
  const left = controlGroups().flatMap((dir) => groupLeft(dir, swap) ?? []);
  if (free !== undefined) left.push(free / 1024 + swap);
  return left.length ? Math.min(...left) : undefined;
};

/** What commands may use, in MB. Where the system caps the board (the server's service does), everything but 700 MB for the
 * board and its replies; elsewhere half of the computer. One command may take four fifths of what all share. */
export function commandLimits(): { one: number; together: number } {
  const total = totalmem() / MB;
  const cap = Math.min(
    ...controlGroups().flatMap((dir) => {
      const n = numberIn(path.join(dir, "memory.max"));
      return n ? [n / MB] : [];
    }),
    total,
  );
  const together =
    Number(process.env.APETOWN_COMMANDS_MEMORY_MB) ||
    (cap < total ? Math.max(cap * 0.4, cap - 700) : total / 2);
  const one = Number(process.env.APETOWN_COMMAND_MEMORY_MB) || together * 0.8;
  return { one: Math.round(one), together: Math.round(together) };
}

export type Stopped = {
  why: "one" | "together" | "computer" | "system";
  used: number;
  limit: number;
  total?: number;
};
const mb = (n: number) => Math.round(n).toLocaleString("en") + " MB";
export function memoryCause(s: Stopped): string {
  return (
    "ran out of memory: " +
    (s.why === "one"
      ? `with the programs it started it used ${mb(s.used)}, and one command may use ${mb(s.limit)} here.`
      : s.why === "together"
        ? `the commands of all agents together used ${mb(s.total ?? 0)} of the ${mb(s.limit)} they share here, and this one was the largest with ${mb(s.used)}.`
        : s.why === "computer"
          ? `the ${COMPUTER} had only ${mb(s.total ?? 0)} left for the board and all commands, and this command was the largest with ${mb(s.used)}.`
          : `the system ended one of its programs. It had used up to ${mb(s.used)}; one command may use ${mb(s.limit)} here.`)
  );
}
/** What the agent reads when its command was stopped, so that it splits the work instead of trying the same again. */
export const memoryReport = (s: Stopped) =>
  "the command " +
  memoryCause(s) +
  " Only this command was stopped; the board and the other replies go on. Do not run it again unchanged: split it, for example into fewer test files at once or less work side by side. Say in your reply, in plain words, that this command ran out of memory.";

type Facts = {
  id: string;
  turn?: string;
  title?: string;
  at: string;
  root: number;
  started: number;
  heavy: boolean;
  open: boolean;
  used: number;
  peak: number;
  /** The bgrun service this command was started from, when the board itself is one: its own mark is no other service. */
  service: (string | undefined)[];
};
type Saved = Facts & {
  owner: number;
  ownerStarted: number;
  known: [number, number][];
  left?: number;
  ended?: true;
};
type Watched = Facts & {
  known: Map<number, number>;
  /** Services of bgrun, releases and apps opened on the Mac, with their own programs: they go on. */
  spared: Map<number, number>;
  checked: Set<string>;
  stop?: (error: Error) => void;
  stopped?: Stopped;
  savedAt: number;
  savedUse: number;
  askAt: number;
  askEvery: number;
  /** Is to end as soon as bgrun says which programs are its services. */
  closing?: boolean;
};
const SERVICE_KEYS = ["BGR_RUN_ID", "BGR_PROCESS_NAME", RELEASE_MARK];
const watched = new Map<string, Watched>();
let notes: string[] = [];
let turnId: string | undefined, ownStart: number | undefined;
/** The reply this process writes; its commands are recorded under it. */
export const commandsBelongTo = (turn: string) => void (turnId = turn);
const folder = () => path.join(installDir(), "commands");
const recordFile = (id: string) => path.join(folder(), id + ".json");
function saved(): Saved[] {
  let names: string[];
  try {
    names = readdirSync(folder());
  } catch {
    return [];
  }
  return names
    .filter((name) => name.endsWith(".json"))
    .flatMap((name) => {
      try {
        return [
          JSON.parse(readFileSync(path.join(folder(), name), "utf8")) as Saved,
        ];
      } catch {
        return [];
      }
    });
}
function write(record: Saved) {
  try {
    mkdirSync(folder(), { recursive: true });
    const tmp = path.join(folder(), "." + record.id + "." + process.pid);
    writeFileSync(tmp, JSON.stringify(record), { mode: 0o600 });
    renameSync(tmp, recordFile(record.id));
  } catch {}
}
function keep(c: Watched, now = false) {
  if (
    !now &&
    Math.abs(c.used - c.savedUse) < 32 &&
    Date.now() - c.savedAt < 2000
  )
    return;
  c.savedAt = Date.now();
  c.savedUse = c.used;
  const {
    spared,
    checked,
    stop,
    stopped,
    savedAt,
    savedUse,
    askAt,
    askEvery,
    closing,
    ...facts
  } = c;
  write({
    ...facts,
    known: [...c.known],
    owner: process.pid,
    ownerStarted: (ownStart ??=
      system().programs().get(process.pid)?.started ?? 0),
    left: memoryLeft(),
  });
}
function forget(c: { id: string }) {
  watched.delete(c.id);
  rmSync(recordFile(c.id), { force: true });
}

function valueIn(environment: string, key: string): string | undefined {
  const at = environment.indexOf(NUL + key + "=");
  if (at < 0) return undefined;
  const from = at + key.length + 2,
    to = environment.indexOf(NUL, from);
  return environment.slice(from, to < 0 ? undefined : to);
}
/** managed: a service of bgrun or a release, which go on. marked: carries this command's mark. hidden: its environment
 * cannot be read. */
function kindOf(
  p: Program,
  c: Watched,
): "managed" | "marked" | "plain" | "hidden" {
  const env = system().environment(p.pid);
  for (const [i, key] of SERVICE_KEYS.entries()) {
    const value = valueIn(env, key);
    if (value !== undefined && value !== c.service[i]) return "managed";
  }
  // The crash watchers of an older bgrun carry no mark and are not in its list.
  if (
    ["--_watch-process", "--_guard"].some((flag) =>
      env.includes(NUL + flag + NUL),
    )
  )
    return "managed";
  if (env.includes(c.id)) return "marked";
  return valueIn(env, "PATH") === undefined ? "hidden" : "plain";
}
/** The programs of a command that run now: its process group, children of what is known, and (deep) whatever carries its
 * mark. Never by name: other workspaces run the same programs. */
function find(
  c: Watched,
  rows: Map<number, Program>,
  deep: boolean,
): Program[] {
  const same = (map: Map<number, number>, p?: Program) =>
    !!p && map.get(p.pid) === p.started;
  for (const map of [c.known, c.spared])
    for (const pid of [...map.keys()])
      if (!same(map, rows.get(pid))) map.delete(pid);
  const young = [...rows.values()]
    .filter((p) => p.started >= c.started && p.pid !== process.pid)
    .sort((a, b) => a.started - b.started || a.pid - b.pid);
  const aside = new Set(
      [...c.spared.keys()].map((pid) => rows.get(pid)!.group),
    ),
    groups = new Set<number>(c.open ? [c.root] : []);
  aside.delete(c.root);
  // Seen between its start and its own program, a service still looked like the command that started it.
  for (const p of young) {
    if (p.pid === c.root) continue;
    if (
      aside.has(p.group) ||
      same(c.spared, rows.get(p.parent)) ||
      (same(c.known, p) && kindOf(p, c) === "managed")
    ) {
      c.spared.set(p.pid, p.started);
      c.known.delete(p.pid);
      if (p.group !== c.root) aside.add(p.group);
    }
  }
  for (const pid of c.known.keys()) groups.add(rows.get(pid)!.group);
  for (let grew = true; grew;) {
    grew = false;
    for (const p of young) {
      if (same(c.known, p) || same(c.spared, p)) continue;
      const near =
        (p.pid === c.root && p.started === c.started) ||
        groups.has(p.group) ||
        same(c.known, rows.get(p.parent));
      const key = p.pid + ":" + p.started;
      if (!near && (!deep || c.checked.has(key))) continue;
      const kind = kindOf(p, c);
      if (!near) {
        c.checked.add(key);
        // A shell in a terminal window belongs to its login, which another account runs.
        if (kind !== "marked" || (p.parent > 1 && !rows.has(p.parent)))
          continue;
      }
      if (kind === "managed") {
        if (p.pid !== c.root) c.spared.set(p.pid, p.started);
        continue;
      }
      c.known.set(p.pid, p.started);
      groups.add(p.group);
      grew = true;
    }
  }
  return young.filter((p) => same(c.known, p));
}

/** Where bgrun may be: an agent's command has a fuller PATH than the board. */
const places = () => [
  ...(process.env.PATH ?? "").split(":").filter(Boolean),
  path.join(homedir(), ".bun/bin"),
  "/opt/homebrew/bin",
  "/usr/local/bin",
];
/** None for an isolated board: no service outside is visible to it, so none can be ended by mistake. */
const bgrunProgram = () =>
  (process.env.BGRUN_CONTROL ? [] : places())
    .map((dir) => path.join(dir, "bgrun"))
    .find((file) => existsSync(file));
const bgrunEnv = () => ({ ...process.env, PATH: places().join(":") });
/** bgrun's list of services and the Mac's list of opened apps, as program numbers. */
function servicesIn(list?: string, apps?: string): Set<number> | undefined {
  const pids = new Set<number>();
  if (list !== undefined)
    try {
      for (const service of JSON.parse(list) as { pid?: number }[])
        pids.add(Number(service.pid));
    } catch {
      return undefined;
    }
  for (const line of (apps ?? "").split(NL)) {
    const [pid, , label] = line.split(String.fromCharCode(9));
    if (label?.startsWith("application.") && Number(pid)) pids.add(Number(pid));
  }
  return pids;
}
/** Nothing when bgrun gives no answer: then nothing is ended until it does. An older bgrun starts a service in the
 * command's own process group and without a mark. */
async function services(): Promise<Set<number> | undefined> {
  const program = bgrunProgram();
  for (let i = 0; i < 3; i++) {
    if (i) await sleep(300);
    const [list, apps] = await Promise.all([
      program
        ? spawnAsync(program, ["--json"], { env: bgrunEnv(), timeout: 8000 })
        : undefined,
      process.platform === "darwin"
        ? spawnAsync("/bin/launchctl", ["list"], { timeout: 4000 })
        : undefined,
    ]);
    const found =
      !list || list.status === 0
        ? servicesIn(list?.stdout, apps?.stdout)
        : undefined;
    if (found) return found;
  }
  return undefined;
}
function servicesNow(): Set<number> | undefined {
  const ask = (program: string, args: string[]) =>
    spawnSync(program, args, {
      encoding: "utf8",
      env: bgrunEnv(),
      timeout: 3000,
    }).stdout ?? "";
  const program = bgrunProgram();
  return servicesIn(
    program ? ask(program, ["--json"]) : undefined,
    process.platform === "darwin" ? ask("/bin/launchctl", ["list"]) : undefined,
  );
}
function spare(c: Watched, list: Set<number>) {
  const rows = [...system().programs().values()];
  for (const [pid, started] of [...c.known]) {
    // The list may name the program inside the shell that bgrun started.
    const shell =
      !c.open && rows.some((p) => p.parent === pid && list.has(p.pid));
    if (pid === c.root || !(list.has(pid) || shell)) continue;
    c.known.delete(pid);
    c.spared.set(pid, started);
  }
}
/** Sets services apart. False when bgrun did not say which programs are its own. */
async function settle(c: Watched): Promise<boolean> {
  const mine = find(c, system().programs(), true);
  if (!mine.some((p) => !c.open || p.group !== c.root)) return true;
  const list = await services();
  if (!list) return false;
  spare(c, list);
  find(c, system().programs(), true);
  return true;
}
const send = (pid: number, signal: NodeJS.Signals) => {
  try {
    process.kill(pid, signal);
  } catch {}
};
/** Ends what a command started: asked first when polite, then for good, because a program may ignore the question. False
 * when something may be left because bgrun did not say whether it is a service. */
async function endPrograms(c: Watched, polite: boolean): Promise<boolean> {
  const settled = await settle(c);
  // Tried again when the reply ends, or by the board within a minute.
  c.closing = !settled;
  const left = () => (settled ? find(c, system().programs(), true) : []);
  let list = left();
  if (polite && list.length) {
    for (const p of list) send(p.pid, "SIGTERM");
    for (let i = 0; i < 30 && (list = left()).length; i++) await sleep(50);
  }
  for (let i = 0; i < 40 && list.length; i++) {
    for (const p of list) send(p.pid, "SIGKILL");
    await sleep(25);
    list = left();
  }
  return settled;
}

let timer: ReturnType<typeof setTimeout> | undefined,
  ticks = 0;
function schedule(again = false) {
  if (again) {
    clearTimeout(timer);
    timer = undefined;
  }
  if (timer || !watched.size) return;
  const open = [...watched.values()].filter((c) => c.open);
  // A program that hides whose it is can be followed only while the one that started it still runs.
  const fresh = open.some((c) => Date.now() - Date.parse(c.at) < 1000);
  timer = setTimeout(
    () => {
      timer = undefined;
      try {
        measure();
      } catch (error) {
        console.error("Watching commands:", (error as Error).message);
      }
      schedule();
    },
    !open.length || system() === viaPs
      ? IDLE_MS
      : fresh
        ? FIRST_TICK_MS
        : TICK_MS,
  );
  timer.unref?.();
}
/** The commands of other replies that still run. */
const others = (rows: Map<number, Program>) =>
  saved().filter(
    (r) =>
      r.owner !== process.pid &&
      !r.ended &&
      rows.get(r.owner)?.started === r.ownerStarted,
  );
function measure() {
  const rows = system().programs(),
    deep = ++ticks % 4 === 0;
  for (const c of [...watched.values()]) {
    if (!c.root) continue;
    const mine = find(c, rows, deep);
    if (!c.open && !mine.length) {
      forget(c);
      continue;
    }
    c.used = system().memory(mine);
    c.peak = Math.max(c.peak, c.used);
    keep(c);
    // The memory of a service is not the command's.
    if (mine.some((p) => p.group !== c.root) && Date.now() > c.askAt) {
      c.askAt = Date.now() + c.askEvery;
      c.askEvery = Math.min(c.askEvery * 2, 60_000);
      void settle(c).catch(() => {});
    }
  }
  const limits = commandLimits(),
    left = memoryLeft();
  const all: Facts[] = [...watched.values(), ...others(rows)];
  const total = all.reduce((sum, c) => sum + c.used, 0);
  const largest = [...all].sort(
    (a, b) => b.used - a.used || (a.id < b.id ? -1 : 1),
  )[0];
  // Each reply stops only its own command, so exactly one gives way.
  for (const c of [...watched.values()]) {
    if (c.stopped) continue;
    const stopped: Stopped | undefined =
      c.used > limits.one
        ? { why: "one", used: c.used, limit: limits.one }
        : c !== largest
          ? undefined
          : total > limits.together
            ? { why: "together", used: c.used, limit: limits.together, total }
            : left !== undefined && left < LOW_MB && c.used > LOW_MB
              ? {
                  why: "computer",
                  used: c.used,
                  limit: limits.one,
                  total: left,
                }
              : undefined;
    if (!stopped) continue;
    c.stopped = stopped;
    // The command's own group goes at once; what left it goes as soon as it is known not to be a service.
    if (c.open) c.stop?.(Error("ran out of memory"));
    else {
      notes.push(
        "A program an earlier command left running was stopped, because " +
          memoryReport(stopped),
      );
      void endPrograms(c, false).then((done) => done && forget(c));
    }
  }
}

/** A build or test waits while the ones already running leave no room for it; it starts after ten minutes in any case. */
async function waitForRoom(
  signal?: AbortSignal,
  say?: (text: string) => void,
): Promise<number> {
  const began = Date.now();
  for (let told = false; ;) {
    const { together } = commandLimits();
    const open: Facts[] = [...watched.values(), ...others(system().programs())];
    const planned = open.reduce(
      (sum, c) =>
        sum +
        (c.heavy && c.open
          ? Math.max(
              c.peak,
              Date.now() - Date.parse(c.at) < SETTLING_MS ? EXPECTED_MB : 0,
            )
          : c.used),
      0,
    );
    // What the running builds are still expected to take is no longer free.
    const left = memoryLeft(),
      free =
        left === undefined
          ? Infinity
          : Math.max(
              0,
              left - planned + open.reduce((sum, c) => sum + c.used, 0),
            );
    if (
      !open.some((c) => c.heavy && c.open) ||
      (planned + EXPECTED_MB <= together && EXPECTED_MB + LOW_MB <= free) ||
      signal?.aborted ||
      Date.now() - began > MAX_WAIT_MS
    )
      return Date.now() - began;
    if (!told)
      say?.(
        (planned + EXPECTED_MB > together
          ? `Waiting for memory: the builds and tests running now need about ${mb(planned)} of the ${mb(together)} all commands share.`
          : `Waiting for memory: with the builds and tests running now the ${COMPUTER} has about ${mb(free)} left for the board and all commands.`) +
          NL,
      );
    told = true;
    await sleep(700 + Math.random() * 600);
  }
}

export type Watch = {
  /** Goes before the command on its first line. */
  before: string;
  env: Record<string, string>;
  started(pid: number, stop: (error: Error) => void): void;
  /** After the command itself ended: what it left running, or why it was stopped. With end, nothing is left. */
  ended(
    failed: boolean,
    end?: boolean,
  ): Promise<{ left: Program[]; stopped?: Stopped; earlier: string[] }>;
};
let hooked = false;
function endAtExit() {
  for (const c of [...watched.values()])
    try {
      const list = find(c, system().programs(), true).length
        ? servicesNow()
        : new Set<number>();
      // Without an answer the board ends them later.
      if (!list) continue;
      spare(c, list);
      for (const p of find(c, system().programs(), false))
        send(p.pid, "SIGKILL");
      forget(c);
    } catch {}
}
type About = {
  title?: string;
  heavy?: boolean;
  signal?: AbortSignal;
  say?: (text: string) => void;
};
/** A build or test first waits for room. */
export async function watchCommand(about: About): Promise<Watch> {
  const wait = about.heavy && process.platform !== "win32";
  return guardCommand(
    about,
    wait ? await waitForRoom(about.signal, about.say) : 0,
  );
}
export function guardCommand(about: About, waited = 0): Watch {
  if (process.platform === "win32")
    return {
      before: "",
      env: {},
      started() {},
      ended: async () => ({ left: [], earlier: [] }),
    };
  if (!hooked) {
    hooked = true;
    process.once("exit", endAtExit);
  }
  // Whatever the command starts is not older than the youngest program now.
  let youngest = 0;
  for (const p of system().programs().values())
    youngest = Math.max(youngest, p.started);
  const c: Watched = {
    id: randomUUID(),
    turn: turnId,
    title: about.title?.slice(0, 200) || undefined,
    at: new Date().toISOString(),
    root: 0,
    started: youngest,
    heavy: !!about.heavy,
    open: true,
    used: 0,
    peak: 0,
    service: SERVICE_KEYS.map((key) => process.env[key]),
    known: new Map(),
    spared: new Map(),
    checked: new Set(),
    savedAt: 0,
    savedUse: 0,
    askAt: 0,
    askEvery: 2000,
  };
  let kills = 0;
  return {
    // If a program grows faster than it can be measured, the kernel takes the command before the board.
    before:
      process.platform === "linux"
        ? "echo 500 2>/dev/null >/proc/self/oom_score_adj; "
        : "",
    env: { [COMMAND_MARK]: c.id },
    started(pid, stop) {
      c.root = pid;
      c.started = system().programs().get(pid)?.started ?? c.started;
      c.stop = stop;
      kills = systemKills();
      watched.set(c.id, c);
      keep(c, true);
      schedule(true);
    },
    async ended(failed, end = false) {
      if (!c.root) return { left: [], earlier: [] };
      find(c, system().programs(), true);
      c.open = false;
      if (!c.stopped && failed && systemKills() > kills)
        c.stopped = { why: "system", used: c.peak, limit: commandLimits().one };
      const all = end || !!c.stopped || !!about.signal?.aborted;
      if (!all && c.known.size) {
        // Many a helper is just closing.
        await sleep(150);
        find(c, system().programs(), true);
      }
      const settled =
        !c.known.size || (all ? await endPrograms(c, false) : await settle(c));
      const left = all ? [] : find(c, system().programs(), false);
      if (left.length) {
        keep(c, true);
        about.signal?.addEventListener(
          "abort",
          () => void endPrograms(c, true).then((done) => done && forget(c)),
          { once: true },
        );
      } else if (settled) forget(c);
      else keep(c, true);
      const earlier = notes;
      notes = [];
      if (waited > 2000)
        earlier.push(
          `It started after ${Math.round(waited / 1000)} s, when the other builds and tests left enough memory. That time did not count towards its limit.`,
        );
      return { left, stopped: c.stopped, earlier };
    },
  };
}

/** At the end of a reply: nothing its commands started keeps running. */
export async function endCommands(): Promise<void> {
  await Promise.all(
    [...watched.values()].map(async (c) => {
      if (await endPrograms(c, true)) forget(c);
    }),
  );
}
async function sweep(): Promise<number> {
  if (process.platform === "win32") return 0;
  for (const c of [...watched.values()])
    if (c.closing && (await endPrograms(c, false))) forget(c);
  const rows = system().programs();
  let swept = 0;
  for (const record of saved()) {
    if (rows.get(record.owner)?.started === record.ownerStarted) continue;
    if (record.ended) {
      if (Date.now() - Date.parse(record.at) > 6 * 3_600_000) forget(record);
      continue;
    }
    // Program numbers start again when the computer does.
    if (Date.parse(record.at) > Date.now() - uptime() * 1000) {
      const done = await endPrograms(
        {
          ...record,
          open: false,
          known: new Map(record.known),
          spared: new Map(),
          checked: new Set(),
          savedAt: 0,
          savedUse: 0,
          askAt: 0,
          askEvery: 0,
        },
        true,
      );
      if (!done) continue;
    }
    swept++;
    if (record.open && record.turn) write({ ...record, ended: true });
    else forget(record);
  }
  return swept;
}
let sweeping: Promise<number> | undefined;
/** The board ends what a reply left when its process was stopped or died. What was open stays noted for six hours, for the
 * reply that continues. */
export const sweepCommands = () =>
  (sweeping ??= sweep().finally(() => {
    sweeping = undefined;
  }));
/** What the reply that continues is told about the commands its stopped process had open. */
export function openCommandsNote(turn: string): string {
  const open = saved().filter((r) => r.turn === turn && r.open);
  if (!open.length) return "";
  const low =
    open.some((r) => r.left !== undefined && r.left < LOW_MB * 2) ||
    open.reduce((sum, r) => sum + r.used, 0) > commandLimits().together * 0.8;
  return (
    "These commands were still running then and ended with it:" +
    NL +
    open
      .map((r) => `- ${r.title || "a command"} (${mb(r.peak)} of memory)`)
      .join(NL) +
    NL +
    (low
      ? `The ${COMPUTER} had almost no memory left, which probably caused the restart. Do not run them again unchanged or side by side: split them.`
      : "Check what they finished before you run them again.")
  );
}
