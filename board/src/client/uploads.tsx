/** @jsxImportSource tradjs/client */
import { render } from "tradjs/client";
export type Upload = {
  name: string;
  file: string;
  at: string;
  sender: string;
  turn: string;
  project?: string;
  chat?: string;
};
type Shown = {
  /** The item whose files are shown; another item starts with an empty search. */
  place: string;
  ray: string;
  scope: string;
  /** null until the first answer. */
  items: Upload[] | null;
  failed: boolean;
  projectTitle: (id?: string) => string;
};
const PICTURE = /[.](png|jpe?g|gif|webp|avif)$/i,
  ENDING = /[.]([a-z0-9]{1,5})$/i;
const searches = new WeakMap<HTMLElement, { place: string; text: string }>();

/** The files people attached in the chats this person may open, newest first. */
export async function readUploads(scope: string): Promise<Upload[]> {
  const response = await fetch(scope + "/uploads", {
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw Error("Could not load the files uploaded in chat.");
  return response.json();
}

/** Files tab. Owner 27 Dec: uploads have a tab of their own, only where there are any. */
export function showUploads(host: HTMLElement, now: Shown) {
  const kept = searches.get(host);
  const search =
    kept?.place === now.place ? kept : { place: now.place, text: "" };
  if (search !== kept) {
    searches.set(host, search);
    render(null, host);
  }
  host.oninput = (e) => {
    search.text = (e.target as HTMLInputElement).value;
    showUploads(host, now);
  };
  const files = now.scope.startsWith("/api/team/") ? "/files/" : "/uploads/";
  function row(x: Upload) {
    const href = now.scope + files + encodeURIComponent(x.file),
      from = now.projectTitle(x.project);
    const jump = new URL(
      "/board/p/" + encodeURIComponent(now.ray),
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
            {from ? from + " · " : ""}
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
  const wanted = search.text.trim().toLowerCase(),
    found = (now.items ?? []).filter((x) =>
      x.name.toLowerCase().includes(wanted),
    );
  render(
    !now.items ? (
      <p class={now.failed ? "bad" : "mute"} role="status">
        {now.failed ? "Could not load the files uploaded in chat." : "Loading…"}
      </p>
    ) : !now.items.length ? (
      <p class="mute">No files uploaded in chat yet.</p>
    ) : (
      <div>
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
      </div>
    ),
    host,
  );
}
