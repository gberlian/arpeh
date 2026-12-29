/** @jsxImportSource tradjs/client */
/** Parts that the tabs of a workspace and of a project share (owner 26 Dec). */
export type Commit = {
  hash: string;
  at: string;
  subject: string;
  turn?: string;
};

const dayOf = (at: string) =>
  new Date(at).toLocaleDateString([], {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
const timeOf = (at: string) =>
  new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** A repository's commits under the day they were made; each one opens its change. */
export function CommitList({
  commits,
  ray,
  project,
}: {
  commits: readonly Commit[];
  ray: string;
  project?: string;
}) {
  const days: { name: string; commits: Commit[] }[] = [];
  for (const commit of commits) {
    const name = dayOf(commit.at);
    if (days.at(-1)?.name !== name) days.push({ name, commits: [] });
    days.at(-1)!.commits.push(commit);
  }
  return (
    <div class="commit-days">
      {days.map((day) => (
        <section key={day.commits[0]!.hash}>
          <h4 class="pane-heading">{day.name}</h4>
          <ul class="detail-list">
            {day.commits.map((commit) => (
              <li key={commit.hash} class="detail-row">
                <a
                  data-project-commit="1"
                  title={commit.hash}
                  href={
                    "/board/diff?" +
                    new URLSearchParams({
                      ray,
                      ...(project ? { project } : {}),
                      hash: commit.hash,
                    }).toString()
                  }
                >
                  {commit.subject}
                </a>
                <small>
                  {commit.turn && project ? (
                    <>
                      <a
                        data-open-pane={
                          document.body.classList.contains("chat-beside") &&
                          matchMedia("(min-width:1200px)").matches
                            ? "code"
                            : "chat"
                        }
                        href={
                          "/board/p/" +
                          encodeURIComponent(ray) +
                          "?project=" +
                          project +
                          "#turn-" +
                          commit.turn
                        }
                      >
                        Reply
                      </a>
                      {" · "}
                    </>
                  ) : null}
                  {timeOf(commit.at)}
                </small>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
