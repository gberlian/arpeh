/** @jsxImportSource tradjs/client */
import { render } from "tradjs/client";
type Upload = {
  name: string;
  file: string;
  at: string;
  sender: string;
  turn: string;
  project?: string;
  chat: string;
};
const PICTURE = /[.](png|jpe?g|gif|webp|avif)$/i,
  ENDING = /[.]([a-z0-9]{1,5})$/i;
export function showUploads(
  host: HTMLElement,
  ray: string,
  project: string,
  scoped?: string,
) {
  const scope = scoped || "/api/rays/" + encodeURIComponent(ray),
    url =
      scope +
      "/uploads" +
      (project ? "?project=" + encodeURIComponent(project) : "");
  if (host.firstElementChild?.getAttribute("data-files-url") === url) return;
  const pane = document.createElement("section");
  pane.dataset.filesUrl = url;
  render(null, pane);
  host.replaceChildren(pane);
  render(
    <>
      <div class="pane-bar">
        <input
          id="file-search"
          type="search"
          aria-label="Search by filename"
          placeholder="Search by filename"
        />
      </div>
      <div class="upload-results" />
    </>,
    pane,
  );
  const search = pane.querySelector("input")!,
    results = pane.querySelector<HTMLElement>(".upload-results")!;
  let items: Upload[] = [];
  function paint() {
    const filtered = items.filter((x) =>
      x.name.toLowerCase().includes(search.value.toLowerCase()),
    );
    render(
      <>
        {filtered.length ? (
          filtered.map((x) => {
            const href =
              scope +
              (scoped ? "/files/" : "/uploads/") +
              encodeURIComponent(x.file);
            const jump = new URL(
              "/board/p/" + encodeURIComponent(ray),
              location.origin,
            );
            if (x.project) jump.searchParams.set("project", x.project);
            jump.hash = "turn-" + x.turn;
            return (
              <article key={x.turn + x.file} data-upload="">
                {PICTURE.test(x.name) ? (
                  <img loading="lazy" alt="" src={href} />
                ) : (
                  <span
                    class="file-kind"
                    aria-hidden="true"
                    data-kind={
                      ENDING.exec(x.name)?.[1]?.toUpperCase() ?? "FILE"
                    }
                  />
                )}
                <div>
                  <strong>{x.name}</strong>
                  <small>
                    {x.sender} ·{" "}
                    <time datetime={x.at}>
                      {new Date(x.at).toLocaleString([], {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </time>
                  </small>
                  <div>
                    <a download={x.name} href={href}>
                      Download
                    </a>
                    <a data-file-jump="" href={jump.href}>
                      Go to message
                    </a>
                  </div>
                </div>
              </article>
            );
          })
        ) : (
          <p class="mute">
            {search.value
              ? "No matching uploads."
              : "No files uploaded in chat yet."}
          </p>
        )}
      </>,
      results,
    );
  }
  search.oninput = paint;
  render(<p>Loading files…</p>, results);
  async function load() {
    if (!pane.isConnected || host.hidden) return;
    try {
      const r = await fetch(url, {
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) throw Error();
      items = await r.json();
      paint();
    } catch {
      items = [];
      render(<p role="status">Could not load files.</p>, results);
    }
    if (pane.isConnected && !host.hidden) setTimeout(load, 4000);
  }
  void load();
}
