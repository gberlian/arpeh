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
type Shown = {
  url: string;
  items: Upload[];
  find: string;
  failed: boolean;
  reading: boolean;
  timer?: ReturnType<typeof setTimeout>;
};
const PICTURE = /[.](png|jpe?g|gif|webp|avif)$/i,
  ENDING = /[.]([a-z0-9]{1,5})$/i;
const shown = new WeakMap<HTMLElement, Shown>();

/** Owner 26 Dec: 51 of 56 projects had no uploads, so uploads no longer hold a tab. The files people attached in chat
 * stand folded above the documents, and nothing is shown when there are none. */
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
  const before = shown.get(host);
  let state = before;
  if (!state || state.url !== url) {
    clearTimeout(before?.timer);
    state = { url, items: [], find: "", failed: false, reading: false };
    shown.set(host, state);
    render(null, host);
    host.hidden = true;
  }
  const now = state;
  host.oninput = (e) => {
    now.find = (e.target as HTMLInputElement).value;
    paint();
  };
  function row(x: Upload) {
    const href =
      scope + (scoped ? "/files/" : "/uploads/") + encodeURIComponent(x.file);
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
            data-kind={ENDING.exec(x.name)?.[1]?.toUpperCase() ?? "FILE"}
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
  }
  function paint() {
    host.hidden = !now.items.length && !now.failed;
    const found = now.items.filter((x) =>
      x.name.toLowerCase().includes(now.find.toLowerCase()),
    );
    render(
      now.failed ? (
        <p class="bad" role="status">
          Could not load the files uploaded in chat.
        </p>
      ) : (
        <details>
          <summary class="pane-heading fold-head">
            Uploaded in chat <small>{now.items.length}</small>
          </summary>
          {now.items.length > 4 ? (
            <input
              id="file-search"
              type="search"
              aria-label="Search by filename"
              placeholder="Search by filename"
            />
          ) : null}
          <div class="upload-results">
            {found.length ? (
              found.map(row)
            ) : (
              <p class="mute">No matching uploads.</p>
            )}
          </div>
        </details>
      ),
      host,
    );
  }
  async function read() {
    now.timer = undefined;
    // Reading stops when the tab is left; opening it again starts it.
    if (shown.get(host) !== now || !host.parentElement?.getClientRects().length)
      return;
    now.reading = true;
    try {
      const r = await fetch(url, {
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) throw Error();
      now.items = await r.json();
      now.failed = false;
    } catch {
      now.failed = !now.items.length;
    }
    now.reading = false;
    if (shown.get(host) !== now) return;
    paint();
    now.timer = setTimeout(() => void read(), 4000);
  }
  if (!now.reading && !now.timer) void read();
}
