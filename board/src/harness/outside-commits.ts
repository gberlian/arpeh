// Owner 7 Dec: people and other sessions commit to a project's repository outside the board, and the project's agent
// never heard of it. Each turn now opens with the commits that reached the repository's main branch since the agent's
// last turn, leaving out the agent's own (recorded when its branch is merged). Git runs through gitQueued, on a worker
// thread, so it never blocks the board (1 Dec: a synchronous git log froze it for minutes; see commit-match.ts).
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { gitQueued, type GitResult } from "../git-queue.ts";

export type OutsideCommit = { hash: string; short: string; author: string; date: string; subject: string; files: string[] };
// `since`: the chat had no pointer yet, so this look covers commits since its last turn by date. `first` only appears in
// records saved before 7 Dec evening (a dump of the latest 10), which the chat no longer shows.
export type OutsideCommits = { head: string; since?: string; first?: boolean; commits: OutsideCommit[]; more: number; capped?: boolean };
/** Where the first look starts when the chat has no pointer: its last turn's time, and the refs whose commits are the
 * agent's own (its checkout's head). No `since` = a chat with no turns: start from the current head, nothing shown. */
export type FirstLook = { since?: string; exclude?: string[] };
type Git = (dir: string, args: string[]) => Promise<GitResult>;

export const SHOWN = 30, SCAN = 500, OWN_KEPT = 2000;

const seenFile = (chatDir: string) => path.join(chatDir, "commits-seen.json");
const ownFile = (chatDir: string) => path.join(chatDir, "own-commits.json");
export const turnCommitsFile = (chatDir: string, turnId: string) => path.join(chatDir, "turns", turnId + ".commits.json");

function readJson<T>(file: string): T | undefined {
  try { return JSON.parse(readFileSync(file, "utf8")) as T; } catch { return undefined; }
}
function writeJson(file: string, value: unknown) {
  const temp = file + "." + randomUUID() + ".tmp";
  try { writeFileSync(temp, JSON.stringify(value)); renameSync(temp, file); } finally { rmSync(temp, { force: true }); }
}

/** The commits a merge of the agent's branch brought into main (from..to): they are the agent's own, never "by others". */
export async function recordOwnCommits(chatDir: string, repo: string, from: string, to: string, run: Git = gitQueued) {
  const r = await run(repo, ["rev-list", from + ".." + to]);
  if (r.status) return;
  const own = [...(readJson<string[]>(ownFile(chatDir)) ?? []), ...r.stdout.split("\n").map(s => s.trim()).filter(Boolean)];
  writeJson(ownFile(chatDir), [...new Set(own)].slice(-OWN_KEPT));
}

const FORMAT = "%x1e%H%x1f%h%x1f%an%x1f%aI%x1f%s";

/** Commits on the repository's checked-out branch since the hash the agent last saw, without the agent's own and
 * without merge commits. With no pointer yet: commits since the chat's last turn (by date, leaving out what the agent's
 * checkout already holds), or nothing for a chat with no turns. Nothing is written; markOutsideSeen moves the pointer. */
export async function outsideCommits(chatDir: string, repo: string, run: Git = gitQueued, look: FirstLook = {}, ref = "HEAD"): Promise<OutsideCommits | null> {
  if (!existsSync(repo)) return null;
  const headRun = await run(repo, ["rev-parse", "--verify", ref]);
  const head = headRun.status ? "" : headRun.stdout.trim();
  if (!head) return null;
  const seen = readJson<{ head?: string }>(seenFile(chatDir))?.head;
  const own = new Set(readJson<string[]>(ownFile(chatDir)) ?? []);
  const log = (range: string[]) => run(repo, ["log", "--no-merges", "--no-color", "--format=" + FORMAT, "--name-only", "-n", String(SCAN), ...range]);
  let since: string | undefined, r = seen ? await log([seen + ".." + head]) : undefined;
  if (!r || r.status) { // never seen, or the old hash is gone (history rewritten)
    if (!look.since) return { head, commits: [], more: 0 };
    since = look.since;
    r = await log(["--since=" + since, head, ...(look.exclude ?? []).filter(Boolean).map(ref => "^" + ref)]);
  }
  if (r.status) return null;
  const blocks = r.stdout.split("\x1e").filter(s => s.trim());
  const all = blocks.map(block => {
    const [line = "", ...rest] = block.split("\n");
    const [hash = "", short = "", author = "", date = "", subject = ""] = line.split("\x1f");
    return { hash, short, author, date, subject, files: rest.map(s => s.trim()).filter(Boolean) };
  }).filter(c => c.hash && !own.has(c.hash));
  return { head, ...(since ? { since } : {}), commits: all.slice(0, SHOWN), more: Math.max(0, all.length - SHOWN), capped: blocks.length >= SCAN || undefined };
}

/** After a turn has been shown the commits: the next turn starts from this head. */
export function markOutsideSeen(chatDir: string, head: string) {
  writeJson(seenFile(chatDir), { head, at: new Date().toISOString() });
}

const day = (iso: string) => iso.slice(0, 16).replace("T", " ");
function filesBrief(files: string[]) {
  if (!files.length) return "";
  const shown = files.slice(0, 4).join(", ");
  return " — " + shown + (files.length > 4 ? " and " + (files.length - 4) + " more file" + (files.length - 4 === 1 ? "" : "s") : "");
}

/** The section a turn's message opens with; empty when nothing new arrived. */
export function outsideCommitsSection(found: OutsideCommits | null) {
  if (!found || !found.commits.length) return "";
  const title = "## Commits by others since your last turn";
  return [title,
    ...found.commits.map(c => "- " + c.short + " " + c.author + " " + day(c.date) + " " + c.subject.slice(0, 200) + filesBrief(c.files)),
    ...(found.more ? ["- and " + found.more + (found.capped ? " or more" : "") + " more"] : []),
  ].join("\n") + "\n\n";
}

/** Owner 7 Dec: what the agent does with them. */
export const OUTSIDE_COMMITS_LINE = "When your message opens with commits by others, run git show <hash> --stat on each (the diff when it matters). Update the result page if what it shows changed. Add a requirement only for a new user-facing capability no requirement covers. Open your reply with one short line, e.g. \"3 commits by others: added the requirement 'Users can log in', result page updated\" or \"3 commits by others: nothing on the board needed to change\". You are shown them only once, so do this even when the owner says to change no files. Then go on with the owner's message.";
