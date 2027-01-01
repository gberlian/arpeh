/** @jsxImportSource tradjs/client */
import { render } from "tradjs/client";
import type { SearchResults } from "../board-search-types.ts";

const css = `
#global-search { margin:auto; width:min(680px,94vw); height:fit-content; max-height:86dvh; box-sizing:border-box; padding:0; border:1px solid var(--rule); color:var(--text); background:var(--card); border-radius:14px; font:inherit; box-shadow:0 16px 70px #0003; }
#global-search::backdrop { background:rgb(12 19 33 / 40%); }
#global-search[open] { display:flex; flex-direction:column; }
#global-search header, #global-search form { display:flex; gap:8px; align-items:center; padding:14px 18px 0; }
#global-search header { justify-content:space-between; }
#global-search :is(button,input) { padding:9px 12px; font:inherit; border:1px solid var(--rule); border-radius:8px; color:inherit; background:var(--ink); }
#global-search input { flex:1; min-width:0; font-size:16px; }
#global-search button { cursor:pointer; }
#global-search form button { background:var(--text); color:var(--ink); }
#global-search header button { border:0; background:none; font-size:22px; line-height:1; padding:4px 7px; }
#global-search [role=status] { color:var(--soft); font-size:.9em; padding:12px 18px 16px; }
#global-search .matches { overflow:auto; overscroll-behavior:contain; }
#global-search a { display:grid; gap:4px; padding:14px 18px; border-top:1px solid var(--rule); text-decoration:none; color:inherit; overflow-wrap:anywhere; line-height:1.4; }
#global-search a:is(:hover,:focus-visible), #global-search button:hover { background:var(--hover); color:var(--text); }
#global-search small, #global-search span { color:var(--soft); }
#global-search mark { background:#edb53055; color:inherit; border-radius:2px; }
#global-search .more { margin:12px 18px; }
`;
function highlight(text: string, phrase: string) {
  const at = text.toLowerCase().indexOf(phrase.toLowerCase());
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + phrase.length)}</mark>
      {text.slice(at + phrase.length)}
    </>
  );
}

/** Mount outside the polled tree: search, focus and results survive tree refreshes. */
export function mountSearch(scoped?: string) {
  const dialog = document.createElement("dialog");
  dialog.id = "global-search";
  dialog.setAttribute("aria-labelledby", "search-heading");
  const hint = scoped
    ? "Search this project’s documents and branches."
    : "Search decisions, documents, branches, projects and workspaces.";
  render(
    <>
      <style>{css}</style>
      <header>
        <strong id="search-heading">
          {scoped ? "Search project" : "Search all workspaces"}
        </strong>
        <button
          type="button"
          aria-label="Close search"
          onClick={() => dialog.close()}
        >
          ×
        </button>
      </header>
      <form role="search">
        <input
          type="search"
          aria-label="Search phrase"
          placeholder="Enter a phrase"
          maxlength="256"
          required
          autocomplete="off"
        />
        <button type="submit">Search</button>
      </form>
      <div role="status" />
      <div class="matches" />
    </>,
    dialog,
  );
  document.body.append(dialog);
  const input = dialog.querySelector("input")!,
    status = dialog.querySelector<HTMLElement>("[role=status]")!,
    matches = dialog.querySelector<HTMLElement>(".matches")!;
  let request: AbortController | undefined;
  function clear(message: string) {
    request?.abort();
    status.textContent = message;
    render(<></>, matches);
    matches.scrollTop = 0;
  }
  async function search() {
    const phrase = input.value.trim().replace(/\s+/g, " ");
    if (!phrase) return clear(hint);
    clear("Searching…");
    const controller = (request = new AbortController());
    try {
      const response = await fetch(
        "/api/board/search?" + new URLSearchParams({ q: phrase }),
        {
          cache: "no-store",
          signal: controller.signal,
          headers: scoped ? { "x-expected-account": scoped } : undefined,
        },
      );
      if (!response.ok) throw Error();
      const { hits, skipped }: SearchResults = await response.json();
      if (controller.signal.aborted) return;
      status.textContent =
        (hits.length
          ? `${hits.length} ${hits.length === 1 ? "match" : "matches"} · Links open in new tabs`
          : "No matches. Try a shorter phrase.") +
        (skipped ? ` · Unreadable files: ${skipped}` : "");
      const show = (limit: number) =>
        render(
          <>
            {hits.slice(0, limit).map((hit) => (
              <a
                key={hit.href}
                data-match={hit.kind}
                href={hit.href}
                target="_blank"
                rel="noopener noreferrer"
              >
                <small>
                  {hit.kind} · {hit.workspace}
                  {hit.project ? " / " + hit.project : ""}
                </small>
                <strong>{highlight(hit.title, phrase)}</strong>
                {hit.excerpt && hit.excerpt !== hit.title ? (
                  <span>{highlight(hit.excerpt, phrase)}</span>
                ) : null}
              </a>
            ))}
            {hits.length > limit ? (
              <button
                class="more"
                type="button"
                onClick={() => show(limit + 50)}
              >
                Show more
              </button>
            ) : null}
          </>,
          matches,
        );
      show(50);
    } catch {
      if (!controller.signal.aborted) clear("Search couldn’t load. Try again.");
    }
  }
  dialog.querySelector("form")!.onsubmit = (e) => {
    e.preventDefault();
    void search();
  };
  input.oninput = () => clear(hint);
  dialog.onclose = () => clear(hint);
  dialog.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      dialog.close();
    }
    if (e.key === "ArrowDown" && e.target === input) {
      e.preventDefault();
      matches.querySelector("a")?.focus();
    }
  };
  const open = (phrase = "") => {
    clear(hint);
    input.value = phrase;
    dialog.showModal();
    input.select();
    input.focus();
    if (phrase) void search();
  };
  document.addEventListener("keydown", (e) => {
    if (
      (e.metaKey || e.ctrlKey) &&
      e.key.toLowerCase() === "k" &&
      !e.altKey &&
      !e.shiftKey &&
      !document.querySelector("dialog[open]")
    ) {
      e.preventDefault();
      open();
    }
  });
  return open;
}
