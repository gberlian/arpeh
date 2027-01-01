/** @jsxImportSource tradjs/client */
import { render } from "tradjs/client";
import type { TreeWorkspace } from "../board-tree-types.ts";
import { LANE, placeUrl } from "./board-tree";
import { groupRequirements } from "../project-page";

/** The same snapshot as the sidebar, never its filters or saved folds. */
export function mountDirectory(host: HTMLElement) {
  let workspaces: TreeWorkspace[] = [],
    query = "",
    compact = false,
    stale = false;
  const count = (n: number, noun: string) =>
    `${n} ${noun}${n === 1 ? "" : "s"}`;
  const activity = (row: { working?: boolean; unread?: number }) => (
    <>
      {row.working ? (
        <span
          class="dot running"
          role="img"
          aria-label="Agent working"
          title="Agent working"
        />
      ) : null}
      {row.unread ? (
        <small class="directory-new">{row.unread} new</small>
      ) : null}
    </>
  );
  function draw() {
    const term = query.trim().toLowerCase();
    const matches = (value: string) => value.toLowerCase().includes(term);
    const named = (w: TreeWorkspace) => matches(w.name) || matches(w.ray);
    const visible = workspaces
      .map((w) => {
        if (named(w)) return w;
        const projects = w.projects
          .map((p) =>
            matches(p.title)
              ? p
              : {
                  ...p,
                  cards: p.cards.filter((c) =>
                    matches([c.name, c.text, c.part].join(" ")),
                  ),
                },
          )
          .filter((p) => p.cards.length || matches(p.title));
        return { ...w, projects };
      })
      .filter((w) => w.projects.length || named(w));
    // A search for eps-cnc should show that workspace before tasks mentioning it.
    if (term) visible.sort((a, b) => Number(named(b)) - Number(named(a)));
    const projects = visible.flatMap((w) => w.projects);
    const tasks = projects.reduce((sum, p) => sum + p.cards.length, 0);
    render(
      <>
        <header>
          <h1>All workspaces</h1>
          <p role="status">
            {count(visible.length, "workspace")} ·{" "}
            {count(projects.length, "project")} · {count(tasks, "task")}
          </p>
        </header>
        <div class="directory-tools">
          <input
            type="search"
            placeholder="Find a workspace, project or task"
            aria-label="Find a workspace, project or task"
            value={query}
            onInput={(e: Event) => {
              query = (e.currentTarget as HTMLInputElement).value;
              draw();
              host.parentElement!.scrollTop = 0;
            }}
          />
          <button
            type="button"
            onClick={() => {
              compact = !compact;
              draw();
            }}
          >
            {compact ? "Show tasks" : "Hide tasks"}
          </button>
        </div>
        {stale ? (
          <p role="alert">Could not refresh workspaces. Retrying…</p>
        ) : null}
        {!visible.length && !stale ? (
          <p>{term ? "Nothing found" : "No workspaces"}</p>
        ) : null}
        {visible.map((w) => {
          const link = (project = "", card = "") =>
            placeUrl({ ray: w.ray, project, card });
          return (
            <section key={w.ray} data-workspace={w.ray}>
              <h2>
                <a href={link()} data-no-translate="">
                  {w.name}
                </a>
                {activity(w)}
                <small>{count(w.projects.length, "project")}</small>
              </h2>
              {w.projects.map((p) => (
                <div
                  key={p.id}
                  data-project={p.id}
                  class={compact ? "directory-compact" : "directory-project"}
                >
                  <h3>
                    <a href={link(p.id)} data-no-translate="">
                      {p.title}
                    </a>
                    {activity(p)}
                    <small>{count(p.cards.length, "task")}</small>
                  </h3>
                  {compact || !p.cards.length ? null : (
                    <div>
                      {groupRequirements(p.cards).map((group) => (
                        <div key={group.part}>
                          {p.cards.some((c) => c.part) ? (
                            <h4 data-no-translate="">{group.part}</h4>
                          ) : null}
                          <div class="directory-tasks">
                            {group.cards.map((c) => (
                              <a
                                key={c.id}
                                class="directory-task"
                                data-task={c.id}
                                href={link(p.id, c.id)}
                                title={LANE[c.lane] + ": " + c.text}
                              >
                                <span
                                  class={"tree-lane " + c.lane}
                                  role="img"
                                  aria-label={LANE[c.lane]}
                                />
                                <span data-no-translate="">
                                  {c.name || c.text}
                                </span>
                                {activity(c)}
                              </a>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </section>
          );
        })}
      </>,
      host,
    );
  }
  return {
    data(rows: TreeWorkspace[]) {
      workspaces = [...rows].sort((a, b) => a.name.localeCompare(b.name));
      stale = false;
      draw();
    },
    failed() {
      stale = true;
      draw();
    },
  };
}
