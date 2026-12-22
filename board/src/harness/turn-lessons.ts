/** Owner 22 Dec (review of the seeds workspace): ImageMagick failed with "unable to read font" in turn 4 and again in
 * turn 5, because nothing carried the first failure into the next turn. The board derives a short "failed, then
 * worked" list from a chat's newest finished turns, with no model involved, and puts it in the agent's context. Older
 * turns drop out by themselves, so the list stays small and current. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export type Lesson = { tool: string; what: string; error: string; then?: string; times: number; turns: number[]; at: string };

/** A failing check is a verdict, not a mistake; board steps are not the agent's calls. */
const SKIP = new Set(["task_check", "check_save", "board_requirement_add", "merge", "context_fold", "no_progress"]);
const ERROR = /\berror\b|^error|unable|cannot|can't|could not|couldn't|not found|no such|denied|refused|timed out|invalid|fatal|unrecognized|missing|\bfailed\b|^\(fail\)|\b40[134]\b|\b50\d\b/i;
/** Lines that look like errors but are not the call's own: the shell profile's warning on every command, a passing verdict. */
const NOISE = /\.bash_profile: line \d+|\.cargo\/env|\bno errors\b|\b0 errors?\b|\b0 fail/i;
const STOP = new Set(["about", "after", "check", "their", "there", "these", "which", "while", "with", "from", "into"]);
const short = (s: string, max: number) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > max ? t.slice(0, max - 1) + "…" : t; };
const readJson = (file: string): any => { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return undefined; } };

/** The line of a tool's output that says what went wrong. */
export function firstErrorLine(output: string): string {
  let text = String(output ?? "");
  if (text.trimStart().startsWith("{")) try { const j = JSON.parse(text); if (typeof j.output === "string") text = j.output; } catch {}
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const head = lines[0] ?? "";
  const timeout = /timed out after [\d.]+ s/.exec(head);
  if (timeout) return timeout[0];
  const body = /^exit \d+/.test(head) ? lines.slice(1) : lines;
  // The last error-like line is usually the cause; earlier ones are often warnings the command went past.
  const useful = body.filter(l => !NOISE.test(l));
  return short([...useful].reverse().find(l => ERROR.test(l)) ?? useful.at(-1) ?? head, 160);
}

/** What a call was for: its description, else its command or main argument. */
export function callTitle(input: unknown): string {
  const a = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  // The history index cuts long inputs, so a cut JSON string still names its description.
  const cut = typeof input === "string" ? /"description":"((?:[^"\\]|\\.)*)"/.exec(input)?.[1] : undefined;
  return short(String(a.description ?? cut ?? a.command ?? a.task ?? a.id ?? a.name ?? (typeof input === "string" ? input : JSON.stringify(input ?? ""))), 80);
}

type Call = { tool: string; input: unknown; failed: boolean; output: string; at: string };
function turnCalls(file: string): Call[] {
  if (!existsSync(file)) return [];
  const starts = new Map<string, any>(), calls: Call[] = [];
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    let e: any; try { e = JSON.parse(line); } catch { continue; }
    if (e.kind === "start") starts.set(String(e.id), e);
    else if (e.kind === "end" && starts.has(String(e.id))) {
      const s = starts.get(String(e.id));
      calls.push({ tool: String(s.name ?? ""), input: s.input, failed: !!e.failed, output: String(e.output ?? ""), at: String(e.at ?? s.at ?? "") });
    }
  }
  return calls;
}
const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 5 && !STOP.has(w)));

/** Failed calls of the newest finished turns, the same failure merged, newest first, each with the next call of the
 * same tool and the same purpose that worked in its turn. */
export function recentLessons(chatDir: string, keepTurns = 6, max = 8): Lesson[] {
  const dir = path.join(chatDir, "turns");
  if (!existsSync(dir)) return [];
  const turns = readdirSync(dir).filter(f => /^[^.]+\.json$/.test(f)).flatMap(f => { const t = readJson(path.join(dir, f)); return t?.id ? [t] : []; })
    // The running turn is left out: its log changes every step and it has not learned anything yet.
    .filter(t => t.endedAt || t.answer || t.error)
    .sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const recent = turns.slice(-keepTurns), first = turns.length - recent.length;
  const byKey = new Map<string, Lesson>();
  recent.forEach((turn, i) => {
    const calls = turnCalls(path.join(dir, turn.id + ".jsonl")), n = first + i + 1;
    calls.forEach((call, j) => {
      if (!call.failed || SKIP.has(call.tool)) return;
      const error = firstErrorLine(call.output), what = callTitle(call.input), mine = words(what);
      // "Then worked" only for a later call of the same tool with the same purpose: two shared words in its title.
      const next = calls.slice(j + 1).find(c => c.tool === call.tool && !c.failed && [...words(callTitle(c.input))].filter(w => mine.has(w)).length >= Math.min(2, mine.size));
      const key = call.tool + " " + error.replace(/\d+(?:\.\d+)?/g, "#").toLowerCase();
      const seen = byKey.get(key);
      const lesson: Lesson = seen
        ? { ...seen, what, times: seen.times + 1, turns: seen.turns.includes(n) ? seen.turns : [...seen.turns, n], at: call.at || seen.at, then: next ? callTitle(next.input) : seen.then }
        : { tool: call.tool, what, error, then: next ? callTitle(next.input) : undefined, times: 1, turns: [n], at: call.at };
      byKey.delete(key); byKey.set(key, lesson);
    });
  });
  return [...byKey.values()].reverse().slice(0, max);
}

/** The lines the agent's context carries, or nothing when the recent turns had no failed call. */
export function lessonsText(chatDir: string): string {
  const lessons = recentLessons(chatDir);
  if (!lessons.length) return "";
  return "Failed calls in your recent turns (listed by the board from the turn logs; don't repeat what failed, reuse what worked):\n" +
    lessons.map(l => `- ${l.tool} "${l.what}" ${l.times > 1 ? `failed ${l.times} times (turns ${l.turns.join(", ")})` : `failed in turn ${l.turns[0]}`}: ${l.error}` +
      (l.then ? ` → then worked: "${l.then}"` : "")).join("\n");
}
