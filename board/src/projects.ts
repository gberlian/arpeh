import { lstatSync } from "node:fs";
import { workspaceDisplayName } from "./workspace-settings.ts";
import { safeUnder } from "./docs-page.ts";
import { cardTabs, type CardTab } from "./card-modal.ts";
/** Projects view (owner 25 Nov, coordinator docs/goals/rpm-board/SPEC-project-page.md): every ray as a
 * project with its RPM, plan steps as kanban cards, and for each card the handoff jobs behind it. */
import { projectRepos, type RepoRow } from "./repos-tab.ts";
import { projectServices, type ServiceRow } from "./services-tab.ts";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
  realpathSync,
  renameSync,
  rmSync,
} from "node:fs";
import path from "node:path";
import { taskLane } from "./card-lane.ts";
import { boardTasks } from "./board-tasks.ts";
import { syncPlanCardsIfChanged } from "./plan-cards.ts";
import {
  parseRpm,
  setStepMark,
  setStepProof,
  type Rpm,
  type Step,
} from "./rpm.ts";
import { makeRayCard, expandHandoff } from "./ray-goals-api.ts";
import { newestResume } from "./board.ts";
import type { InboxItem } from "./decisions.ts";
import { projectDocTree, type DocTree, listDocs } from "./docs-page.ts";
import { projectLibrary, type Library } from "./library.ts";
import { ledgerRay, type LedgerJob } from "./goals.ts";
import { proofLinks, readFloor, queueInfo } from "./project-arpe.ts";
import type { ReplyDiff } from "./reply-diffs.ts";
import { pickupPreview, type Card } from "./pickup.ts";

export const validRayName = (s: string) => /^[a-zA-Z0-9][\w.-]{0,63}$/.test(s);
const mtime = (p: string) => {
  try {
    return statSync(p).mtimeMs;
  } catch {
    return 0;
  }
};
const isFile = (p: string) => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};

export type ProjectRow = {
  ray: string;
  name: string;
  vision: string;
  running: boolean;
  lastActivity: number;
  created: number;
  results: {
    id: string;
    title: string;
    done: number;
    passing: number;
    total: number;
    now: boolean;
  }[];
};

export function projectRays(root: string): string[] {
  return projectNames(root);
}

export function readRpm(root: string, ray: string): Rpm {
  const file = path.join(root, ray, "GOALS.md");
  const rpm = isFile(file)
    ? parseRpm(readFileSync(file, "utf8"), ray)
    : { name: ray, vision: "", purpose: "", roles: "", week: "", results: [] };
  if (!rpm.vision) {
    // Older rays without an RPM header: the README's first paragraph stands in for the vision line.
    try {
      const readme = readFileSync(path.join(root, ray, "README.md"), "utf8");
      rpm.vision =
        readme
          .split(/\r?\n\r?\n/)
          .map((p) => p.trim())
          .find((p) => p && !/^[#|>`<-]/.test(p))
          ?.replace(/\s+/g, " ")
          .replace(/\*\*|`/g, "")
          .slice(0, 240) ?? "";
    } catch {}
  }
  rpm.vision = rpm.vision.replace(
    /^(?:Ultimate\s+)?(?:Mission|Vision)\s*:\s*/i,
    "",
  );
  return rpm;
}

/** A project with a .board/hidden file is left off the daily board; folder and history stay (owner 1 Dec: Ship v1). */
export function isHiddenProject(root: string, ray: string): boolean {
  return isFile(path.join(root, ray, ".board", "hidden"));
}

/** The tree needs only the names and order. Don't read all cards just to
 * count them here: each workspace branch already lists its own cards. */
export function workspaceRows(
  root: string,
  includeHidden = false,
  mine: string[] | null = null,
) {
  const rows = projectRays(root)
    .filter(
      (ray) =>
        (!mine || mine.includes(ray)) &&
        (includeHidden || !isHiddenProject(root, ray)),
    )
    .map((ray) => {
      syncPlanCardsIfChanged(root, ray);
      const rpm = readRpm(root, ray);
      const resume = newestResume(ray, root);
      const files = Math.max(
        mtime(path.join(root, ray, "GOALS.md")),
        mtime(path.join(root, ray, "README.md")),
        resume ? mtime(resume) : 0,
      );
      const lastActivity = files;
      let created = 0;
      try {
        const st = statSync(path.join(root, ray));
        created = st.birthtimeMs || st.ctimeMs;
      } catch {}
      return {
        ray,
        name: workspaceDisplayName(path.join(root, ray)) ?? rpm.name,
        rpm,
        lastActivity,
        created,
      };
    });
  // Owner 28 Nov: newest on top; 29 Nov: the row shows its last activity, so the project that moved last is on top.
  return rows.sort(
    (a, b) =>
      (b.lastActivity ?? 0) - (a.lastActivity ?? 0) ||
      b.created - a.created ||
      a.ray.localeCompare(b.ray),
  );
}

/** results[].passing (and done) count the result's requirement cards whose check ran and passed (taskLane); total
 * counts its live cards. The cards are the one source: GOALS.md plan lines are synced to them first (plan-cards.ts). */
export function listProjects(
  root: string,
  running: string[],
  now = Date.now(),
  includeHidden = false,
): ProjectRow[] {
  const live = new Set(running.map((r) => r.toLowerCase()));
  return workspaceRows(root, includeHidden).map(({ rpm, ray, ...row }) => {
    return {
      ...row,
      ray,
      vision: rpm.vision,
      running: live.has(ray.toLowerCase()),
      results: rpm.results.map((r) => {
        const cards = boardTasks(root, ray, r.id),
          passing = cards.filter((t) => taskLane(t) === "passing").length;
        return {
          id: r.id,
          title: r.title,
          done: passing,
          passing,
          total: cards.length,
          now: r.steps.some((x) => x.mark === "~"),
        };
      }),
    };
  });
}

const ACTIVE = new Set(["sending", "running", "waiting", "queued", "stale"]);
const STOP = new Set([
  "with",
  "from",
  "that",
  "this",
  "then",
  "into",
  "each",
  "they",
  "their",
  "have",
  "will",
  "until",
  "after",
  "before",
  "about",
  "more",
  "less",
  "only",
  "same",
  "than",
  "when",
  "where",
  "which",
  "while",
  "work",
  "done",
  "handoff",
  "session",
  "owner",
  "agent",
  "test",
  "tests",
  "make",
  "made",
  "next",
  "first",
  "file",
  "files",
]);
// 2 Dec: stepScore tokenised every step and every job's request again for each job x card pair (most of a card
// sync); the words of a text are kept.
const tokenMemo = new Map<string, string[]>();
const tokens = (s: string) => {
  const key = String(s ?? ""),
    hit = tokenMemo.get(key);
  if (hit) return hit;
  const words = [
    ...new Set(
      key
        .toLowerCase()
        .replace(/([a-z])([A-Z])/g, "$1 $2")
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 4 && !STOP.has(w) && !/^\d+$/.test(w)),
    ),
  ];
  if (tokenMemo.size > 50_000) tokenMemo.clear();
  tokenMemo.set(key, words);
  return words;
};

export type JobCard = {
  name: string;
  state: string;
  minutes: number;
  promptPreview: string | null;
  replyPreview: string | null;
  conversationUrl: string | null;
  appliedCommit: string | null;
  appliedTo: string | null;
  supersedeReason: string | null;
  replyDiff: { label: string; link: string | null } | null;
  startedAt: string | null;
  finishedAt: string | null;
  failureReason: string | null;
  images: string[];
  queuePosition?: number | null;
  waitReason?: string | null;
  queuePositionEstimated?: boolean;
  /** How the job reached this card: the step names it, its prompt tags this result ('goal: N'), or shared words only. */
  link?: "named" | "tagged" | "words";
};
export type Column = "planned" | "running" | "done";
/** Why a card sits where it does: an applied job, an active job, a failed job, or only its checkbox. */
export type CardCause = {
  kind: "applied" | "active" | "failed";
  job: string;
  reason: string | null;
  explicit?: boolean;
} | null;

/** The result number a job's prompt tags in its first lines ('goal: 3', 'Goal: #3 Title'), if any. */
export function taggedResult(promptPreview: string | null): string | null {
  for (const line of String(promptPreview ?? "")
    .split(/\r?\n/)
    .slice(0, 12)) {
    const m = /^\s*(?:[-*]\s*)?(?:goal|result)\s*:\s*#?(\d+)\b/i.exec(line);
    if (m) return m[1]!;
  }
  return null;
}
/** Outcome steps (a measured or lived result, not a piece of work) are ticked by people, never by a job. */
export const outcomeStep = (text: string) =>
  /\b(?:a (?:full )?(?:day|week|month|round)\b|for (?:a |one )?(?:full )?(?:day|week|month)|stays? (?:above|below|under)|no (?:\w+ ){0,2}(?:errors?|crash(?:es)?|misplaced)|tested\b|measures?\b|says? it|green on|wants? another|people (?:share|come back))/i.test(
    text,
  );
export type StepCard = Step & {
  column: Column;
  cause: CardCause;
  jobs: JobCard[];
  proofLinks?: ReturnType<typeof proofLinks>;
  modalTabs?: CardTab[];
  missingProof?: boolean;
  decisionItem?: InboxItem;
  pickedUpAt?: string;
};
export type ProjectResult = Rpm["results"][number] & { cards: StepCard[] };
export type ProjectDetail = Omit<Rpm, "results"> & {
  ray: string;
  running: boolean;
  handoffs: { name: string; applied: string | null; [key: string]: unknown }[];
  results: ProjectResult[];
  docs: { label: string; href: string }[];
  docTree: DocTree[];
  library: Library;
  decisionInbox: InboxItem[];
  repos: RepoRow[];
  services: ServiceRow[];
  editEnabled: boolean;
  ledgerError: string | null;
  floor?: number | null;
  activeJobs?: number;
  queuedJobs?: number;
  nextCard: Card | null;
  pickupStatus: string | null;
};

/** Score how well a job matches a step: distinctive words of its name weigh most (the ray's own name
 * never counts), then words from the first lines of its request. 100 = the step names the job. */
export function stepScore(
  step: Pick<Step, "raw">,
  job: Pick<LedgerJob, "name" | "promptPreview">,
  ray = "",
): number {
  const text = step.raw.toLowerCase();
  if (text.includes(job.name.toLowerCase())) return 100;
  const own = new Set(tokens(ray));
  const stepWords = new Set(tokens(step.raw).filter((w) => !own.has(w)));
  const nameHits = tokens(job.name).filter(
    (w) =>
      !own.has(w) &&
      (stepWords.has(w) ||
        stepWords.has(w + "s") ||
        stepWords.has(w.replace(/s$/, ""))),
  ).length;
  const promptHits = tokens(
    String(job.promptPreview ?? "")
      .split(/\r?\n/)
      .slice(0, 8)
      .join(" "),
  ).filter((w) => !own.has(w) && stepWords.has(w)).length;
  return nameHits >= 1
    ? nameHits * 3 + promptHits
    : promptHits >= 4
      ? promptHits
      : 0;
}

/** Images a job returned, as rays-root-relative paths for /board/doc-asset (at most 12). */
// 1 Dec: the walk ran for every job on every page build; a reply folder rarely changes, so its answer is kept
// until the folder's own modification time moves.
const imageCache = new Map<
  string,
  { mtime: number; at: number; images: string[] }
>();
export function jobImages(root: string, ray: string, job: string): string[] {
  const base = path.join(root, ray, ".docs", "chatgpt", "small", `zip-${job}`);
  let mtime = -1;
  try {
    mtime = statSync(base).mtimeMs;
  } catch {
    return [];
  }
  const hit = imageCache.get(base);
  if (hit && hit.mtime === mtime && Date.now() - hit.at < 600_000)
    return hit.images;
  const images = walkImages(root, base);
  imageCache.set(base, { mtime, at: Date.now(), images });
  return images;
}
function walkImages(root: string, base: string): string[] {
  const out: string[] = [];
  const walk = (dir: string, depth: number) => {
    if (depth > 4 || out.length >= 12) return;
    let entries: import("node:fs").Dirent[] = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (out.length >= 12) return;
      if (e.name.startsWith(".") || e.name === "node_modules") continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, depth + 1);
      else if (/\.(png|jpe?g|gif|webp)$/i.test(e.name))
        out.push(path.relative(root, p).replace(/\\/g, "/"));
    }
  };
  walk(base, 0);
  return out;
}

// 2 Dec: every project build read up to 150 markers from disk (a third of a warm build). A commit marker never
// changes once written; a missing or non-commit marker is looked at again after two minutes.
const markerMemo = new Map<string, { at: number; value: string | null }>();
export function appliedMarker(
  root: string,
  ray: string,
  job: string,
): string | null {
  const file = path.join(
    root,
    ray,
    ".docs",
    "chatgpt",
    "small",
    `zip-${job}`,
    ".applied",
  );
  const hit = markerMemo.get(file);
  if (
    hit &&
    (hit.value || Date.now() - hit.at < 120_000) &&
    process.env.NODE_ENV !== "test"
  )
    return hit.value;
  let value: string | null = null;
  try {
    value =
      /^[0-9a-f]{7,40}\b/i.exec(readFileSync(file, "utf8").trim())?.[0] ?? null;
  } catch {}
  if (markerMemo.size > 50_000) markerMemo.clear();
  markerMemo.set(file, { at: Date.now(), value });
  return value;
}

function jobCard(
  root: string,
  ray: string,
  j: LedgerJob & { replyDiff?: ReplyDiff },
): JobCard {
  const d = j.replyDiff;
  return {
    name: j.name,
    state: j.state,
    minutes: j.minutes,
    promptPreview: j.promptPreview,
    replyPreview: j.replyPreview,
    conversationUrl:
      j.conversationUrl &&
      /^https:\/\/(chatgpt\.com|chat\.openai\.com)\/c\/[\w-]+\/?$/.test(
        j.conversationUrl,
      )
        ? j.conversationUrl
        : null,
    appliedCommit: j.appliedCommit ?? appliedMarker(root, ray, j.name),
    appliedTo: j.appliedTo,
    supersedeReason: j.supersedeReason,
    replyDiff: d
      ? {
          label: `+${d.plus} −${d.minus} in ${d.files} file${d.files === 1 ? "" : "s"}`,
          link: d.link,
        }
      : null,
    startedAt: j.startedAt,
    finishedAt: j.finishedAt,
    failureReason: j.failureReason,
    images: jobImages(root, ray, j.name),
  };
}

const FAILED = new Set(["failed", "dead", "done-zip-missing"]);
const when = (j: Pick<JobCard, "state" | "startedAt" | "finishedAt">) => {
  const t = Math.max(
    Date.parse(j.startedAt ?? "") || 0,
    Date.parse(j.finishedAt ?? "") || 0,
  );
  // A job still waiting for its first send has no times yet: it is the newest thing on the card.
  return t || (ACTIVE.has(j.state) ? Number.MAX_SAFE_INTEGER : 0);
};

/** A card's column from its linked jobs (owner 25 Nov: cards stuck in running after their job was applied
 * or failed). Any applied job -> done; else the newest job decides: active -> running, failed/dead/zip
 * missing -> planned with a failure; otherwise the checkbox. A ticked [x] stays done. */
export function deriveCard(
  mark: Step["mark"],
  jobs: Pick<
    JobCard,
    | "name"
    | "state"
    | "appliedCommit"
    | "startedAt"
    | "finishedAt"
    | "failureReason"
    | "link"
  >[],
): { column: Column; cause: CardCause } {
  const byMark: Column =
    mark === "x" ? "done" : mark === "~" ? "running" : "planned";
  const isApplied = (j: (typeof jobs)[number]) =>
    j.state === "applied" ||
    Boolean(j.appliedCommit && j.state !== "superseded");
  const explicit = (j: (typeof jobs)[number]) =>
    j.link === "named" || j.link === "tagged";
  const applied =
    jobs.find((j) => isApplied(j) && explicit(j)) ?? jobs.find(isApplied);
  if (applied)
    return {
      column: "done",
      cause: {
        kind: "applied",
        job: applied.name,
        reason: applied.appliedCommit,
        explicit: explicit(applied),
      },
    };
  if (mark === "x" || !jobs.length) return { column: byMark, cause: null };
  const latest = jobs.reduce((a, b) => (when(b) > when(a) ? b : a));
  if (ACTIVE.has(latest.state))
    return {
      column: "running",
      cause: {
        kind: "active",
        job: latest.name,
        reason: null,
        explicit: explicit(latest),
      },
    };
  if (FAILED.has(latest.state))
    return {
      column: "planned",
      cause: {
        kind: "failed",
        job: latest.name,
        reason:
          latest.failureReason ||
          (latest.state === "done-zip-missing" ? "zip-missing" : latest.state),
      },
    };
  return { column: byMark, cause: null };
}

export type MarkChange = {
  ray: string;
  result: string;
  index: number;
  step: string;
  from: Step["mark"];
  to: Step["mark"];
  why: string;
};
/** Write the derived columns back into GOALS.md text: tick [x] where a job was applied, set [~] where a
 * job is active (unless the current [~] has its own active job), and keep one [~] per result by moving
 * it only when a linked job actually runs; the Stop hook offers the next unchecked step. Only explicit links write (the step names the job, or its prompt
 * tags this result as 'goal: N'); word-overlap matches show on the card but never write, and outcome
 * steps are never ticked by a job. Pure; returns the new text and changes. */
export function syncMarks(
  md: string,
  ray: string,
  results: Pick<ProjectResult, "id" | "cards">[],
): { md: string; changes: MarkChange[] } {
  const changes: MarkChange[] = [];
  const marksOf = (text: string, id: string) =>
    parseRpm(text, ray).results.find((r) => r.id === id)?.steps ?? [];
  for (const r of results) {
    const before = marksOf(md, r.id);
    if (
      before.length !== r.cards.length ||
      before.some((s, i) => s.raw !== r.cards[i]!.raw)
    )
      continue; // file moved on: next tick
    const why = new Map<number, string>();
    for (const c of r.cards)
      if (
        c.cause?.kind === "applied" &&
        c.cause.explicit &&
        !c.shared &&
        !outcomeStep(c.raw) &&
        before[c.index]!.mark !== "x"
      ) {
        md = setStepMark(md, r.id, c.index, "x");
        if (
          !before[c.index]!.proof &&
          c.cause.reason &&
          /^[0-9a-f]{7,40}$/i.test(c.cause.reason)
        )
          md = setStepProof(md, r.id, c.index, `[commit ${c.cause.reason}]`);
        why.set(
          c.index,
          `${c.cause.job} applied ${c.cause.reason ?? ""}`.trim(),
        );
      }
    let now = marksOf(md, r.id);
    const tilde = now.findIndex((s) => s.mark === "~");
    const active = r.cards.filter(
      (c) =>
        c.cause?.kind === "active" &&
        c.cause.explicit &&
        now[c.index]!.mark === " ",
    );
    if (
      active.length &&
      (tilde < 0 ||
        (!r.cards[tilde]?.pickedUpAt &&
          r.cards[tilde]?.cause?.kind !== "active"))
    ) {
      const c = active[0]!;
      md = setStepMark(md, r.id, c.index, "~");
      why.set(
        c.index,
        `${c.cause!.job} ${r.cards[c.index]!.jobs.find((j) => j.name === c.cause!.job)?.state ?? "active"}`,
      );
      if (tilde >= 0) why.set(tilde, `[~] moved to step ${c.index + 1}`);
    }
    now = marksOf(md, r.id);
    for (const s of now)
      if (s.mark !== before[s.index]!.mark)
        changes.push({
          ray,
          result: r.id,
          index: s.index,
          step: s.text,
          from: before[s.index]!.mark,
          to: s.mark,
          why: why.get(s.index) ?? "",
        });
  }
  return { md, changes };
}

/** One write-back pass for a ray: derive its cards, rewrite GOALS.md only when a mark changes. */
export function syncProject(
  root: string,
  ray: string,
  jobs: LedgerJob[],
): MarkChange[] {
  const detail = projectDetail(
    root,
    ray,
    [],
    jobs,
    null,
    false,
    null,
    null,
    [],
    { lite: true },
  );
  const file = path.join(root, ray, "GOALS.md");
  if (!isFile(file)) return [];
  let changes: MarkChange[] = [];
  const { changes: planned } = syncMarks(
    readFileSync(file, "utf8"),
    ray,
    detail.results,
  );
  if (!planned.length) return [];
  writeGoals(root, ray, (md) => {
    const out = syncMarks(md, ray, detail.results);
    changes = out.changes;
    return out.md;
  });
  return changes;
}

// 1 Dec: the document list, document tree and library walk every folder of the project (titles, real paths,
// sizes) and were rebuilt on each page build; they are kept 20 s per project (off in tests).
const FOLDER_MEMO_MS = process.env.NODE_ENV === "test" ? 0 : 20_000;
// 2 Dec: an expired entry is answered at once and rebuilt in its own timer turn, so one page build never also
// walks the folders.
const folderMemo = new Map<
  string,
  { at: number; value: unknown; rebuilding?: boolean }
>();
/** Any write may change a folder listing: the board clears the memo on every POST. */
export function clearFolderMemo(): void {
  folderMemo.clear();
  nameChecks.clear();
}
function memo<T>(key: string, build: () => T): T {
  if (FOLDER_MEMO_MS <= 0) return build();
  const hit = folderMemo.get(key);
  if (hit && Date.now() - hit.at < FOLDER_MEMO_MS) return hit.value as T;
  if (hit) {
    if (!hit.rebuilding) {
      hit.rebuilding = true;
      setTimeout(() => {
        try {
          folderMemo.set(key, { at: Date.now(), value: build() });
        } catch {
          hit.rebuilding = false;
        }
      }, 0);
    }
    return hit.value as T;
  }
  const value = build();
  folderMemo.set(key, { at: Date.now(), value });
  return value;
}

export function projectDetail(
  root: string,
  ray: string,
  running: string[],
  jobs: LedgerJob[],
  ledgerError: string | null,
  editEnabled: boolean,
  fleetLimit: number | null = null,
  effectiveFloor: number | null = null,
  decisions: InboxItem[] = [],
  opts: { lite?: boolean; privateEnabled?: boolean } = {},
): ProjectDetail {
  const privateEnabled = opts.privateEnabled ?? false;
  const rpm = readRpm(root, ray);
  const preview = privateEnabled
    ? pickupPreview(path.join(root, ray), { root })
    : { picked: [], nextCard: null, pickupStatus: null };
  const card = makeRayCard(root, ray, jobs, ledgerError);
  const own = jobs.filter(
    (j) => ledgerRay(j)?.toLowerCase() === ray.toLowerCase(),
  );
  const floor = privateEnabled
    ? (readFloor(root, ray) ?? effectiveFloor)
    : null;
  const activeJobs = own.filter((j) =>
    ["sending", "running", "waiting"].includes(j.state),
  ).length;
  const queuedJobs = own.filter((j) => j.state === "queued").length;
  const results: ProjectResult[] = rpm.results.map((r) => ({
    ...r,
    cards: r.steps.map((s): StepCard => ({
      ...s,
      column: s.mark === "x" ? "done" : s.mark === "~" ? "running" : "planned",
      cause: null,
      jobs: [],
    })),
  }));
  // Each job goes to one card at most: its best-scoring step. A job its result already claims needs one
  // shared word; a job no result claims needs two distinctive name words (or one plus its request).
  for (const group of card.groups)
    for (const j of group.jobs) {
      let best: StepCard | null = null,
        score = 0;
      for (const r of results) {
        if (group.goalId && r.id !== group.goalId) continue;
        for (const c of r.cards) {
          const v = stepScore(c, j, ray);
          if (v > score) {
            score = v;
            best = c;
          }
        }
      }
      if (best && score >= (group.goalId ? 1 : 6)) {
        const owner = results.find((r) => r.cards.includes(best!))!;
        best.jobs.push({
          ...jobCard(root, ray, j),
          ...queueInfo(j, own, floor, jobs, fleetLimit, { root, ray }),
          link:
            score >= 100
              ? "named"
              : taggedResult(j.promptPreview) === owner.id
                ? "tagged"
                : "words",
        });
      }
    }
  for (const r of results)
    for (const c of r.cards) {
      Object.assign(c, deriveCard(c.mark, c.jobs));
      // An applied handoff proves the agent part, not completion of the owner part.
      if (c.shared && c.mark !== "x" && c.column === "done")
        c.column = c.mark === "~" ? "running" : "planned";
      c.proofLinks = proofLinks(ray, c.proof, root);
      c.modalTabs = cardTabs(ray, c.proofs, root);
      if (c.decision)
        c.decisionItem = decisions.find(
          (d) => d.ray === ray && d.id === c.decision,
        );
      c.missingProof = c.mark === "x" && !c.proof;
      const picked = preview.picked.find(
        (p) =>
          p.card.result === r.id &&
          p.card.index === c.index &&
          p.card.raw === c.raw,
      );
      if (picked) c.pickedUpAt = picked.at;
    }
  const rel = (...p: string[]) => [ray, ...p].join("/");
  const doc = (label: string, r: string) => ({
    label,
    href: `/board/doc?path=${encodeURIComponent(r)}`,
  });
  const docs: { label: string; href: string }[] = [];
  if (isFile(path.join(root, ray, "README.md")))
    docs.push(doc("README", rel("README.md")));
  if (isFile(path.join(root, ray, "GOALS.md")))
    docs.push(doc("GOALS", rel("GOALS.md")));
  const resume = newestResume(ray, root);
  if (resume) docs.push(doc("Resume", rel("plans", path.basename(resume))));
  // Card sync needs only the cards: skip the documents, library, repos and services (1 Dec: they made each sync
  // of every project take seconds).
  const listed = opts.lite
    ? ({
        decisions: [],
        goals: [],
        changes: [],
        books: [],
      } as unknown as ReturnType<typeof listDocs>)
    : memo("docs|" + root + "|" + ray, () => listDocs(root, ray));
  if (listed.decisions.length)
    docs.push({
      label: `Decisions (${listed.decisions.length})`,
      href: `/board/decisions?p=${encodeURIComponent(ray)}`,
    });
  if (listed.goals.length + listed.changes.length)
    docs.push({
      label: "Documents",
      href: `/board/docs?p=${encodeURIComponent(ray)}`,
    });
  for (const b of listed.books)
    docs.push(doc("Books: " + b.rel.split("/").pop()!, b.rel));
  const live = running.some((r) => r.toLowerCase() === ray.toLowerCase());
  // Owner 26 Nov: a Handoffs tab "so we can figure out which one missed or failed".
  // 2 Dec: the applied marker is read only for the 150 handoffs shown, not for each of a project's thousands of jobs
  // (card sync read them all every minute); card sync needs no handoff list.
  const handoffs = opts.lite
    ? []
    : own
        .map((j) => ({
          name: j.name,
          state: j.state,
          minutes: j.minutes ?? null,
          startedAt: j.startedAt ?? null,
          finishedAt: j.finishedAt ?? null,
          failureReason: j.failureReason ?? null,
          appliedCommit: j.appliedCommit,
          supersede: j.supersedeReason ?? null,
        }))
        .sort((x, y) =>
          String(y.finishedAt ?? y.startedAt ?? "").localeCompare(
            String(x.finishedAt ?? x.startedAt ?? ""),
          ),
        )
        .slice(0, 150)
        .map(({ appliedCommit, ...h }) => ({
          ...h,
          applied: appliedCommit ?? appliedMarker(root, ray, h.name) ?? null,
        }));
  return {
    ...rpm,
    name: workspaceDisplayName(path.join(root, ray)) ?? rpm.name,
    ray,
    handoffs,
    running: live,
    results,
    docs,
    docTree: opts.lite
      ? []
      : memo("tree|" + root + "|" + ray, () => projectDocTree(root, ray)),
    library: opts.lite
      ? ({} as Library)
      : memo("lib|" + root + "|" + ray, () => projectLibrary(root, ray)),
    decisionInbox: decisions.filter((d) => d.ray === ray),
    repos: opts.lite ? [] : projectRepos(root, ray),
    services: opts.lite ? [] : projectServices(root, ray),
    editEnabled,
    ledgerError,
    floor,
    activeJobs,
    queuedJobs,
    nextCard: preview.nextCard,
    pickupStatus: preview.pickupStatus,
  };
}

/** Full request and reply for the card panel (bounded). */
export function jobTexts(root: string, ray: string, job: LedgerJob) {
  const x = expandHandoff(root, ray, job);
  return { prompt: x.prompt, reply: x.reply };
}

/** Create <project root>/<name> with README.md and GOALS.md; refuses an existing folder. */
export function createProject(
  root: string,
  name: string,
  files: { goals: string; readme: string },
): string {
  if (!validName(name)) throw new Error("invalid name");
  const dir = path.join(root, name);
  if (existsSync(dir)) throw new Error("exists");
  const realRoot = realpathSync(root);
  mkdirSync(dir);
  if (path.relative(realRoot, realpathSync(dir)).includes(".."))
    throw new Error("unsafe");
  writeFileSync(path.join(dir, "GOALS.md"), files.goals, { flag: "wx" });
  writeFileSync(path.join(dir, "README.md"), files.readme, { flag: "wx" });
  return dir;
}

/** Atomic GOALS.md rewrite under the rays root (last write wins). */
export function writeGoals(
  root: string,
  ray: string,
  edit: (md: string) => string,
): void {
  if (!validRayName(ray)) throw new Error("invalid ray");
  const file = path.join(root, ray, "GOALS.md");
  const realRoot = realpathSync(root),
    target = realpathSync(file);
  const rel = path.relative(realRoot, target);
  if (
    !rel ||
    rel.startsWith("..") ||
    path.isAbsolute(rel) ||
    !statSync(target).isFile()
  )
    throw new Error("unsafe GOALS.md path");
  const updated = edit(readFileSync(target, "utf8"));
  const temp = target + "." + process.pid + ".tmp";
  try {
    writeFileSync(temp, updated, { flag: "wx" });
    renameSync(temp, target);
  } finally {
    rmSync(temp, { force: true });
  }
}

export const validName = (name: string) =>
  /^[a-z][a-z0-9-]{0,63}$/.test(name) &&
  !/^(con|prn|aux|nul|com[0-9]|lpt[0-9]|tools|templates|docs|plans|decisions|insights|handoffs)$/.test(
    name,
  );
/** The folder name a typed project name becomes: "My Project_2" -> "my-project-2". */
export const projectSlug = (typed: string) =>
  typed
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/^[0-9-]+/, "")
    .slice(0, 64)
    .replace(/-+$/, "");
// 6 Dec: projectNames runs on every request and timer, and each name's check is a realpath walk of several lstat
// calls: about 10 ms a call over 41 projects, 0.5 s inside the all-projects decision list. A name's check is kept
// 2 s (off in tests); the root folder is read on every call, so a new or removed project shows at once.
// Idle CPU (7 Dec): nearly every request lists the workspaces, and each check is two realpaths and four stats per folder.
// A board write clears it (clearFolderMemo); a workspace made outside the board shows within this time.
const NAME_CHECK_MS = process.env.NODE_ENV === "test" ? 0 : 30_000;
const nameChecks = new Map<string, { at: number; ok: boolean }>();
export function projectNames(root: string): string[] {
  try {
    const now = Date.now();
    return readdirSync(root, { withFileTypes: true })
      .filter((e) => {
        if (!e.isDirectory() || !validName(e.name)) return false;
        const key = root + "\0" + e.name,
          hit = nameChecks.get(key);
        if (hit && now - hit.at < NAME_CHECK_MS) return hit.ok;
        const ok = !!safeGoals(root, e.name);
        if (NAME_CHECK_MS > 0) nameChecks.set(key, { at: now, ok });
        return ok;
      })
      .map((e) => e.name)
      .sort();
  } catch {
    return [];
  }
}
function safeGoals(root: string, name: string): string | null {
  if (!validName(name)) return null;
  const p = safeUnder(root, `${name}/GOALS.md`);
  try {
    return p &&
      !lstatSync(path.join(root, name)).isSymbolicLink() &&
      !lstatSync(path.join(root, name, "GOALS.md")).isSymbolicLink() &&
      lstatSync(p).isFile() &&
      statSync(p).size < 4 * 1024 * 1024
      ? p
      : null;
  } catch {
    return null;
  }
}
