/** What a running turn shows while it works, and when it is told to stop wandering (owner 7 Dec).
 *
 * A "find one typo" turn ran 47 one-call steps, then installed a grammar checker that downloads a Java server with a
 * 600 s timeout, and the chat showed nothing for 6 minutes. So:
 * - LiveOutput keeps the last few lines of every running command, written at most once a second to the turn's
 *   `<turn>.live.json`, which the chat view shows under the running tool with its ticking elapsed time.
 * - NoProgressGuard counts steps in which neither the checkout nor the board (BOARD_EDIT_TOOLS) changed. After `limit` of them it returns one short
 *   line for the next model call, once per turn. */
import { spawnSync } from "node:child_process";
import { statSync } from "node:fs";
import { traceText } from "./trace-privacy";
import path from "node:path";

export const LIVE_LINES = 4,
  LIVE_CHARS = 600;

/** The last lines of a command's output as a terminal would show them: colour codes and carriage-return redraws
 * (progress bars) resolved, empty lines dropped. */
export function outputTail(
  text: string,
  lines = LIVE_LINES,
  chars = LIVE_CHARS,
): string {
  const plain = text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
  const shown = plain
    .split("\n")
    .map((line) => {
      const redraws = line.replace(/\r+$/, "").split("\r");
      return redraws[redraws.length - 1]!.trimEnd();
    })
    .filter((line) => line.trim());
  const tail = shown.slice(-lines).join("\n");
  return tail.length > chars ? "…" + tail.slice(-chars) : tail;
}

export type LiveEntry = {
  tail: string;
  detail?: string;
  at: string;
  thinking?: number;
  chars?: number;
};
export type LiveMap = Record<string, LiveEntry>;

/** Collects running commands' output and hands the board a fresh map at most every `everyMs`, plus once when a
 * command ends (its entry removed). */
export class LiveOutput {
  private readonly buffers = new Map<string, string>();
  private readonly shown = new Map<string, string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly notes = new Map<string, Omit<LiveEntry, "at">>();
  private noteChanged = false;
  private last = 0;
  private readonly write: (map: LiveMap) => void;
  private readonly everyMs: number;
  private readonly now: () => number;
  constructor(
    write: (map: LiveMap) => void,
    everyMs = 1000,
    now = () => Date.now(),
  ) {
    this.write = write;
    this.everyMs = everyMs;
    this.now = now;
  }

  /** A callback for one call's output chunks. */
  sink(id: string) {
    this.buffers.set(id, "");
    return (chunk: string) => {
      // Keep only enough to find the last lines.
      const next = (this.buffers.get(id) ?? "") + chunk;
      this.buffers.set(id, next.length > 64_000 ? next.slice(-64_000) : next);
      this.schedule();
    };
  }

  /** A whole entry set by the caller (the model's progress while it thinks); null removes it. */
  note(id: string, entry: Omit<LiveEntry, "at"> | null) {
    if (!entry) {
      if (this.notes.delete(id)) this.flush(true);
      return;
    }
    this.notes.set(id, entry);
    this.noteChanged = true;
    this.schedule();
  }

  end(id: string) {
    if (!this.buffers.delete(id)) return;
    this.shown.delete(id);
    this.flush(true);
  }

  private schedule() {
    if (this.timer) return;
    const wait = Math.max(0, this.last + this.everyMs - this.now());
    if (wait === 0) {
      this.flush();
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, wait);
    (this.timer as { unref?: () => void }).unref?.();
  }

  flush(force = false) {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.last = this.now();
    const map: LiveMap = {};
    let changed = force || this.noteChanged;
    this.noteChanged = false;
    for (const [id, buffer] of this.buffers) {
      const detail = outputTail(traceText(buffer), 400, 32000);
      const tail = outputTail(detail);
      if (this.shown.get(id) !== detail) {
        changed = true;
        this.shown.set(id, detail);
      }
      map[id] = { tail, detail, at: new Date(this.now()).toISOString() };
    }
    for (const [id, entry] of this.notes)
      map[id] = { ...entry, at: new Date(this.now()).toISOString() };
    if (changed) {
      try {
        this.write(map);
      } catch {}
    }
  }
}

/** What the checkout looks like now: its HEAD, `git status`, and the size and time of every changed file, so an
 * edit to an already modified file still counts as a change. */
export function checkoutFingerprint(dir: string): string {
  const git = (args: string[]) =>
    spawnSync("git", ["-C", dir, ...args], {
      encoding: "utf8",
      windowsHide: true,
      timeout: 15_000,
    });
  const head = git(["rev-parse", "HEAD"]).stdout?.trim() ?? "";
  const status = git(["status", "--porcelain=v1", "-uall", "--no-renames"]);
  if (status.status !== 0) return "no-git:" + head;
  const files = status.stdout
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const rel = line.slice(3).replace(/^"|"$/g, "");
      try {
        const s = statSync(path.join(dir, rel));
        return line + "@" + s.mtimeMs + ":" + s.size;
      } catch {
        return line;
      }
    });
  return head + "\n" + files.join("\n");
}

export { DEFAULT_NO_PROGRESS_STEPS } from "../workspace-settings.ts";
export const noProgressLine = (steps: number) =>
  `[Board] ${steps} steps without a change to your checkout or the board. Make your next response the reply: what you found, what you changed, and what you would do next. Call another tool only if it finishes what the owner asked.`;

/** Board edits change no file but are real work: a turn was nudged just before its asked-for check_save calls (7 Dec). */
export const BOARD_EDIT_TOOLS = new Set([
  "check_save",
  "board_requirement_add",
  "board_card",
  "project_create",
  "project_edit",
  "requirement_edit",
]);

/** Call observe() before every model call after the first; it returns the line to add, once per turn. */
export class NoProgressGuard {
  private before: string | null = null;
  private still = 0;
  private edited = false;
  fired: { step: number; steps: number } | null = null;
  private readonly limit: number;
  private readonly fingerprint: () => string;
  constructor(limit: number, fingerprint: () => string) {
    this.limit = limit;
    this.fingerprint = fingerprint;
  }

  /** step: the model call about to be made (0 = the first). */
  observe(step: number): string | null {
    if (this.limit <= 0) return null;
    let now: string;
    try {
      now = this.fingerprint();
    } catch {
      return null;
    }
    if (this.before === null || step === 0) {
      this.before = now;
      return null;
    }
    if (now !== this.before || this.edited) {
      this.before = now;
      this.still = 0;
      this.edited = false;
      return null;
    }
    this.still++;
    if (this.fired || this.still < this.limit) return null;
    this.fired = { step, steps: this.still };
    return noProgressLine(this.still);
  }

  /** Call when a tool call ends: a successful board edit counts as progress, like a file change. */
  toolEnded(name: string, failed: boolean) {
    if (!failed && BOARD_EDIT_TOOLS.has(name)) this.edited = true;
  }
}
