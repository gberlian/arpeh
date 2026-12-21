import type { ChatEvent } from "./project-chats.ts";
import { outsideOwnFiles } from "./generated-paths.ts";

/** One line of turns/<id>.changed.jsonl: files a merge brought to main, or Result files the turn wrote. */
export type Changed = { project?: string; files?: string[]; result?: string[] };
export type Produced =
  | { kind: "decision"; id: string; title: string; answered?: true }
  | { kind: "document"; ref: string; name: string; result?: true }
  | { kind: "message"; project: string; projectId: string; turn: string }
  | { kind: "more"; count: number };

const DOCUMENT = /\.(md|markdown|txt|csv)$/i;
/** Owner 21 Dec: code saved as text (server.ts.txt) is code, never a document. */
const CODE_AS_TEXT = /\.(ts|tsx|js|jsx|mjs|cjs|py|rb|go|rs|java|kt|swift|c|h|cpp|cs|php|sh|bash|zsh|json|ya?ml|toml|css|scss|html|sql|vue|svelte|lock|log|env)\.txt$/i;
export const isDocument = (file: string) => DOCUMENT.test(file) && !CODE_AS_TEXT.test(file);
/** Owner 20 Dec: a turn that changed many documents shows the first few and how many more. */
const SHOWN_DOCUMENTS = 5;

/** Owner 20 Dec: what a turn produced, shown as links under its reply: decisions it asked or read the answer of,
 * documents and Result files it changed, and requests it sent to other projects' agents. */
export function turnProduced(events: readonly ChatEvent[], changed: readonly Changed[], ray: string, projectId: string | undefined,
  projects: () => { id: string; title: string }[], forwarded?: (projectId: string, text: string) => string | undefined): Produced[] {
  const out: Produced[] = [], seen = new Set<string>();
  const add = (key: string, item: Produced) => { if (!seen.has(key)) { seen.add(key); out.push(item); } };
  const ends = new Map(events.filter((e): e is Extract<ChatEvent, { kind: "end" }> => e.kind === "end").map(e => [e.id, e]));
  for (const e of events) {
    if (e.kind !== "start") continue;
    const end = ends.get(e.id);
    if (!end || end.failed) continue;
    if (e.name === "ask_decision") {
      const m = /^Asked "(.*)" \((d-[\w-]+)\)/.exec(end.output);
      if (m) add("d:" + m[2], { kind: "decision", id: m[2]!, title: m[1]! });
    } else if (e.name === "decision_answer_read") {
      const m = /^(d-[\w-]+) "(.*?)" answered/.exec(end.output);
      if (m) add("d:" + m[1], { kind: "decision", id: m[1]!, title: m[2]!, answered: true });
    } else if (e.name === "project_message") {
      const input = e.input as { project?: unknown; text?: unknown } | null, named = String(input?.project ?? "").trim().toLowerCase();
      const project = projects().find(p => p.id === named || p.title.toLowerCase() === named);
      // Requests sent before 20 Dec name no turn: it is found by its text in the project's chat.
      const turn = /\(turn ([0-9a-f-]{36})\)/.exec(end.output)?.[1] ??
        (project && /^Sent to |is busy/.test(end.output) ? forwarded?.(project.id, "[Workspace agent] " + String(input?.text ?? "").trim()) : undefined);
      if (turn && project) add("m:" + turn, { kind: "message", project: project.title, projectId: project.id, turn });
    }
  }
  const docs: Produced[] = [];
  const addDoc = (key: string, item: Produced) => { if (!seen.has(key)) { seen.add(key); docs.push(item); } };
  for (const c of changed) {
    for (const file of c.files ?? []) if (c.project && isDocument(file) && !outsideOwnFiles(file)) addDoc("f:" + c.project + "/" + file, { kind: "document", ref: "repo:" + c.project + "/" + file, name: file });
    for (const file of c.result ?? []) if (projectId && !outsideOwnFiles(file)) addDoc("r:" + file, { kind: "document", ref: "rays:" + ray + "/.apetown/results/" + projectId + "/" + file, name: file, result: true });
  }
  out.push(...docs.slice(0, SHOWN_DOCUMENTS));
  if (docs.length > SHOWN_DOCUMENTS) out.push({ kind: "more", count: docs.length - SHOWN_DOCUMENTS });
  return out;
}
