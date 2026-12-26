/** @jsxImportSource tradjs/client */
import { plainText } from "./document-summary";
import { CommitList } from "./pane-parts";
import type { JSX } from "tradjs/client/jsx-runtime";

/** Owner 19 Dec: the workspace view's own parts are TSX, drawn by the TradJS renderer. */
type CardTask = { text?: string; verdict?: { exit?: number } | null };
export type WorkspaceCard = {
  id: string;
  title: string;
  purpose?: string;
  agentWorking?: boolean;
  quotaWait?: { resetsAt: number; guessed?: boolean; slow?: boolean };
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
  const failing = tasks.filter((t) => !!t.verdict && t.verdict.exit !== 0);
  const passing = tasks.filter((t) => t.verdict?.exit === 0).length;
  const times = [item.agent?.ended?.at, item.agent?.updatedAt]
    .filter((t): t is string => !!t)
    .sort();
  const line = (item.agent?.ended?.line ?? "").trim();
  return {
    total: tasks.length,
    failing,
    passing,
    inbox: tasks.length - failing.length - passing,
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

/** The project cards on the left of the workspace view, newest activity first; a card opens its project. */
export function WorkspaceGrid({
  projects,
  selected,
  canCreate,
  waiting = {},
}: {
  projects: WorkspaceCard[];
  selected: string;
  canCreate: boolean;
  waiting?: Record<string, number>;
}) {
  const working = (item: WorkspaceCard) =>
    !!(item.agentWorking ?? item.agent?.running);
  return (
    <div class="ws-grid">
      <div class="ws-grid-head">
        <h1>Projects</h1>
        {canCreate ? (
          <button type="button" data-new-delivery="1">
            + New project
          </button>
        ) : null}
      </div>
      {projects.length ? (
        <div class="ws-cards">
          {byActivity(projects).map((item) => {
            const facts = cardFacts(item),
              decisions = waiting[item.id] ?? 0,
              when = working(item) ? "working now" : ago(facts.at);
            return (
              <button
                key={item.id}
                type="button"
                class="ws-card"
                data-open-project={item.id}
                data-chat-project={item.id === selected ? "1" : undefined}
                title={"Open " + item.title}
              >
                <span class="ws-card-head">
                  <span
                    class={"dot" + (working(item) ? " running" : "")}
                    aria-label={working(item) ? "Agent working" : "Agent idle"}
                  />
                  <strong>{String(item.title)}</strong>
                  {when ? <span class="ws-card-when">{when}</span> : null}
                </span>
                {item.purpose ? (
                  <span class="ws-card-purpose">{String(item.purpose)}</span>
                ) : null}
                <span class="ws-card-counts">
                  {item.quotaWait ? (
                    <span class="warn" data-card-quota="">
                      {(item.quotaWait.slow
                        ? "Provider busy, next try "
                        : item.quotaWait.guessed
                          ? "Out of quota, next try "
                          : "Out of quota until ") +
                        new Date(item.quotaWait.resetsAt).toLocaleString([], {
                          weekday: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                    </span>
                  ) : null}
                  {facts.failing.length ? (
                    <span class="bad">{facts.failing.length + " failing"}</span>
                  ) : null}
                  {facts.total ? (
                    <span>{facts.passing + " passing"}</span>
                  ) : (
                    <span>No requirements yet</span>
                  )}
                  {facts.inbox ? (
                    <span>{facts.inbox + " in inbox"}</span>
                  ) : null}
                  {decisions ? (
                    <span class="warn">
                      {plural(decisions, "decision") + " waiting"}
                    </span>
                  ) : null}
                  {facts.documents ? (
                    <span>{plural(facts.documents, "document")}</span>
                  ) : null}
                </span>
                {facts.line ? (
                  <span class="ws-card-last">{plainText(facts.line)}</span>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : (
        <p class="delivery-empty">No projects yet.</p>
      )}
    </div>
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
