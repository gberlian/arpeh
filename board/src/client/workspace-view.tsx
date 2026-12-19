/** @jsxImportSource tradjs/client */
import type { JSX } from "tradjs/client/jsx-runtime";

/** Owner 19 Dec: the workspace view's own parts are TSX, drawn by the TradJS renderer. */
export type WorkspaceCard = { id: string; title: string; purpose?: string; agentWorking?: boolean; agent?: { running?: boolean }; counts?: { failing?: number; passing?: number; inbox?: number } };
export type FeedTurn = { chat: string; projectId: string; turn: string; at: string; endedAt?: string; text: string; by?: string; answer?: string; error?: string; busy?: boolean; source?: string; title: string };

/** The project cards on the left of the workspace view; a card opens its project. */
export function WorkspaceGrid({ projects, selected, canCreate }: { projects: WorkspaceCard[]; selected: string; canCreate: boolean }) {
  const working = (item: WorkspaceCard) => !!(item.agentWorking ?? item.agent?.running);
  return <div class="ws-grid">
    <div class="ws-grid-head"><h1>Projects</h1>{canCreate ? <button type="button" data-new-delivery="1">+ New project</button> : null}</div>
    {projects.length ? <div class="ws-cards">{projects.map(item => {
      const counts = item.counts ?? {};
      return <button key={item.id} type="button" class="ws-card" data-open-project={item.id} data-chat-project={item.id === selected ? "1" : undefined} title={"Open " + item.title}>
        <span class="ws-card-head"><span class={"dot" + (working(item) ? " running" : "")} aria-label={working(item) ? "Agent working" : "Agent idle"} /><strong>{String(item.title)}</strong></span>
        <span class="ws-card-counts">
          {counts.failing ? <span class="bad">{counts.failing + " failing"}</span> : null}
          {counts.passing != null ? <span>{counts.passing + " passing"}</span> : null}
          {counts.inbox ? <span>{counts.inbox + " in inbox"}</span> : null}
        </span>
        {item.purpose ? <span class="ws-card-purpose">{String(item.purpose)}</span> : null}
      </button>;
    })}</div> : <p class="delivery-empty">No projects yet.</p>}
  </div>;
}

/** Decisions or Documents of every project that has some, each under its project's title. */
export function workspaceGroups(kind: "decisions" | "documents", projects: WorkspaceCard[], has: (item: WorkspaceCard) => boolean, nodesFor: (item: WorkspaceCard) => JSX.Element[]) {
  const list = projects.filter(has);
  if (!list.length) return [<p class="mute">{kind === "decisions" ? "No decisions yet." : "No documents yet."}</p>];
  return list.map(item => <section key={item.id} class="ws-group" data-group-project={item.id}><h3 class="ws-group-title">{String(item.title)}</h3>{nodesFor(item)}</section>);
}

/** The workspace chat: the newest turns of every project's chat, each labelled with its project. */
export function feedChat(turns: FeedTurn[]) {
  return { feed: true, projectId: "workspace", busy: turns.some(t => t.busy), turns: turns.map(t => ({
    id: t.turn, at: t.at, endedAt: t.endedAt, text: t.text, answer: t.answer, error: t.error, source: t.source, events: [] as unknown[],
    ms: t.endedAt ? Date.parse(t.endedAt) - Date.parse(t.at) : undefined, by: t.title + (t.by ? " · " + t.by : ""),
  })) };
}
