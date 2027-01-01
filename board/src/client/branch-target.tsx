/** @jsxImportSource tradjs/client */
import { render } from "tradjs/client";
import type { BranchTarget, TargetChoice } from "../branch-target";
import { readDocument } from "./document-tabs";

type Branch = {
  project: string;
  id: string;
  target?: BranchTarget;
  name?: string;
};
const nameOf = (target: string) => target.slice(target.indexOf(":") + 1);
const categories = [
  ["artifact", "Artifact"],
  ["document", "Project documents"],
  ["workspace", "Workspace documents"],
  ["note", "Project notes"],
  ["service", "Local services"],
  ["remote", "Server services"],
] as const;

/** One select, not a set of on/off switches. A missing file or service remains selected until explicitly replaced. */
export async function chooseTarget(
  url: string,
  task: Branch,
  save: (target: BranchTarget) => Promise<void>,
) {
  const dialog = document.createElement("dialog");
  dialog.className = "branch-choice";
  dialog.setAttribute("aria-label", "Branch responsibility");
  document.body.append(dialog);
  dialog.onclose = () => dialog.remove();
  const current = task.target || "artifact";
  render(<p>Loading documents and services…</p>, dialog);
  dialog.showModal();
  try {
    const response = await fetch(url + "/targets", {
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw Error("Could not load documents and services.");
    const {
      choices,
      warnings,
    }: { choices: TargetChoice[]; warnings: string[] } = await response.json();
    if (!dialog.open) return;
    render(
      <form>
        <label for="branch-target">
          What is {task.name || "this branch"} responsible for?
        </label>
        <select id="branch-target" name="target">
          {!choices.some((c) => c.target === current) ? (
            <option disabled value={current}>
              Unavailable · {current}
            </option>
          ) : null}
          {categories.map(([kind, label]) => {
            const group = choices.filter(
              (c) => c.target.split(":")[0] === kind,
            );
            return group.length ? (
              <optgroup key={kind} label={label}>
                {group.map((c) => (
                  <option key={c.target} value={c.target}>
                    {c.title}
                  </option>
                ))}
              </optgroup>
            ) : null;
          })}
        </select>
        <small>
          The left pane shows the document, artifact or service logs. The chat
          stays here.
        </small>
        {warnings.map((w) => (
          <p key={w}>{w}</p>
        ))}
        <output role="alert" />
        <div>
          <button type="button" onClick={() => dialog.close()}>
            Cancel
          </button>
          <button type="submit" class="primary">
            Save
          </button>
        </div>
      </form>,
      dialog,
    );
    const select = dialog.querySelector("select")!,
      button = dialog.querySelector<HTMLButtonElement>("[type=submit]")!;
    select.value = current;
    select.onchange = () => {
      button.disabled = select.value === current;
    };
    button.disabled = true;
    select.focus();
    dialog.querySelector("form")!.onsubmit = async (e) => {
      e.preventDefault();
      if (button.disabled) return;
      button.disabled = select.disabled = true;
      try {
        await save(select.value as BranchTarget);
        dialog.close();
      } catch (error) {
        dialog.querySelector("output")!.textContent = String(error);
        button.disabled = select.disabled = false;
      }
    };
  } catch (error) {
    if (dialog.open)
      render(
        <div>
          <p>{String(error)}</p>
          <button onClick={() => dialog.close()}>Close</button>
        </div>,
        dialog,
      );
  }
}

/** A new host on every reassignment keeps a late reply from overwriting another branch. */
export function showTarget(
  host: HTMLElement,
  workspace: string,
  task: Branch,
  openLinked: (ref: string, line?: number) => void,
) {
  const target = task.target!,
    name = nameOf(target),
    base = "/api/rays/" + encodeURIComponent(workspace);
  if (target.startsWith("service:") || target.startsWith("remote:")) {
    const remote = target.startsWith("remote:");
    host.className = "branch-logs";
    followLogs(
      host,
      base +
        (remote ? "/remote-services/" : "/services/") +
        encodeURIComponent(name),
      name,
      remote,
    );
    return;
  }
  host.className = "branch-document";
  render(<div class="document-reader" />, host);
  const reader = host.firstElementChild as HTMLElement;
  const load = async () => {
    const refs = new URLSearchParams();
    if (target.startsWith("workspace:") && !/\.md$/i.test(name)) {
      // Workspace books are a single document with an ordered set of chapters.
      const response = await fetch(
        "/api/board/project/" +
          encodeURIComponent(workspace) +
          "/doc?path=" +
          encodeURIComponent(workspace + "/" + name),
        { cache: "no-store" },
      );
      if (!response.ok) throw Error("Document unavailable.");
      const data = new DOMParser()
        .parseFromString(await response.text(), "text/html")
        .getElementById("doc-data");
      if (!data) throw Error("Document unavailable.");
      for (const part of JSON.parse(data.textContent!))
        refs.append("ref", "rays:" + part.rel);
    } else
      refs.append(
        "ref",
        target.startsWith("workspace:")
          ? "rays:" + workspace + "/" + name
          : target.startsWith("note:")
            ? "artifact:" + task.project + "/" + name
            : "repo:" + task.project + "/" + name,
      );
    if (host.isConnected)
      await readDocument(
        reader,
        { workspace, isOpen: () => host.isConnected, openLinked },
        refs,
        false,
      );
  };
  void load().catch(() => {
    reader.textContent = "Document unavailable.";
  });
}

/** Use the same permission-checked log endpoints as Services. Keep the reader's position unless following the tail. */
function followLogs(
  host: HTMLElement,
  url: string,
  name: string,
  remote: boolean,
) {
  render(
    <>
      <div class="branch-stream">
        <strong>{name}</strong>
        <select aria-label="Log stream">
          <option value="history">History</option>
          <option value="stdout">Output</option>
          <option value="stderr">Errors</option>
        </select>
      </div>
      <small role="status" />
      <pre tabindex="0" aria-label="Service logs" />
    </>,
    host,
  );
  const select = host.querySelector("select")!,
    notice = host.querySelector("small")!,
    pre = host.querySelector("pre")!;
  if (remote) select.value = "stdout";
  let timer: number,
    revision = 0;
  async function read() {
    if (!host.isConnected) return;
    const request = ++revision;
    try {
      if (document.hidden || !host.getClientRects().length) return;
      const response = await fetch(url + "/logs?stream=" + select.value, {
        cache: "no-store",
        signal: AbortSignal.timeout(remote ? 25000 : 6000),
      });
      if (response.status === 403)
        throw Error("You do not have access to these logs.");
      const data = await response.json();
      if (!response.ok) throw Error(data.error || "Logs unavailable.");
      if (request !== revision || !host.isConnected) return;
      const tail = pre.scrollHeight - pre.clientHeight - pre.scrollTop < 30;
      const text = data.output || "No output recorded.";
      if (pre.textContent !== text) pre.textContent = text;
      notice.textContent = data.notice || "";
      if (tail) pre.scrollTop = pre.scrollHeight;
    } catch (error) {
      if (request === revision) {
        pre.textContent = "";
        notice.textContent =
          error instanceof Error ? error.message : "Logs unavailable.";
      }
    } finally {
      if (request === revision && host.isConnected)
        timer = window.setTimeout(read, remote ? 10000 : 4000);
    }
  }
  select.onchange = () => {
    clearTimeout(timer);
    pre.textContent = "";
    notice.textContent = "Loading…";
    void read();
  };
  notice.textContent = "Loading…";
  void read();
}
