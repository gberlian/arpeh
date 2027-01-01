/** @jsxImportSource tradjs/client */
import { plainText } from "./document-summary";
import { CommitList } from "./pane-parts";
import { type Lane, taskLane } from "../card-lane.ts";
import type { JSX } from "tradjs/client/jsx-runtime";

/** Owner 19 Dec: the workspace view's own parts are TSX, drawn by the TradJS renderer. */
type CardTask = {
  plan?: string | null;
  worked?: string | null;
  text?: string;
  script?: string | null;
  error?: string | null;
  verdict?: { exit: number } | null;
};
export type WorkspaceCard = {
  id: string;
  title: string;
  purpose?: string;
  agentWorking?: boolean;
  quotaWait?: {
    scope?: string;
    reason?: string;
    resetsAt: number;
    guessed?: boolean;
    slow?: boolean;
  };
  agent?: {
    running?: boolean;
    updatedAt?: string;
    ended?: { at?: string; line?: string };
  };
  tasks?: CardTask[];
  previews?: { name: string }[];
};
export type FeedTurn = {
  author?: string;
  sender?: string;
  latest?: string;
  pending?: string;
  hasSteps?: boolean;
  waitUntil?: number;
  model?: string;
  effort?: string;
  chat: string;
  projectId: string;
  turn: string;
  at: string;
  endedAt?: string;
  text: string;
  by?: string;
  answer?: string;
  error?: string;
  busy?: boolean;
  source?: string;
  title: string;
};

/** "5 min ago", "3 h ago", "2 d ago"; empty when the time is unknown. */
export function ago(iso: string | undefined, now = Date.now()) {
  const s = (now - Date.parse(iso ?? "")) / 1000;
  if (isNaN(s)) return "";
  return s < 90
    ? "just now"
    : s < 3600
      ? Math.round(s / 60) + " min ago"
      : s < 86400
        ? Math.round(s / 3600) + " h ago"
        : Math.round(s / 86400) + " d ago";
}

/** Owner 19 Dec: what a project card says beyond its title: requirement counts, the failing requirements, documents, the last activity and the last reply's first line. */
export function cardFacts(item: WorkspaceCard) {
  const tasks = item.tasks ?? [];
  const lane = (name: Lane) => tasks.filter((t) => taskLane(t) === name);
  const failing = lane("failing");
  const passing = lane("passing").length;
  const times = [item.agent?.ended?.at, item.agent?.updatedAt]
    .filter((t): t is string => !!t)
    .sort();
  const line = (item.agent?.ended?.line ?? "").trim();
  return {
    total: tasks.length,
    failing,
    passing,
    unknown: lane("unknown").length,
    unbuilt: lane("unbuilt").length,
    documents: (item.previews ?? []).filter((f) =>
      /\.(md|markdown)$/i.test(f.name),
    ).length,
    at: times[times.length - 1],
    line: line.length >= 160 ? line + "\u2026" : line,
  };
}

const plural = (n: number, word: string) =>
  n + " " + word + (n === 1 ? "" : "s");

/** Owner 20 Dec ("why not by date"): a working agent first, then the newest activity the card shows, unknown last. */
export function byActivity(projects: WorkspaceCard[]) {
  const key = (item: WorkspaceCard) =>
    (item.agentWorking ?? item.agent?.running)
      ? Number.MAX_SAFE_INTEGER
      : Date.parse(cardFacts(item).at ?? "") || 0;
  return [...projects].sort((a, b) => key(b) - key(a));
}

/** What a project that waits for its subscription says. */
export function quotaLine(wait: NonNullable<WorkspaceCard["quotaWait"]>) {
  return (
    (wait.reason
      ? "Subscription unavailable, next try "
      : wait.slow
        ? "Provider busy, next try "
        : "Waiting for " +
          (wait.scope ? wait.scope + " " : "") +
          "quota · " +
          (wait.guessed ? "next try " : "next reset ")) +
    new Date(wait.resetsAt).toLocaleString([], {
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
    })
  );
}

/** Decisions or Documents of every project that has some, each under its project's title. */
export function workspaceGroups(
  kind: "decisions" | "documents",
  projects: WorkspaceCard[],
  has: (item: WorkspaceCard) => boolean,
  nodesFor: (item: WorkspaceCard) => JSX.Element[],
) {
  const list = projects.filter(has);
  if (!list.length)
    return [
      <p class="mute">
        {kind === "decisions" ? "No decisions yet." : "No documents yet."}
      </p>,
    ];
  return list.map((item) => (
    <section key={item.id} class="ws-group" data-group-project={item.id}>
      <h3 class="ws-group-title">{String(item.title)}</h3>
      {nodesFor(item)}
    </section>
  ));
}

/** Owner 19 Dec: the workspace chat is its own conversation: the messages sent from the workspace view and their replies, each labelled with the project that answered. */
export function feedChat(turns: FeedTurn[]) {
  return {
    feed: true,
    projectId: "workspace",
    busy: turns.some((t) => t.busy),
    turns: turns.map((t) => ({
      ...t,
      id: t.turn,
      events: [] as unknown[],
      ms: t.endedAt ? Date.parse(t.endedAt) - Date.parse(t.at) : undefined,
    })),
  };
}

type RepoCommit = { hash: string; at: string; subject: string };
type RepoInfo = {
  path?: string;
  branch?: string;
  remote?: string;
  dirty?: number;
  error?: string;
  commits?: RepoCommit[];
  more?: boolean;
};

/** Owner 19 Dec: the workspace view's Repo tab: the workspace repository, one line per project (its last commit) and the workspace's commits. */
export function WorkspaceRepo({
  repo,
  error,
  ray,
  projects,
}: {
  repo: RepoInfo | null;
  error: string;
  ray: string;
  projects: {
    id: string;
    title: string;
    repo?: RepoInfo | null;
    error?: string;
  }[];
}) {
  if (!repo)
    return (
      <p class={error ? "bad" : "mute"}>
        {error || "Loading the repository\u2026"}
      </p>
    );
  const commits = repo.commits ?? [];
  const fact = (label: string, value: string) => (
    <div key={"fact:" + label} class="repo-fact">
      <span>{label}</span>
      <code title={value} data-no-translate="">
        {value}
      </code>
    </div>
  );
  return (
    <div class="workspace-repo">
      <div class="repo-facts">
        {repo.path ? fact("Folder", repo.path) : null}
        {repo.branch ? fact("Branch", repo.branch) : null}
        {fact("Remote", repo.remote || "No remote configured")}
        {fact(
          "Changes",
          repo.dirty
            ? plural(repo.dirty, "uncommitted file")
            : "None uncommitted",
        )}
      </div>
      {repo.error ? <p class="bad">{repo.error}</p> : null}
      <h3 class="ws-group-title">Projects</h3>
      <ul class="detail-list">
        {projects.map((p) => {
          const last = p.repo?.commits?.[0];
          return (
            <li key={"p:" + p.id} class="detail-row project-repo-row">
              <button
                type="button"
                class="quiet"
                data-open-project-repo={p.id}
                title={"Open " + p.title + "'s repository"}
              >
                {p.title}
              </button>
              <span class="mute">
                {p.error
                  ? p.error
                  : !p.repo
                    ? "\u2026"
                    : last
                      ? last.subject
                      : "No commits yet"}
                {p.repo?.dirty
                  ? " \u00b7 " + plural(p.repo.dirty, "uncommitted file")
                  : ""}
              </span>
              <small>{last ? ago(last.at) : ""}</small>
            </li>
          );
        })}
      </ul>
      <h3 class="ws-group-title repo-history">Commit history</h3>
      {commits.length ? (
        <CommitList commits={commits} ray={ray} />
      ) : (
        <p class="mute">No commits yet.</p>
      )}
      {repo.more ? (
        <button type="button" class="quiet" data-more-workspace-commits="1">
          Load more
        </button>
      ) : null}
    </div>
  );
}

/** Owner 19 Dec: the Services tab: a project's own services, or on the workspace view every project's, under its title. */
export function serviceGroups<S>(
  groups: { key: string; title: string; services: S[] }[],
  rows: (services: S[]) => JSX.Element[],
) {
  if (!groups.length) return [<p class="mute">No services running.</p>];
  return groups.map((g) => (
    <section key={"g:" + g.key} class="board-service-group ws-group">
      {g.title ? <h3 class="ws-group-title">{g.title}</h3> : null}
      {rows(g.services)}
    </section>
  ));
}
