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
type Tab = "plain" | (typeof tabs)[number][0];
type Range = { change?: string; from?: string; to?: string };
type Part = { ref: string; title?: string };
type Change = DocChange & { part?: string };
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
  /** The change of a turn whose link opened the document (owner 21 Dec): History opens on it. */
  change?: Range | null;
  line?: number;
};

const KIND = { added: "Added", edited: "Edited", deleted: "Deleted" } as const;
/** Owner 21 Dec: one entry per change: what it did, its summary, when, who and which turn, then the lines. */
function HistoryChange({
  change,
  workspace,
}: {
  change: Change;
  workspace: string;
  key?: number;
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
    <section
      className={"doc-change" + (change.selected ? " selected" : "")}
      data-hash={change.hash}
      data-change-kind={kind}
    >
      <header>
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
    source: document.createElement("div"),
  };
  panels.read.className = "document-reader";
  panels.history.className = "doc-history";
  // These slots live inside the legacy controller's rendered card. Claim the new roots
  // while detached; they are independent of the card's renderer.
  for (const slot of [actions, panels.read, panels.history, panels.source])
    render(null, slot);
  heading.after(actions);
  documentBody.after(panels.read, panels.history, panels.source);
  const base = "/api/rays/" + encodeURIComponent(options.workspace);
  const partQuery = new URLSearchParams(parts.map((part) => ["ref", part.ref]));
  let sourceLoading = false;
  let editor: HTMLTextAreaElement | undefined;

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
        for (const change of data.commits || [])
          all.push({
            ...change,
            part: refs.length > 1 ? part.title : undefined,
          });
      }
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

  async function loadRead() {
    render(<p className="mute">Loading…</p>, panels.read);
    try {
      const response = await fetch(`${base}/book?${partQuery}`, {
        cache: "no-store",
      });
      const doc: { title: string; html: string; error?: string } =
        await response.json();
      if (!response.ok)
        throw Error(doc.error || "Could not open the document.");
      if (!options.isOpen()) return;
      const content = document.createElement("div");
      markdownInto(content, doc.html);
      render(null, panels.read);
      mountReader({
        host: panels.read,
        parts: [...content.children] as HTMLElement[],
        title: doc.title,
        workspace: options.workspace,
        place: `${options.workspace}|${partQuery}`,
        line: options.line,
        open: options.openLinked,
      });
    } catch (error) {
      if (options.isOpen())
        render(<p className="mute">{errorMessage(error)}</p>, panels.read);
    }
  }

  function select(tab: Tab) {
    for (const [name, panel] of Object.entries(panels))
      panel.hidden = name !== tab;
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
                  aria-selected={String(id === tab) as "true" | "false"}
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
