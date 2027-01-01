import { resultNames } from "./result-paths.ts";
import { statSync } from "node:fs";
import type { SearchHit, SearchResults } from "./board-search-types.ts";
import { measure } from "measure-fn";
import { boardTasks } from "./board-tasks.ts";
import type { DecisionService, InboxItem } from "./decisions.ts";
import { boardProjects, listArtifacts } from "./delivery-projects.ts";
import { readSource, sourceFile } from "./doc-embeds.ts";
import { docsList, bookChapters } from "./docs-list.ts";
import { projectItems } from "./project-items.ts";
import { workspaceRows } from "./projects.ts";

type Place = {
  ray: string;
  workspace: string;
  names?: ReturnType<typeof resultNames>;
  id?: string;
  title?: string;
};
const compact = (s: string) => s.replace(/\s+/g, " ").trim();

/** Text ready to search: whitespace collapsed, with a lowercase copy to match against. */
type Prepared = { text: string; lower: string };
const prepare = (s: string): Prepared => {
  const text = compact(s);
  return { text, lower: text.toLowerCase() };
};

type PreparedFile = Prepared & {
  title: string;
  mtimeMs: number;
  ctimeMs: number;
  size: number;
};
const MAX_KEPT_CHARS = 40_000_000;
const kept = new Map<string, PreparedFile>();
let keptChars = 0;
function forget(file: string) {
  const old = kept.get(file);
  if (!old) return;
  kept.delete(file);
  keptChars -= old.text.length;
}

/** A document ready to search. Its text is kept in memory and read again only when the file changed.
 * sourceFile runs every time, so what a workspace may open is never answered from memory. */
function searchSource(root: string, ray: string, ref: string) {
  const roots = { rays: root, team: true };
  if (ref.startsWith("artifact:")) {
    const { title, text } = readSource(roots, ray, ref);
    return { title, ...prepare(text) };
  }
  const file = sourceFile(roots, ray, ref),
    { mtimeMs, ctimeMs, size } = statSync(file),
    old = kept.get(file);
  if (
    old &&
    old.mtimeMs === mtimeMs &&
    old.ctimeMs === ctimeMs &&
    old.size === size
  )
    return old;
  forget(file);
  const { title, text } = readSource(roots, ray, ref),
    entry = { title, ...prepare(text), mtimeMs, ctimeMs, size };
  kept.set(file, entry);
  keptChars += entry.text.length;
  for (const oldest of kept.keys()) {
    if (keptChars <= MAX_KEPT_CHARS) break;
    forget(oldest);
  }
  return entry;
}

/** A literal phrase, once per destination. Return just the surrounding text, not entire files. */
export function searchCollector(query: string) {
  const needle = compact(query).toLowerCase();
  const results: SearchResults = { hits: [], skipped: 0 };
  const add = (
    place: Place,
    kind: SearchHit["kind"],
    title: string,
    link: Record<string, string>,
    parts: (string | Prepared | undefined)[],
  ) => {
    const heading = compact(title);
    let excerpt = "";
    for (const part of parts) {
      if (!part) continue;
      const { text, lower } = typeof part === "string" ? prepare(part) : part,
        at = lower.indexOf(needle);
      if (at < 0) continue;
      const start = Math.max(0, at - 64),
        end = at + needle.length + 100;
      excerpt =
        (start ? "…" : "") +
        text.slice(start, end) +
        (end < text.length ? "…" : "");
      break;
    }
    if (!excerpt && !heading.toLowerCase().includes(needle)) return false;
    const params = new URLSearchParams({
      ...(place.id ? { project: place.names?.slug || place.id } : {}),
      ...link,
    });
    results.hits.push({
      kind,
      workspace: place.workspace,
      project: place.title || "",
      title: heading,
      excerpt,
      href:
        "/board/p/" +
        encodeURIComponent(place.ray) +
        (params.size ? "?" + params : ""),
    });
    return true;
  };
  return { results, add };
}

function decisionText({ decision, answer }: InboxItem) {
  if (!decision) return [];
  return [
    decision.questions ? decision.question : undefined,
    ...(decision.questions || [decision]).flatMap((q) => [
      q.question,
      ...(q.options || []).flatMap((o) => [o.label, o.detail]),
    ]),
    answer?.note,
    ...Object.values(answer?.answers || {}).map((a) => a.note),
  ];
}

/** Only the account's current tree, decision inbox and document reader are sources.
 * Yield between batches so a large library doesn't hold up chat and navigation. */
export async function searchBoard(
  root: string,
  mine: string[] | null,
  decisions: DecisionService,
  query: string,
  stopped = () => false,
) {
  const { results, add } = searchCollector(query);
  let slice = performance.now();
  for (const { ray, name } of workspaceRows(root, false, mine)) {
    await Bun.sleep(0);
    if (stopped()) break;
    const home = { ray, workspace: name || ray };
    const projects = boardProjects(root, ray).map(({ id, title, purpose }) => ({
      ...home,
      names: resultNames(root, ray, id),
      id,
      title,
      purpose,
    }));
    add(home, "Workspace", home.workspace, {}, []);
    for (const item of decisions.list([ray])) {
      const d = item.decision;
      if (!d) continue;
      const place = projects.find((p) => p.id === d.project) || home;
      add(place, "Decision", d.title, { decision: d.id }, decisionText(item));
    }
    const docs: {
      place: Place;
      ref: string;
      sources: string[];
      title?: string;
    }[] = [];
    for (const doc of docsList(root, ray)) {
      const book = !/\.md$/i.test(doc.path);
      const ref = (book ? "doc:" : "rays:") + doc.path;
      docs.push({
        place: home,
        ref,
        sources: book ? bookChapters(root, ray, doc.path) : [ref],
        title: doc.title,
      });
    }
    for (const project of projects) {
      const { id, title, purpose } = project;
      const place = project;
      add(place, "Project", title, {}, [purpose]);
      for (const task of boardTasks(root, ray, id))
        add(
          place,
          "Branch",
          task.name || task.text.split("\n")[0]!,
          { card: project.names?.cards[task.id]?.slug || task.id },
          [task.text],
        );
      for (const item of projectItems(root, ray, id)) {
        const ref = `repo:${id}/${item.path}`;
        docs.push({ place, ref, sources: [ref] });
      }
      for (const note of listArtifacts(root, ray, id)) {
        if (note.kind !== "note") continue;
        const ref = `artifact:${id}/${note.id}`;
        docs.push({ place, ref, sources: [ref], title: note.title });
      }
    }
    for (const { place, ref, sources, title } of docs) {
      for (const source of sources) {
        if (performance.now() - slice > 12) {
          await Bun.sleep(0);
          if (stopped()) return results;
          slice = performance.now();
        }
        try {
          const doc = searchSource(root, ray, source);
          if (
            add(place, "Document", title || doc.title, { doc: ref }, [
              doc,
              source.slice(source.indexOf("/") + 1),
            ])
          )
            break;
        } catch {
          results.skipped++;
        } // e.g. a deleted file or a source larger than the reader accepts
      }
    }
  }
  return results;
}

export async function searchResponse(
  url: URL,
  run: (query: string) => Promise<SearchResults>,
) {
  const query = (url.searchParams.get("q") || "").trim();
  const headers = { "cache-control": "private, no-store" };
  if (!query || query.length > 256)
    return Response.json(
      { error: "Enter a phrase of up to 256 characters." },
      { headers, status: 400 },
    );
  let data: SearchResults | undefined;
  // Never send the query or excerpts to telemetry.
  await measure("Search board", async () => {
    data = await run(query);
    return data.hits.length;
  });
  return data
    ? Response.json(data, { headers })
    : Response.json({ error: "Search unavailable." }, { headers, status: 503 });
}
