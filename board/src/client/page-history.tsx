/** @jsxImportSource tradjs/client */
import { WhatChanged, type Change } from "./overview-parts";

type Commit = { hash: string; at: string; subject: string; files?: string[] };
type Page = { commits: Commit[]; more: boolean };

/** Keep only the current repository. A late page from a different workspace or project cannot replace it. */
export function pageHistory(paint: () => void) {
  let current:
    | { url: string; page?: Page; read: number; busy: boolean; error: string }
    | undefined;
  async function load(url: string, older = false) {
    if (url !== current?.url)
      current = { url, read: 0, busy: false, error: "" };
    const entry = current;
    if (!url || entry.busy || (!older && Date.now() - entry.read < 30000))
      return;
    entry.busy = true;
    const previous = entry.page;
    if (older) paint();
    try {
      const skip = older && previous ? previous.commits.length : 0;
      const response = await fetch(url + "?history=1&skip=" + skip, {
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw Error();
      const data = await response.json();
      const page: Page = data.repo ?? data;
      if (!Array.isArray(page.commits)) throw Error();
      if (previous && skip) {
        const seen = new Set(previous.commits.map((c) => c.hash));
        page.commits = previous.commits.concat(
          page.commits.filter((c) => !seen.has(c.hash)),
        );
      } else if (
        previous &&
        previous.commits.length >= page.commits.length &&
        page.commits.length
      ) {
        // Retain the older pages when new commits arrive at the top.
        const overlap = previous.commits.findIndex(
          (c) => c.hash === page.commits.at(-1)!.hash,
        );
        if (overlap >= 0) {
          page.commits.push(...previous.commits.slice(overlap + 1));
          page.more = previous.more;
        }
      }
      entry.page = page;
      entry.error = "";
    } catch {
      entry.error = "Could not load commit history.";
    } finally {
      entry.read = Date.now();
      entry.busy = false;
      if (current === entry) paint();
    }
  }
  return {
    read(url: string) {
      void load(url);
      return current;
    },
    more() {
      if (current) void load(current.url, true);
    },
  };
}

/** Git includes work done outside chat. Keep a reply's commits with its actions, not again as separate rows. */
export function withCommits(
  ray: string,
  project: string,
  replies: Change[],
  commits: Commit[],
): Change[] {
  const recorded = replies.flatMap((r) => r.commits.map((c) => c.hash));
  const rows = [...replies];
  for (const { hash, at, subject, files } of commits) {
    if (recorded.some((id) => id.startsWith(hash) || hash.startsWith(id)))
      continue;
    const params = new URLSearchParams({
      ray,
      hash,
      ...(project ? { project } : { repo: ray }),
    });
    rows.push({
      turn: "",
      at,
      project: "",
      href: "",
      items: [],
      commits: [{ hash, subject, files, href: "/board/diff?" + params }],
    });
  }
  if (!project) return rows;
  return rows.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

type Props = Pick<Parameters<typeof WhatChanged>[0], "open" | "links"> & {
  ray: string;
  project: string;
  replies: Change[];
  state: ReturnType<ReturnType<typeof pageHistory>["read"]>;
};
export function History({ ray, project, replies, state, open, links }: Props) {
  const changes = withCommits(
    ray,
    project,
    replies,
    state?.page?.commits ?? [],
  );
  return (
    <section class="project-changed project-history">
      {state?.url ? <h2>{project ? "What changed" : "Commits"}</h2> : null}
      {changes.length
        ? WhatChanged({ changes, open, links, all: true, history: true })
        : null}
      {state?.error ? <p role="alert">{state.error}</p> : null}
      {state?.url && !state.error && !changes.length ? (
        <p class="mute">{state.busy ? "Loading…" : "No commits yet."}</p>
      ) : null}
      {state?.error || state?.page?.more ? (
        <button
          type="button"
          class="quiet"
          data-more-history=""
          disabled={state.busy}
        >
          {state.busy
            ? "Loading…"
            : state.error
              ? "Try again"
              : "Older commits"}
        </button>
      ) : null}
    </section>
  );
}
