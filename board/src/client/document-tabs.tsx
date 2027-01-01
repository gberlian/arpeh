/** @jsxImportSource tradjs/client */
import { render } from "tradjs/client";
import type { DocChange } from "../doc-history-types";
import { markdownInto } from "./document-markdown.js";
import { mountReader } from "./document-reader";

// Owner 24 Dec: one Read tab replaces Book and PDF; a file that is not a document shows plain, without tabs.
const tabs = [
  ["read", "Read"],
  ["history", "History"],
  ["source", "Markdown source"],
] as const;
type Tab = "plain" | "version" | (typeof tabs)[number][0];
type Range = { change?: string; from?: string; to?: string };
type Part = { ref: string; title?: string };
type Change = DocChange & { ref: string; part?: string };
type Options = {
  heading: HTMLElement;
  documentBody: HTMLElement;
  workspace: string;
  parts: readonly Part[];
  edit: boolean;
  editable: boolean;
  isOpen: () => boolean;
  setEditing: (editing: boolean) => void;
  copyReference: (button: HTMLButtonElement) => void;
  reference: (ref: string) => URL;
  openSource: (ref: string) => void;
  openLinked: (ref: string, line?: number) => void;
  saveSource: (
    url: string,
    change: { ref: string; text: string; before: string },
  ) => Promise<void>;
  /** The sources Delete removes together (a book is all its chapters); none hides the button. */
  removable: readonly string[];
  remove: (
    url: string,
    change: { delete: true; refs: readonly string[] },
  ) => Promise<void>;
  /** The change of a turn whose link opened the document (owner 21 Dec): History opens on it. */
  change?: Range | null;
  line?: number;
};

const KIND = { added: "Added", edited: "Edited", deleted: "Deleted" } as const;
/** What a change did, its summary, when, who and which turn. */
function ChangeFacts({
  change,
  workspace,
}: {
  change: Change;
  workspace: string;
}) {
  const kind = change.kind ?? "edited";
  const facts = [
    new Date(change.at).toLocaleString([], {
      dateStyle: "medium",
      timeStyle: "short",
    }),
    change.author,
    change.part,
    change.hash.length === 40 ? change.hash.slice(0, 7) : "",
    change.diff && `+${change.added} −${change.removed}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const turn =
    change.turn &&
    `/board/p/${encodeURIComponent(workspace)}?project=${encodeURIComponent(change.turn.chat)}#turn-${change.turn.turn}`;
  return (
    <>
      <span className={"doc-change-kind " + kind}>{KIND[kind]}</span>
      <b className="doc-change-summary">{change.subject || "No message"}</b>
      <span className="doc-change-facts">
        {facts}
        {turn && (
          <>
            {" "}
            · <a href={turn}>open the turn</a>
          </>
        )}
      </span>
    </>
  );
}

/** Owner 21 Dec: one entry per change, then the lines. Owner 29 Dec: it opens the whole document at that change. */
function HistoryChange({
  change,
  workspace,
  open,
}: {
  change: Change;
  workspace: string;
  open: (change: Change) => void;
  key?: number;
}) {
  return (
    <section
      className={"doc-change" + (change.selected ? " selected" : "")}
      data-hash={change.hash}
      data-change-kind={change.kind ?? "edited"}
    >
      <header>
        <ChangeFacts change={change} workspace={workspace} />
        <button type="button" data-open-version="" onClick={() => open(change)}>
          Open this version
        </button>
      </header>
      {change.diff && (
        <pre>
          {change.diff.split("\n").map((line, index) => (
            <span
              key={index}
              className={
                line.startsWith("+")
                  ? "add"
                  : line.startsWith("-")
                    ? "del"
                    : line.startsWith("@@")
                      ? "hunk"
                      : "same"
              }
            >
              {line || " "}
            </span>
          ))}
        </pre>
      )}
    </section>
  );
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export function mountDocumentTabs(options: Options) {
  const { parts, heading, documentBody } = options,
    range = options.change,
    deleted = range?.change === "deleted",
    editable = options.editable && !deleted;
  const actions = document.createElement("div");
  actions.className = "document-actions";
  const panels = {
    plain: documentBody,
    read: document.createElement("div"),
    history: document.createElement("div"),
    version: document.createElement("div"),
    source: document.createElement("div"),
  };
  panels.read.className = "document-reader";
  panels.history.className = "doc-history";
  panels.version.className = "doc-version";
  const versionBar = document.createElement("div");
  versionBar.className = "doc-version-bar";
  // These slots live inside the legacy controller's rendered card. Claim the new roots
  // while detached; they are independent of the card's renderer.
  for (const slot of [
    actions,
    panels.read,
    panels.history,
    panels.version,
    versionBar,
    panels.source,
  ])
    render(null, slot);
  heading.after(actions);
  documentBody.after(
    panels.read,
    panels.history,
    panels.version,
    panels.source,
  );
  const base = "/api/rays/" + encodeURIComponent(options.workspace);
  const partQuery = new URLSearchParams(parts.map((part) => ["ref", part.ref]));
  let sourceLoading = false;
  let editor: HTMLTextAreaElement | undefined;
  /** Each document's changes in the order of its repository, newest first: what Older and Newer step through. */
  const versions = new Map<string, Change[]>();
  let opening = 0;

  async function loadHistory() {
    render(<p className="mute">Loading…</p>, panels.history);
    try {
      const refs = parts.slice(0, 20);
      const all: Change[] = [];
      for (const part of refs) {
        const response = await fetch(
          `${base}/history?${new URLSearchParams({ ref: part.ref, ...(range?.from && range.to ? { from: range.from, to: range.to } : {}) })}`,
          { cache: "no-store" },
        );
        const data: { commits?: DocChange[]; error?: string } =
          await response.json();
        if (!response.ok)
          throw Error(data.error || "Could not read the history.");
        const changes = (data.commits || []).map((change) => ({
          ...change,
          ref: part.ref,
          part: refs.length > 1 ? part.title : undefined,
        }));
        versions.set(part.ref, changes);
        all.push(...changes);
      }
      if (refs.length > 1)
        all.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
      if (!options.isOpen()) return;
      render(
        all.length ? (
          <>
            {all.map((change, index) => (
              <HistoryChange
                key={index}
                change={change}
                workspace={options.workspace}
                open={(change) => void openVersion(change)}
              />
            ))}
          </>
        ) : (
          <p className="mute">No recorded changes.</p>
        ),
        panels.history,
      );
      panels.history
        .querySelector(".doc-change.selected")
        ?.scrollIntoView({ block: "start" });
    } catch (error) {
      if (options.isOpen())
        render(<p>{errorMessage(error)}</p>, panels.history);
    }
  }

  function goToChange(host: HTMLElement, next: boolean) {
    const scroller = host.querySelector<HTMLElement>(".reader-scroll");
    const marks = [...host.querySelectorAll<HTMLElement>(".doc-del, .doc-ins")];
    if (!scroller || !marks.length) return;
    const view = scroller.getBoundingClientRect();
    // The changes already in view are read; the next one is the first below them, then the first of all again.
    const target =
      (next &&
        marks.find(
          (mark) => mark.getBoundingClientRect().top > view.bottom - 24,
        )) ||
      marks[0]!;
    scroller.scrollTop +=
      target.getBoundingClientRect().top - view.top - view.height / 4;
  }

  /** Owner 29 Dec: the whole document at one of its commits, what that commit removed crossed out and what it added
   * green, with the older and the newer version one press away. */
  async function openVersion(change: Change) {
    const mine = ++opening,
      list = versions.get(change.ref) ?? [change],
      at = list.indexOf(change),
      older = list[at + 1],
      newer = list[at - 1];
    const host = document.createElement("div");
    host.className = "document-reader";
    render(<p className="mute">Loading…</p>, host);
    const drawBar = (changes: number) =>
      render(
        <>
          <button
            type="button"
            data-version="older"
            disabled={!older}
            onClick={() => older && void openVersion(older)}
          >
            ‹ Older
          </button>
          <output data-version="place">{`${list.length - at} / ${list.length}`}</output>
          <button
            type="button"
            data-version="newer"
            disabled={!newer}
            onClick={() => newer && void openVersion(newer)}
          >
            Newer ›
          </button>
          <div className="doc-version-change">
            <ChangeFacts change={change} workspace={options.workspace} />
          </div>
          {changes > 1 && (
            <button
              type="button"
              data-version="next-change"
              onClick={() => goToChange(host, true)}
            >
              Next change
            </button>
          )}
          <button
            type="button"
            data-version="list"
            onClick={() => {
              select("history");
              panels.history
                .querySelector(`[data-hash="${change.hash}"]`)
                ?.scrollIntoView({ block: "center" });
            }}
          >
            All versions
          </button>
        </>,
        versionBar,
      );
    // The version being read stays until the next one is here, so stepping does not blink.
    const shown = panels.version.querySelector(".document-reader");
    if (!shown) panels.version.replaceChildren(versionBar, host);
    panels.version.setAttribute("aria-busy", "true");
    drawBar(0);
    if (panels.version.hidden) select("version");
    const put = () => {
      if (!host.isConnected) panels.version.replaceChildren(versionBar, host);
      panels.version.removeAttribute("aria-busy");
    };
    try {
      const response = await fetch(
        `${base}/history?${new URLSearchParams({ ref: change.ref, version: change.hash })}`,
        { cache: "no-store" },
      );
      const version: { html: string; error?: string } = await response.json();
      if (!response.ok)
        throw Error(version.error || "Could not open this version.");
      if (mine !== opening || !options.isOpen()) return;
      const pressed = versionBar.contains(document.activeElement)
        ? (document.activeElement as HTMLElement)
        : null;
      const content = document.createElement("div");
      markdownInto(content, version.html);
      render(null, host);
      put();
      mountReader({
        host,
        parts: [...content.children] as HTMLElement[],
        title:
          parts.find((part) => part.ref === change.ref)?.title ||
          change.ref.split("/").at(-1)!,
        workspace: options.workspace,
        open: options.openLinked,
      });
      drawBar(host.querySelectorAll(".doc-del, .doc-ins").length);
      goToChange(host, false);
      if (pressed?.isConnected && !pressed.matches(":disabled"))
        pressed.focus({ preventScroll: true });
    } catch (error) {
      if (mine !== opening || !options.isOpen()) return;
      render(<p className="mute">{errorMessage(error)}</p>, host);
      put();
    }
  }

  async function loadSource() {
    if (sourceLoading || editor) {
      editor?.focus();
      return;
    }
    if (parts.length > 1) {
      render(
        <ul>
          {parts.map((part) => (
            <li key={part.ref}>
              <a
                href={options.reference(part.ref).href}
                onClick={(event: MouseEvent) => {
                  if (
                    event.metaKey ||
                    event.ctrlKey ||
                    event.shiftKey ||
                    event.altKey
                  )
                    return;
                  event.preventDefault();
                  options.openSource(part.ref);
                }}
              >
                {part.title || part.ref}
              </a>
            </li>
          ))}
        </ul>,
        panels.source,
      );
      return;
    }
    const { ref } = parts[0]!;
    const url = base + "/source";
    sourceLoading = true;
    try {
      render(<p className="mute">Loading source…</p>, panels.source);
      const response = await fetch(`${url}?${new URLSearchParams({ ref })}`, {
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
      const doc: {
        text: string;
        editable: boolean;
        version: string;
        error?: string;
      } = await response.json();
      if (!response.ok)
        throw Error(doc.error || "Could not open the document source.");
      if (!options.isOpen()) return;
      async function save(event: Event) {
        event.preventDefault();
        const form = event.currentTarget as HTMLFormElement;
        const input = form.querySelector("textarea")!,
          submit = form.querySelector("button")!,
          output = form.querySelector("output")!;
        input.disabled = submit.disabled = true;
        output.textContent = "";
        try {
          await options.saveSource(url, {
            ref,
            text: input.value,
            before: doc.version,
          });
        } catch (error) {
          output.textContent = errorMessage(error);
          input.disabled = submit.disabled = false;
        }
      }
      render(
        <form className="task-edit document-edit" onSubmit={save}>
          <textarea
            name="text"
            rows={24}
            wrap="soft"
            spellcheck={false}
            readOnly={!doc.editable}
            aria-label="Markdown source"
            className="check-editor"
          />
          {doc.editable && (
            <div className="task-detail-actions">
              <button type="submit">Save</button>
            </div>
          )}
          <output className="bad" role="status" />
        </form>,
        panels.source,
      );
      editor = panels.source.querySelector("textarea")!;
      editor.defaultValue = editor.value = doc.text;
      if (!panels.source.hidden) editor.focus();
    } catch (error) {
      if (options.isOpen()) render(<p>{errorMessage(error)}</p>, panels.source);
    } finally {
      sourceLoading = false;
    }
  }

  function loadRead() {
    return readDocument(panels.read, options, partQuery);
  }

  /** Owner 31 Dec: every document has a button in it to delete it. */
  async function remove(event: MouseEvent) {
    const button = event.currentTarget as HTMLButtonElement,
      refs = options.removable,
      name = refs[0]!.startsWith("artifact:")
        ? "this document"
        : refs.length > 1
          ? "this document with its " + refs.length + " chapters"
          : refs[0]!.split("/").at(-1);
    if (!confirm(`Delete ${name}? It is removed for everyone.`)) return;
    button.disabled = true;
    try {
      await options.remove(base + "/source", { delete: true, refs });
    } catch (error) {
      button.disabled = false;
      alert(errorMessage(error));
    }
  }

  function select(tab: Tab) {
    for (const [name, panel] of Object.entries(panels))
      panel.hidden = name !== tab;
    if (tab !== "version") {
      // A closed version leaves nothing behind that could answer the arrow keys.
      opening++;
      panels.version.replaceChildren();
    }
    options.setEditing(tab === "source");
    render(
      <>
        {parts.length > 0 && (
          <div className="document-tabs" role="tablist">
            {tabs
              .filter(([id]) =>
                deleted ? id === "history" : id !== "source" || editable,
              )
              .map(([id, title]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  data-doc-tab={id}
                  aria-selected={
                    String(id === (tab === "version" ? "history" : tab)) as
                      "true" | "false"
                  }
                  onClick={() => select(id)}
                >
                  {title}
                </button>
              ))}
          </div>
        )}
        <button
          type="button"
          className="quiet"
          data-copy-document="1"
          onClick={(event: MouseEvent) =>
            options.copyReference(event.currentTarget as HTMLButtonElement)
          }
        >
          Copy reference
        </button>
        {parts.length === 1 && !deleted && (
          <a
            className="document-download"
            data-download="md"
            href={`${base}/download?${new URLSearchParams({ ref: parts[0]!.ref })}`}
            download=""
          >
            Download .md
          </a>
        )}
        {parts.length > 0 && !deleted && (
          <a
            className="document-download"
            data-download="pdf"
            href={`${base}/pdf?${partQuery}&download=1`}
            download=""
          >
            Download PDF
          </a>
        )}
        {options.removable.length > 0 && !deleted && (
          <button
            type="button"
            className="quiet"
            data-delete-document="1"
            onClick={(event: MouseEvent) => void remove(event)}
          >
            Delete
          </button>
        )}
      </>,
      actions,
    );
    if (tab === "read" && !panels.read.hasChildNodes()) {
      void loadRead();
    } else if (tab === "history" && !panels.history.hasChildNodes()) {
      void loadHistory();
    } else if (tab === "source") {
      void loadSource();
    }
  }

  select(
    deleted
      ? "history"
      : options.edit && editable
        ? "source"
        : parts.length
          ? "read"
          : "plain",
  );
}

/** The same reading view in the document window and on a branch, without an extra agent or editor. */
export async function readDocument(
  host: HTMLElement,
  options: Pick<Options, "workspace" | "isOpen" | "line" | "openLinked">,
  partQuery: URLSearchParams,
  focusOnOpen = true,
) {
  const base = "/api/rays/" + encodeURIComponent(options.workspace);

  render(<p className="mute">Loading…</p>, host);
  try {
    const response = await fetch(`${base}/book?${partQuery}`, {
      cache: "no-store",
    });
    const doc: { title: string; html: string; error?: string } =
      await response.json();
    if (!response.ok) throw Error(doc.error || "Could not open the document.");
    if (!options.isOpen()) return;
    const content = document.createElement("div");
    markdownInto(content, doc.html);
    render(null, host);
    mountReader({
      host,
      focusOnOpen,
      parts: [...content.children] as HTMLElement[],
      title: doc.title,
      workspace: options.workspace,
      place: `${options.workspace}|${partQuery}`,
      line: options.line,
      open: options.openLinked,
    });
  } catch (error) {
    if (options.isOpen())
      render(<p className="mute">{errorMessage(error)}</p>, host);
  }
}
