/** Board-file tools for the harness: validated, atomic edits of GOALS.md cards and Now lines, insights, the status
 * document and decisions, so the model never hand-edits these files (1 Dec: a hand-written decision was stamped 8 h in
 * the future and an answer file had the wrong format). GOALS.md logic ported from the public kit (arpe
 * lib/board-files.mjs): line endings of the file are kept, writes go through a temp file and a rename. */
import { checkRefusal } from "../check-rule.ts";
import { randomUUID } from "node:crypto";
import {
  closeSync,
  existsSync,
  fsyncSync,
  linkSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  ask,
  readDecision,
  wait,
  type DecisionOption,
  type DecisionQuestion,
} from "../decisions.ts";
import { sendNote } from "../ray-note.ts";
import { enqueue } from "./inbox.ts";
import { stepMetadata } from "../rpm.ts";
import { LOOPBACK } from "../project-port.ts";

const fail = (m: string): never => {
  throw new Error(m);
};
const MARK: Record<string, string> = {
  open: " ",
  running: "~",
  done: "x",
  " ": " ",
  "~": "~",
  x: "x",
  "[ ]": " ",
  "[~]": "~",
  "[x]": "x",
};
const CARD = /^  - \[([ ~xX])\] (\* )?(.+)$/;
const HEADING = /^## (\d+)\.\s+(.+)$/;
const PLAN = /^- \*\*Plan:\*\*[ \t]*$/;
const NOW = /^(- \*\*Now:\*\*[ \t]*).*$/;
const WHO = /^(session|sub-agent|handoff|owner)$/;
const DURATION = /^\d+(?:\.\d+)?(?:m|h|d|w)$/;

type Line = { text: string; end: string };
type Goal = { number: number; title: string; start: number; end: number };
type Card = {
  index: number;
  mark: string;
  must: boolean;
  text: string;
  acceptance: string;
};

/** Write a whole file atomically; exclusive = never replace an existing file. */
export function atomicWrite(
  file: string,
  content: string,
  exclusive = false,
): void {
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = path.join(path.dirname(file), `.harness-${randomUUID()}.tmp`);
  let created = false;
  try {
    const fd = openSync(tmp, "wx");
    created = true;
    try {
      writeFileSync(fd, content, "utf8");
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    if (exclusive) {
      try {
        linkSync(tmp, file);
      } catch (e: any) {
        if (e?.code === "EEXIST") fail(`already exists: ${file}`);
        throw e;
      }
    } else renameSync(tmp, file);
  } finally {
    if (created) rmSync(tmp, { force: true });
  }
}

function linesOf(text: string): Line[] {
  return (text.match(/[^\r\n]*(?:\r\n|\n|\r|$)/g) || [])
    .filter(Boolean)
    .map((raw) => {
      const end = raw.match(/(?:\r\n|\n|\r)$/)?.[0] || "";
      return { text: raw.slice(0, raw.length - end.length), end };
    });
}
function goalsOf(lines: Line[]): Goal[] {
  const goals: Goal[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i]!.text.replace(/^\uFEFF/, "").match(HEADING);
    if (m) {
      if (goals.length) goals.at(-1)!.end = Math.min(goals.at(-1)!.end, i);
      goals.push({
        number: Number(m[1]),
        title: m[2]!,
        start: i,
        end: lines.length,
      });
    } else if (
      /^#{1,2} /.test(lines[i]!.text) &&
      goals.length &&
      goals.at(-1)!.end === lines.length
    )
      goals.at(-1)!.end = i;
  }
  return goals;
}
function planOf(lines: Line[], g: Goal) {
  const starts: number[] = [];
  for (let i = g.start + 1; i < g.end; i++)
    if (PLAN.test(lines[i]!.text)) starts.push(i);
  if (starts.length !== 1)
    fail(`Result ${g.number}: expected exactly one "- **Plan:**" line`);
  const start = starts[0]!;
  let end = start + 1;
  while (end < g.end && !/^(?:- |#{1,6} )/.test(lines[end]!.text)) end++;
  while (end > start + 1 && !lines[end - 1]!.text.trim()) end--;
  const cards: Card[] = [];
  for (let i = start + 1; i < end; i++) {
    const m = lines[i]!.text.match(CARD);
    if (!m) continue;
    const acceptance: string[] = [];
    for (let j = i + 1; j < end; j++) {
      const note = stepMetadata.exec(lines[j]!.text);
      if (!note) break;
      if (note[1]!.toLowerCase() === "acceptance")
        acceptance.push(note[2]!.trim());
    }
    cards.push({
      index: i,
      mark: m[1]!.toLowerCase(),
      must: !!m[2],
      text: m[3]!,
      acceptance: acceptance.join("\n"),
    });
  }
  return { start, end, cards };
}
function goalOf(goals: Goal[], n: unknown): Goal {
  const num = Number(n);
  if (!Number.isSafeInteger(num) || num < 1)
    fail(`invalid result number: ${n}`);
  const found = goals.filter((g) => g.number === num);
  if (found.length !== 1)
    fail(
      `Result ${num}: ${found.length ? "ambiguous" : "not found"} (results: ${goals.map((g) => g.number).join(", ") || "none"})`,
    );
  return found[0]!;
}
function cardOf(cards: Card[], prefix: string): Card {
  const p = String(prefix ?? "").replace(/^\* /, "");
  if (!p.trim()) fail("card prefix must not be empty");
  const found = cards.filter((c) => c.text.startsWith(p));
  if (found.length !== 1)
    fail(
      `card ${JSON.stringify(p)}: ${found.length ? "ambiguous, give a longer prefix" : "not found"}`,
    );
  return found[0]!;
}
function single(s: unknown, label: string): string {
  const t = String(s ?? "").trim();
  if (!t || /[\r\n\0]/.test(t)) fail(`${label} must be one nonempty line`);
  return t;
}
function insert(lines: Line[], at: number, texts: string[], fallback: string) {
  const prev = lines[at - 1],
    eol = prev?.end || lines[at]?.end || fallback;
  const noFinal = at === lines.length && prev && !prev.end;
  if (noFinal) prev!.end = eol;
  lines.splice(
    at,
    0,
    ...texts.map((text, i) => ({
      text,
      end: noFinal && i === texts.length - 1 ? "" : eol,
    })),
  );
}
const join = (lines: Line[]) => lines.map((l) => l.text + l.end).join("");
const goalsFile = (root: string) => path.join(root, "GOALS.md");

/** Applies an edit to GOALS.md, fails if the file changed meanwhile, and runs the RPM checker on the result. */
async function editGoals(
  root: string,
  edit: (lines: Line[], goals: Goal[], eol: string) => string,
): Promise<string> {
  const file = goalsFile(root);
  if (!existsSync(file)) fail("GOALS.md not found in the project folder");
  const original = readFileSync(file, "utf8"),
    lines = linesOf(original);
  const said = edit(
    lines,
    goalsOf(lines),
    lines.find((l) => l.end)?.end || "\n",
  );
  const updated = join(lines);
  if (updated !== original) {
    if (readFileSync(file, "utf8") !== original)
      fail("GOALS.md changed while editing; retry");
    atomicWrite(file, updated);
  }
  return said + (await rpmReport(original, updated));
}

/** The RPM rules checker (coordinator tools): the hard failures after the edit, marking those the edit introduced. */
export async function rpmReport(
  before: string,
  after: string,
): Promise<string> {
  const checker =
    process.env.RPM_CHECK ||
    fileURLToPath(new URL("../../../tools/rpm-check.ts", import.meta.url));
  if (!existsSync(checker)) return "";
  try {
    const { check } = (await import(pathToFileURL(checker).href)) as {
      check: (md: string) => {
        results: {
          rule: string;
          hard: boolean;
          pass: boolean;
          goal: string | null;
          line: number | null;
          detail: string;
        }[];
      };
    };
    const hard = (md: string) =>
      check(md).results.filter((r) => r.hard && !r.pass);
    const old = new Set(
      hard(before).map((r) => `${r.rule}|${r.goal}|${r.detail}`),
    );
    const now = hard(after);
    if (!now.length) return "\nRPM check: all hard rules pass.";
    return (
      "\nRPM check, hard rules failing:\n" +
      now
        .map(
          (r) =>
            `- ${old.has(`${r.rule}|${r.goal}|${r.detail}`) ? "" : "NEW "}${r.rule}${r.goal ? ` (result ${r.goal})` : ""}${r.line ? ` line ${r.line}` : ""}: ${r.detail}`,
        )
        .join("\n")
    );
  } catch (e) {
    return `\nRPM check could not run: ${e instanceof Error ? e.message : e}`;
  }
}

export async function cardAdd(
  root: string,
  a: {
    result: unknown;
    text: unknown;
    must?: unknown;
    who?: unknown;
    duration?: unknown;
    mark?: unknown;
    before?: unknown;
  },
): Promise<string> {
  let text = single(a.text, "card text");
  if (text.startsWith("* ") || /^\[[ ~x]\]/.test(text))
    fail("give the bare card text; use must and mark for the markers");
  const mark =
    MARK[String(a.mark ?? "open")] ??
    fail("mark must be open, running or done");
  if (mark === "x")
    fail(
      "a new card cannot start done; add it, do it, then card_mark done with proof",
    );
  if (!/\([^()]*\)\s*$/.test(text)) {
    const who = String(a.who ?? "session"),
      dur = String(a.duration ?? "");
    if (!WHO.test(who))
      fail("who must be session, sub-agent, handoff or owner");
    if (!DURATION.test(dur)) fail("duration must look like 20m, 2h, 1d or 1w");
    text = `${text} (${who}, ${dur})`;
  }
  const must = a.must === true || a.must === "true";
  return editGoals(root, (lines, goals, eol) => {
    const g = goalOf(goals, a.result),
      p = planOf(lines, g);
    if (p.cards.some((c) => c.text === text)) fail("that card already exists");
    if (mark === "~")
      for (const c of p.cards)
        if (c.mark === "~")
          lines[c.index]!.text = lines[c.index]!.text.replace(
            /^  - \[~\]/,
            "  - [ ]",
          );
    const at = a.before ? cardOf(p.cards, String(a.before)).index : p.end;
    insert(lines, at, [`  - [${mark}] ${must ? "* " : ""}${text}`], eol);
    return `added to result ${g.number}: [${mark}] ${must ? "* " : ""}${text}`;
  });
}

/** Demo fleet 2 Dec: a fresh planner spent 13 of 18 steps hand-writing result 1 in GOALS.md and fighting the RPM rules
 * (field order, check line, plan shape). result_add writes a whole valid result in one call. */
export async function resultAdd(
  root: string,
  a: {
    title: unknown;
    result: unknown;
    purpose: unknown;
    check: unknown;
    checkLine: unknown;
    now: unknown;
    cards: unknown;
  },
): Promise<string> {
  const title = single(a.title, "title"),
    result = single(a.result, "result"),
    now = single(a.now, "now"),
    check = single(a.check, "check");
  let purpose = single(a.purpose, "purpose");
  if (!/^(because|so that)\b/i.test(purpose))
    purpose = "so that " + purpose.replace(/^to\s+/i, "");
  const checkLine = single(a.checkLine, "checkLine").replace(/^check:\s*/i, "");
  if (!/^(run |http |file )/.test(checkLine))
    fail(
      `checkLine must start with "run ", "http " or "file " (e.g. run node bin/app.mjs status, http GET http://${LOOPBACK}:4123/ 200)`,
    );
  const refused = checkLine.startsWith("run ")
    ? checkRefusal(checkLine.slice(4), result, root)
    : undefined;
  if (refused) fail(refused);
  let cards: any[];
  try {
    cards =
      typeof a.cards === "string" ? JSON.parse(a.cards) : (a.cards as any[]);
  } catch {
    return fail("cards must be a JSON array");
  }
  if (!Array.isArray(cards) || cards.length < 3 || cards.length > 9)
    fail("cards: 3 to 9 cards, the first is the one running now");
  const rows = cards.map((c, i) => {
    const text = single(c?.text ?? c, `card ${i + 1} text`)
      .replace(/^\[[ ~x]\]\s*/, "")
      .replace(/^\* /, "");
    const who = String(c?.who ?? "session"),
      dur = String(c?.duration ?? "30m");
    if (!WHO.test(who))
      fail(`card ${i + 1}: who must be session, sub-agent, handoff or owner`);
    if (!DURATION.test(dur))
      fail(`card ${i + 1}: duration must look like 20m, 2h, 1d`);
    const must =
      c?.must === true ||
      c?.must === "true" ||
      (c?.must === undefined && i === 0);
    return `  - [${i === 0 ? "~" : " "}] ${must ? "* " : ""}${/\([^()]*\)\s*$/.test(text) ? text : `${text} (${who}, ${dur})`}`;
  });
  const musts = rows.filter((r) => /\] \* /.test(r)).length;
  if (musts > Math.floor(rows.length / 2))
    fail(`at most half the cards may be musts (${musts} of ${rows.length})`);
  return editGoals(root, (lines, goals, eol) => {
    const n = Math.max(0, ...goals.map((g) => g.number)) + 1;
    const block = [
      "",
      `## ${n}. ${title}`,
      `- **Result:** ${result}`,
      `- **Purpose:** ${purpose}`,
      "- **Plan:**",
      ...rows,
      `- **Check:** ${check}`,
      `  check: ${checkLine}`,
      `- **Now:** ${now}`,
    ];
    while (lines.length && !lines.at(-1)!.text.trim()) lines.pop();
    insert(lines, lines.length, block, eol);
    if (lines.at(-1)) lines.at(-1)!.end = eol;
    return `added result ${n}: ${title} with ${rows.length} cards (first running)`;
  });
}

function acceptanceLines(value: unknown): string[] {
  const text = String(value ?? "").trim();
  if (text.length > 2000 || text.includes("\0"))
    fail("Acceptance must be at most 2000 characters");
  return text
    .split(/\r\n|\n|\r/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export async function cardAcceptance(
  root: string,
  a: { result: unknown; card: unknown; acceptance: unknown },
) {
  const required = acceptanceLines(a.acceptance);
  if (!required.length) fail("Describe what counts as passing");
  return editGoals(root, (lines, goals, eol) => {
    const g = goalOf(goals, a.result),
      p = planOf(lines, g),
      c = cardOf(p.cards, String(a.card));
    if (c.acceptance === required.join("\n"))
      return "Acceptance already recorded";
    for (let i = c.index + 1; i < p.end && stepMetadata.test(lines[i]!.text);) {
      if (/^\s+acceptance:/i.test(lines[i]!.text)) lines.splice(i, 1);
      else i++;
    }
    if (c.mark === "x")
      lines[c.index]!.text = lines[c.index]!.text.replace(
        /^  - \[x\]/i,
        "  - [ ]",
      );
    insert(
      lines,
      c.index + 1,
      required.map((line) => "    acceptance: " + line),
      eol,
    );
    return `Acceptance updated for ${c.text}${c.mark === "x" ? "; reopened for verification" : ""}`;
  });
}

export async function cardMark(
  root: string,
  a: {
    result: unknown;
    card: unknown;
    mark: unknown;
    proof?: unknown;
    expectedAcceptance?: string;
  },
): Promise<string> {
  const mark =
    MARK[String(a.mark ?? "")] ?? fail("mark must be open, running or done");
  const proof = a.proof === undefined ? "" : String(a.proof).trim();
  if (mark === "x" && !proof)
    fail("marking a card done needs proof (test output, file or commit)");
  if (proof.includes("\0")) fail("proof must not contain NUL");
  return editGoals(root, (lines, goals, eol) => {
    const g = goalOf(goals, a.result),
      p = planOf(lines, g),
      c = cardOf(p.cards, String(a.card));
    if (
      a.expectedAcceptance !== undefined &&
      c.acceptance !== a.expectedAcceptance
    )
      fail(
        "Card acceptance changed; verify the current criteria before closing it",
      );
    for (const o of p.cards)
      if (o === c || (mark === "~" && o.mark === "~"))
        lines[o.index]!.text = lines[o.index]!.text.replace(
          /^  - \[[ ~xX]\]/,
          `  - [${o === c ? mark : " "}]`,
        );
    if (proof) {
      let end = c.index + 1;
      while (end < p.end && /^(?: {4}|\t)/.test(lines[end]!.text)) end++;
      insert(
        lines,
        end,
        proof
          .split(/\r\n|\n|\r/)
          .filter((s) => s.trim())
          .map((s) => `    proof: ${s.trim()}`),
        eol,
      );
    }
    const others =
      mark === "~"
        ? p.cards.filter((o) => o !== c && o.mark === "~").length
        : 0;
    return `result ${g.number}: [${mark}] ${c.text}${others ? ` (the previous [~] card went back to [ ])` : ""}${proof ? " with proof" : ""}`;
  });
}

export function cardList(root: string, result?: unknown): string {
  const file = goalsFile(root);
  if (!existsSync(file)) fail("GOALS.md not found in the project folder");
  const lines = linesOf(readFileSync(file, "utf8")),
    goals = goalsOf(lines);
  const picked =
    result === undefined || result === "" ? goals : [goalOf(goals, result)];
  return (
    picked
      .map(
        (g) =>
          `## ${g.number}. ${g.title}\n` +
          planOf(lines, g)
            .cards.map((c) => `[${c.mark}] ${c.must ? "* " : ""}${c.text}`)
            .join("\n"),
      )
      .join("\n\n") || "no results"
  );
}

export async function resultNow(
  root: string,
  a: { result: unknown; now: unknown },
): Promise<string> {
  const sentence = single(a.now, "Now sentence");
  return editGoals(root, (lines, goals) => {
    const g = goalOf(goals, a.result),
      idx: number[] = [];
    for (let i = g.start + 1; i < g.end; i++)
      if (NOW.test(lines[i]!.text)) idx.push(i);
    if (idx.length !== 1)
      fail(`Result ${g.number}: expected exactly one "- **Now:**" line`);
    const l = lines[idx[0]!]!;
    l.text = l.text.match(NOW)![1] + sentence;
    return `result ${g.number} Now: ${sentence}`;
  });
}

export function insightWrite(
  root: string,
  a: { title: unknown; text: unknown },
  date = new Date(),
): string {
  const title = single(a.title, "insight title").replace(/^#+\s*/, "");
  const body = String(a.text ?? "").trim();
  if (!body || body.includes("\0")) fail("insight paragraph must not be empty");
  const slug = title
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60)
    .replace(/-$/, "");
  if (!slug) fail("insight title must contain a letter or number");
  let eol = "\n";
  try {
    eol = readFileSync(goalsFile(root), "utf8").match(/\r\n|\n/)?.[0] || "\n";
  } catch {}
  const rel = path.join(
    "insights",
    `${date.toISOString().slice(0, 10)}-${slug}.md`,
  );
  atomicWrite(
    path.join(root, rel),
    `# ${title}${eol}${eol}${body.replace(/\r\n|\n|\r/g, eol)}${eol}`,
    true,
  );
  return `wrote ${rel.replace(/\\/g, "/")} (insights are permanent: to correct one, write a new one)`;
}

/** Rewrites .board/status.md and keeps the runner's "## Last exchange" section at its end. */
export function statusWrite(root: string, body: unknown): string {
  const text = String(body ?? "")
    .replace(/\r\n/g, "\n")
    .trim();
  if (!text) fail("status must not be empty");
  if (/^## Last exchange/m.test(text))
    fail('leave out "## Last exchange": the board keeps it');
  const lines = text.split("\n").length;
  if (lines > 60) fail(`status has ${lines} lines; keep it under 40`);
  const file = path.join(root, ".board", "status.md");
  let doc = "";
  try {
    doc = readFileSync(file, "utf8");
  } catch {}
  const cut = doc.search(/(^|\n)## Last exchange/);
  const tail = cut >= 0 ? doc.slice(cut).replace(/^\n/, "") : "";
  atomicWrite(file, text + "\n" + (tail ? "\n" + tail : ""));
  return `status written (${lines} lines${tail ? ", last exchange kept" : ""})`;
}

const parseJson = (v: unknown, label: string) => {
  if (v === undefined || v === null || v === "") return undefined;
  if (typeof v !== "string") return v;
  try {
    return JSON.parse(v);
  } catch (e) {
    return fail(`${label} must be JSON: ${e instanceof Error ? e.message : e}`);
  }
};

/** A decision through the board's own validator: real id, real UTC createdAt, the inbox's exact format. */
export function askDecision(
  root: string,
  a: {
    title: unknown;
    question?: unknown;
    options?: unknown;
    questions?: unknown;
    allowNote?: unknown;
    card?: unknown;
    deadline?: unknown;
  },
  project?: string,
  chat?: string,
): string {
  const questions = parseJson(a.questions, "questions") as
    DecisionQuestion[] | undefined;
  const options = (parseJson(a.options, "options") ?? []) as DecisionOption[];
  if (questions && options.length)
    fail(
      "give either questions (a questionnaire) or question with options, not both",
    );
  if (!questions && !options.length)
    fail(
      'give options, e.g. [{"key":"yes","label":"Go ahead"},{"key":"no","label":"Not now"}]',
    );
  const allowNote =
    a.allowNote === undefined
      ? true
      : a.allowNote === true || a.allowNote === "true";
  const d = ask(
    root,
    String(a.title ?? ""),
    String(a.question ?? ""),
    options,
    allowNote,
    a.deadline ? String(a.deadline) : undefined,
    a.card && !project ? String(a.card) : undefined,
    questions,
    undefined,
    project,
    chat,
  );
  return project
    ? `Asked "${d.title}" (${d.id}). The owner can answer in the project. Refer to its title when speaking to the owner.`
    : `asked ${d.id} (created ${d.createdAt}${a.card ? ", linked to its card" : ""}); the owner sees it in the decision inbox; name it as ${d.id} in your answer`;
}

export function decisionAnswerRead(root: string, id: unknown): string {
  const d = readDecision(root, String(id ?? "")),
    ans = wait(root, d.id);
  if (!ans) return `${d.id} "${d.title}": not answered yet`;
  const pick = (key?: string, opts = d.options) =>
    key
      ? `${key}${opts.find((o) => o.key === key) ? ` (${opts.find((o) => o.key === key)!.label})` : ""}`
      : "";
  if ("answers" in ans && ans.answers)
    return (
      `${d.id} "${d.title}" answered ${ans.at}:\n` +
      Object.entries(ans.answers)
        .map(([k, v]) => {
          const q = d.questions?.find((q) => q.key === k);
          return `- ${q?.question ?? k}: ${[pick(v.key, q?.options), v.note].filter(Boolean).join("; ")}`;
        })
        .join("\n")
    );
  return `${d.id} "${d.title}" answered ${ans.at}: ${ans.key === "dismissed" ? "dismissed (drop the question)" : pick(ans.key)}${ans.note ? `; note: ${ans.note}` : ""}`;
}

/** A note to another project: written into its plans/, delivered to its live session, and to its harness inbox. */
export async function noteToProject(
  raysRoot: string,
  from: string,
  a: { to: unknown; slug: unknown; text: unknown },
): Promise<string> {
  const to = String(a.to ?? ""),
    slug = String(a.slug ?? "").trim(),
    body = String(a.text ?? "").trim();
  if (!/^[a-z0-9-]+$/.test(to)) fail("to must be a project name");
  if (to === from) fail("that is this project");
  if (!/^[a-z0-9-]{2,60}$/i.test(slug))
    fail("slug must be 2-60 letters, digits or -");
  if (!body) fail("note text must not be empty");
  const r = await sendNote(raysRoot, to, from, slug, body);
  let harness = false;
  if (existsSync(path.join(raysRoot, to, ".board", "harness.json"))) {
    enqueue(raysRoot, to, {
      at: new Date().toISOString(),
      kind: "note",
      text: `From ${from}: ${body.split(/\r?\n/)[0]!.slice(0, 300)} (note: plans/${path.basename(r.file)})`,
      ref: path.basename(r.file),
    });
    harness = true;
  }
  return `note written to ${to} (${path.basename(r.file)}); delivered: ${harness ? "its harness inbox" : r.delivered === "inbox" ? "its live session" : "on its next start"}`;
}

export const scratchDir = (root: string) => {
  const d = path.join(root, ".board", "scratch");
  if (!existsSync(path.join(d, ".gitignore"))) {
    mkdirSync(d, { recursive: true });
    writeFileSync(path.join(d, ".gitignore"), "*\n");
  }
  return d;
};
export const isFile = (f: string) => {
  try {
    return statSync(f).isFile();
  } catch {
    return false;
  }
};

/** Moves the card a task is linked to (its text starts with the task's card prefix), in whichever result holds it. */
export function resolveTaskCard(root: string, prefix: string) {
  const file = goalsFile(root);
  if (!existsSync(file)) fail("GOALS.md not found in the project folder");
  const p = String(prefix ?? "")
    .trim()
    .replace(/^\* /, "");
  if (!p) fail("supply the exact text or a unique card prefix");
  const lines = linesOf(readFileSync(file, "utf8"));
  const matches = goalsOf(lines).flatMap((g) =>
    planOf(lines, g)
      .cards.filter((c) => c.text.startsWith(p))
      .map((card) => ({ result: g.number, card })),
  );
  if (matches.length !== 1)
    fail(
      `card ${JSON.stringify(p)}: ${matches.length ? "ambiguous prefix" : "not found"}`,
    );
  return matches[0]!;
}

export async function markTaskCard(
  root: string,
  prefix: string,
  mark: "running" | "done" | "open",
  proof?: string,
  expectedAcceptance?: string,
): Promise<string> {
  const { result, card } = resolveTaskCard(root, prefix);
  if (card.mark === MARK[mark] && !proof)
    return `result ${result}: card already [${card.mark}]`;
  return cardMark(root, {
    result,
    card: card.text,
    mark,
    proof,
    expectedAcceptance,
  });
}
