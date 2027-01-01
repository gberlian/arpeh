import type { ChatEvent } from "./project-chats.ts";
import { outsideOwnFiles } from "./generated-paths.ts";
import {
  changedCards,
  mainChange,
  type RequirementChange,
} from "./requirement-changes.ts";

/** One line of turns/<id>.changed.jsonl: files a merge brought to main, or Result files the turn wrote. */
/** added and deleted (owner 21 Dec) mark how a merge changed each file; from..to are its commits. */
export type Changed = {
  project?: string;
  /** The files are documents of the workspace itself, written by its agent. */
  workspace?: true;
  files?: string[];
  result?: string[];
  added?: string[];
  deleted?: string[];
  from?: string;
  to?: string;
  commits?: string[];
};
export type Produced =
  | { kind: "decision"; id: string; title: string; answered?: true }
  | {
      kind: "document";
      ref: string;
      name: string;
      result?: true;
      change?: "added" | "edited" | "deleted";
      from?: string;
      to?: string;
    }
  | {
      kind: "message";
      project: string;
      projectId: string;
      turn: string;
      text?: string;
      href?: string;
      selection?: string;
    }
  /** Without its status: the page reads the card's current one from the board it already polls. */
  | {
      kind: "requirement";
      id: string;
      projectId: string;
      text: string;
      change: RequirementChange;
    }
  | { kind: "more"; count: number };

const DOCUMENT = /\.(md|markdown|txt|csv)$/i;
/** Owner 21 Dec: code saved as text (server.ts.txt) is code, never a document. */
const CODE_AS_TEXT =
  /\.(ts|tsx|js|jsx|mjs|cjs|py|rb|go|rs|java|kt|swift|c|h|cpp|cs|php|sh|bash|zsh|json|ya?ml|toml|css|scss|html|sql|vue|svelte|lock|log|env)\.txt$/i;
export const isDocument = (file: string) =>
  DOCUMENT.test(file) && !CODE_AS_TEXT.test(file);
/** Owner 20 Dec: a turn that changed many documents shows the first few and how many more. */
const SHOWN_DOCUMENTS = 5;

/** Owner 20 Dec: what a turn produced, shown as links under its reply: decisions it asked or read the answer of,
 * documents and Result files it changed, and requests it sent to other projects' agents. */
export function turnProduced(
  events: readonly ChatEvent[],
  changed: readonly Changed[],
  ray: string,
  projectId: string | undefined,
  projects: () => { id: string; title: string }[],
  forwarded?: (projectId: string, text: string) => string | undefined,
  cards?: (projectId: string) => { id: string; text: string }[],
  resultPath = (id: string, file: string) => `.apetown/results/${id}/${file}`,
): Produced[] {
  const out: Produced[] = [],
    seen = new Set<string>();
  const add = (key: string, item: Produced) => {
    if (!seen.has(key)) {
      seen.add(key);
      out.push(item);
    }
  };
  const ends = new Map(
    events
      .filter((e): e is Extract<ChatEvent, { kind: "end" }> => e.kind === "end")
      .map((e) => [e.id, e]),
  );
  const requirements = new Map<
    string,
    Extract<Produced, { kind: "requirement" }>
  >();
  for (const e of events) {
    if (e.kind !== "start") continue;
    const end = ends.get(e.id);
    for (const card of end
      ? changedCards(e.name, e.input, end.output, cards)
      : []) {
      const named = String(
          (e.input as { project?: unknown } | null)?.project ?? "",
        )
          .trim()
          .toLowerCase(),
        before = requirements.get(card.id);
      const project =
        card.projectId ??
        (named
          ? projects().find(
              (p) => p.id === named || p.title.toLowerCase() === named,
            )?.id
          : projectId);
      requirements.set(card.id, {
        kind: "requirement",
        id: card.id,
        projectId: project ?? before?.projectId ?? "",
        text: card.text,
        change: mainChange(before?.change, card.change),
      });
    }
    if (!end || end.failed) continue;
    const picked =
      /(?:Requested|Runs on) ([\w.-]+)(?: with (\w+) thinking)? for this request only/.exec(
        end.output,
      );
    const badge = picked
      ? { selection: [picked[1], picked[2]].filter(Boolean).join(" · ") }
      : {};
    if (e.name === "ask_decision") {
      const m = /^Asked "(.*)" \((d-[\w-]+)\)/.exec(end.output);
      if (m) add("d:" + m[2], { kind: "decision", id: m[2]!, title: m[1]! });
    } else if (e.name === "decision_answer_read") {
      const m = /^(d-[\w-]+) "(.*?)" answered/.exec(end.output);
      if (m)
        add("d:" + m[1], {
          kind: "decision",
          id: m[1]!,
          title: m[2]!,
          answered: true,
        });
    } else if (e.name === "project_message") {
      const input = e.input as { project?: unknown; text?: unknown } | null,
        named = String(input?.project ?? "")
          .trim()
          .toLowerCase();
      const project = projects().find(
        (p) => p.id === named || p.title.toLowerCase() === named,
      );
      // Requests sent before 20 Dec name no turn: it is found by its text in the project's chat.
      const turn =
        /\(turn ([0-9a-f-]{36})\)/.exec(end.output)?.[1] ??
        (project && /^Sent to |is busy/.test(end.output)
          ? forwarded?.(
              project.id,
              "[Workspace agent] " + String(input?.text ?? "").trim(),
            )
          : undefined);
      if (turn && project)
        add("m:" + turn, {
          kind: "message",
          ...badge,
          project:
            /^(?:Sent to )?(.+?)(?:'s agent is busy| [(]turn )/.exec(
              end.output,
            )?.[1] ?? project.title,
          projectId: project.id,
          turn,
          text: String(input?.text ?? "")
            .trim()
            .slice(0, 4000),
        });
    } else if (e.name === "workspace_message") {
      // Owner 21 Dec: a request sent to another workspace (on this Mac or the server board) links to the turn it started there.
      const input = e.input as { text?: unknown } | null,
        m =
          /^Sent to (.+?) \(turn ([0-9a-f-]{36})\)[^]*?Opens at (\S+?)\.?(?:\s|$)/.exec(
            end.output,
          );
      if (m)
        add("m:" + m[2], {
          kind: "message",
          ...badge,
          project: m[1]!,
          projectId: "",
          turn: m[2]!,
          href: m[3]!,
          text: String(input?.text ?? "")
            .trim()
            .slice(0, 4000),
        });
    }
  }
  out.push(...requirements.values());
  const docs: Produced[] = [];
  const addDoc = (key: string, item: Produced) => {
    if (!seen.has(key)) {
      seen.add(key);
      docs.push(item);
    }
  };
  /** Branches write their pages at the same time: another branch's page counts only when a step of this turn names it. */
  let named: string | undefined;
  const touched = (file: string) => {
    const branch = /^branches\/([^/]+)\//.exec(file)?.[1];
    if (!branch) return true;
    named ??= events
      .map((e) => (e.kind === "start" ? JSON.stringify(e.input) : ""))
      .join("\n");
    // A command may name the page by the start of its ID: branches/7f50e033-*/index.tsx.
    return named.includes(branch.slice(0, 8));
  };
  for (const c of changed) {
    for (const file of c.files ?? [])
      if (
        (c.project || c.workspace) &&
        isDocument(file) &&
        !outsideOwnFiles(file)
      ) {
        const ref = c.project
          ? "repo:" + c.project + "/" + file
          : "rays:" + ray + "/" + file;
        const change = c.added?.includes(file)
          ? ("added" as const)
          : c.deleted?.includes(file)
            ? ("deleted" as const)
            : c.added || c.deleted
              ? ("edited" as const)
              : undefined;
        addDoc("f:" + ref, {
          kind: "document",
          ref,
          name: file,
          ...(change ? { change } : {}),
          ...(change && c.from && c.to ? { from: c.from, to: c.to } : {}),
        });
      }
    for (const file of c.result ?? [])
      if (projectId && !outsideOwnFiles(file) && touched(file))
        addDoc("r:" + file, {
          kind: "document",
          ref: "rays:" + ray + "/" + resultPath(projectId, file),
          name: file,
          result: true,
        });
  }
  out.push(...docs.slice(0, SHOWN_DOCUMENTS));
  if (docs.length > SHOWN_DOCUMENTS)
    out.push({ kind: "more", count: docs.length - SHOWN_DOCUMENTS });
  return out;
}
