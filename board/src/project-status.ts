/** A project's live status (owner 7 Dec: "index.html always represents the entire project status dynamically"). The
 * project's summary page fetches it on load, and a requirement's check can be one line against it:
 *
 *   GET /api/rays/<ray>/projects/<id>/status
 *   curl -s http://127.0.0.1:5195/api/rays/<ray>/projects/<id>/status | jq -e '.services | all(.ok)'
 *
 * It reports the repository's head commit, the package name and version with the version published on npm, the
 * number of Markdown documents and their words, each address of the project with its HTTP status, and the last
 * check results. Nothing here waits on the network: npm answers and address probes are cached and refreshed in the
 * background, so the first call may report them as not known yet (null). */
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { boardTasks } from "./board-tasks.ts";
import { taskLane, taskResult } from "./card-lane.ts";
import {
  getBoardProject,
  projectCodeRepository,
  projectPreviewAddresses,
} from "./delivery-projects.ts";
import { gitQueued } from "./git-queue.ts";
import { lastTurnChecks } from "./turn-checks.ts";

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;
const NPM_TTL_MS = 30 * 60_000,
  PROBE_TTL_MS = 30_000,
  DOCS_TTL_MS = 60_000,
  PROBE_TIMEOUT_MS = 4000;

type Cached<T> = { at: number; value: T; pending?: Promise<void> };
const npmCache = new Map<string, Cached<string | null>>();
const probeCache = new Map<
  string,
  Cached<{ status: number | null; ms: number | null }>
>();
const docsCache = new Map<
  string,
  Cached<{ count: number; words: number }> & { head: string }
>();

/** Serve the cached value at once; refresh it in the background when it is older than ttl (stale-while-revalidate). */
function cached<T>(
  cache: Map<string, Cached<T>>,
  key: string,
  ttl: number,
  load: () => Promise<T>,
  empty: T,
  now = Date.now(),
) {
  const hit = cache.get(key);
  if (!hit || (now - hit.at > ttl && !hit.pending)) {
    const entry: Cached<T> = hit ?? { at: 0, value: empty };
    entry.pending = load()
      .then(
        (value) => {
          entry.value = value;
          entry.at = Date.now();
        },
        () => {
          entry.at = Date.now();
        },
      )
      .finally(() => {
        entry.pending = undefined;
      });
    cache.set(key, entry);
    return { value: entry.value, at: entry.at, pending: entry.pending };
  }
  return { value: hit.value, at: hit.at, pending: hit.pending };
}

/** Markdown files in the repository (tracked and untracked, ignored ones left out) and the words in them. */
async function documents(repo: string, head: string) {
  const hit = docsCache.get(repo);
  if (hit && hit.head === head && Date.now() - hit.at < DOCS_TTL_MS)
    return hit.value;
  const listed = await gitQueued(
    repo,
    [
      "ls-files",
      "--cached",
      "--others",
      "--exclude-standard",
      "-z",
      "--",
      "*.md",
      "*.markdown",
    ],
    { maxBuffer: 32 * 1024 * 1024 },
  );
  const files = listed.status
    ? []
    : [...new Set(listed.stdout.split("\0").filter(Boolean))];
  let count = 0,
    words = 0;
  for (const name of files) {
    const file = path.join(repo, name);
    try {
      if (statSync(file).size > 4 * 1024 * 1024) continue;
      // Words, not Markdown marks: a run of letters or digits (with ' and - inside) is one word.
      words +=
        readFileSync(file, "utf8").match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)
          ?.length ?? 0;
      count++;
    } catch {}
  }
  const value = { count, words };
  docsCache.set(repo, { at: Date.now(), value, head });
  return value;
}

async function headCommit(repo: string) {
  const log = await gitQueued(repo, [
    "log",
    "-1",
    "--format=%h%x00%H%x00%cI%x00%s",
  ]);
  const branch = await gitQueued(repo, ["rev-parse", "--abbrev-ref", "HEAD"]);
  if (log.status) return null;
  const [short, hash, at, subject] = log.stdout.trim().split("\0");
  return {
    short,
    hash,
    at,
    subject,
    branch: branch.status ? null : branch.stdout.trim(),
  };
}

function packageJson(repo: string) {
  try {
    const pkg = JSON.parse(
      readFileSync(path.join(repo, "package.json"), "utf8"),
    );
    return {
      name: typeof pkg.name === "string" ? pkg.name : null,
      version: typeof pkg.version === "string" ? pkg.version : null,
      private: pkg.private === true,
    };
  } catch {
    return null;
  }
}

/** The version npm serves as latest for a package, null when it is not published. */
async function npmLatest(name: string, fetcher: Fetcher) {
  const response = await fetcher(
    "https://registry.npmjs.org/" + name.replace("/", "%2f") + "/latest",
    { signal: AbortSignal.timeout(8000) },
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("npm " + response.status);
  const body = (await response.json()) as { version?: unknown };
  return typeof body.version === "string" ? body.version : null;
}

async function probe(url: string, fetcher: Fetcher) {
  const t0 = Date.now();
  try {
    const response = await fetcher(url, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    void response.body?.cancel();
    return { status: response.status, ms: Date.now() - t0 };
  } catch {
    return { status: null, ms: null };
  }
}

export type StatusOptions = { fetcher?: Fetcher; wait?: boolean };

export async function projectStatus(
  root: string,
  ray: string,
  id: string,
  options: StatusOptions = {},
) {
  const fetcher = options.fetcher ?? fetch;
  const project = getBoardProject(root, ray, id);
  const repo = projectCodeRepository(root, ray, id);
  const commit = repo ? await headCommit(repo) : null;
  const docs = repo ? await documents(repo, commit?.hash ?? "") : null;
  const pkg = repo ? packageJson(repo) : null;
  const waits: Promise<void>[] = [];
  const npmKey = pkg?.name && !pkg.private ? pkg.name : null;
  if (npmKey) {
    const npm = cached(
      npmCache,
      npmKey,
      NPM_TTL_MS,
      () => npmLatest(npmKey, fetcher),
      null,
    );
    if (npm.pending) waits.push(npm.pending);
  }
  const addresses = projectPreviewAddresses(root, ray, id),
    firstProbes: Promise<void>[] = [];
  for (const { url } of addresses) {
    const hit = cached(
      probeCache,
      url,
      PROBE_TTL_MS,
      () => probe(url, fetcher),
      { status: null, ms: null },
    );
    if (hit.pending) waits.push(hit.pending);
    if (hit.pending && !hit.at) firstProbes.push(hit.pending);
  }
  // Tests (and a caller that asks with ?wait=1) wait for the background refreshes; the page never waits on npm, and
  // at most 1.5 s for an address never checked before (the first load after a restart).
  if (options.wait) await Promise.all(waits);
  else if (firstProbes.length)
    await Promise.race([
      Promise.all(firstProbes),
      new Promise((resolve) => setTimeout(resolve, 1500)),
    ]);
  const iso = (at: number | undefined) =>
    at ? new Date(at).toISOString() : null;
  const npm = npmKey ? npmCache.get(npmKey) : undefined;
  const tasks = boardTasks(root, ray, id);
  const lanes = { inbox: 0, failing: 0, unbuilt: 0, unknown: 0, passing: 0 };
  for (const task of tasks) lanes[taskLane(task)]++;
  // Result pages made before 28 Dec know three lanes: for them a state that is not known counts as not checked, never as
  // passing. `state` and `unknown` tell it apart.
  lanes.inbox += lanes.unknown + lanes.unbuilt;
  return {
    project: { id: project.id, title: project.title },
    at: new Date().toISOString(),
    commit,
    package: pkg
      ? {
          name: pkg.name,
          version: pkg.version,
          private: pkg.private,
          published: npmKey
            ? { version: npm?.value ?? null, checkedAt: iso(npm?.at) }
            : null,
        }
      : null,
    documents: docs,
    services: addresses.map(({ url, label }) => {
      const hit = probeCache.get(url)!;
      return {
        url,
        label,
        status: hit.value.status,
        ok: hit.value.status !== null && hit.value.status < 400,
        ms: hit.value.ms,
        checkedAt: iso(hit.at),
      };
    }),
    requirements: {
      total: tasks.length,
      ...lanes,
      cards: tasks.map((task) => {
        const last = task.runs?.at(-1) ?? task.verdict;
        return {
          id: task.id,
          text: task.text,
          lane: ["passing", "failing"].includes(taskLane(task))
            ? taskLane(task)
            : "inbox",
          state: taskLane(task),
          exit: last?.exit ?? null,
          at: last?.at ?? null,
          line: taskResult(task),
        };
      }),
    },
    turnChecks: lastTurnChecks(root, ray, id) ?? null,
  };
}

/** For tests: forget every cached npm answer, address probe and document count. */
export function clearStatusCache() {
  npmCache.clear();
  probeCache.clear();
  docsCache.clear();
}
