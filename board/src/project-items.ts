/** The artifacts (index.tsx pages) and documents of a project. Its branches are the saved requirement cards (board-tasks.ts),
 * each with a page of its own (branchPage). Each item has an agent of its own (openItemTopic). */
import { lstatSync, readdirSync } from "node:fs";
import path from "node:path";
import {
  DeliveryError,
  OUTCOME_PAGE,
  projectCodeRepository,
  repositoryPreviews,
} from "./delivery-projects.ts";

export type ItemKind = "artifact" | "document";
/** An artifact's path starts with .apetown/, as in its preview address; a document's path is in the project's repository. */
export type ItemRef = { kind: ItemKind; path: string };
export type ProjectItem = ItemRef & { name: string };

export const itemId = (item: ItemRef) => item.kind + ":" + item.path;
/** The artifact or document an ID such as document:docs/plan.md names; nothing for a command's ID or name. */
export function itemNamed(value: unknown): ItemRef | undefined {
  const [, kind, file] =
    /^(artifact|document):(.+)$/.exec(String(value ?? "").trim()) ?? [];
  return kind && file ? { kind: kind as ItemKind, path: file } : undefined;
}

/** The page of one branch (a requirement card), beside the project's own in its Result folder. */
export const branchPage = (card: string) =>
  ".apetown/branches/" + card + "/index.tsx";

/** The branches of a project that have a page, each with the time its file changed. */
export function branchPages(root: string, ray: string, project: string) {
  const folder = path.join(
      root,
      ray,
      ".apetown",
      "results",
      project,
      "branches",
    ),
    found = new Map<string, string>();
  let children;
  try {
    children = readdirSync(folder, { withFileTypes: true });
  } catch {
    return found;
  }
  for (const entry of children) {
    if (!entry.isDirectory()) continue;
    const file = lstatSync(path.join(folder, entry.name, "index.tsx"), {
      throwIfNoEntry: false,
    });
    if (file?.isFile()) found.set(entry.name, String(file.mtimeMs));
  }
  return found;
}

/** Every index.tsx in the project's Result folder; links to other places are not followed. */
function pages(folder: string, inside = "", depth = 0): string[] {
  let children;
  try {
    children = readdirSync(path.join(folder, inside), { withFileTypes: true });
  } catch {
    return [];
  }
  return children
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      if (entry.name.startsWith(".") || entry.name === "node_modules")
        return [];
      const relative = inside ? inside + "/" + entry.name : entry.name;
      if (entry.isDirectory())
        return depth < 4 ? pages(folder, relative, depth + 1) : [];
      return entry.isFile() && entry.name === "index.tsx" ? [relative] : [];
    });
}

export function projectItems(
  root: string,
  ray: string,
  id: string,
): ProjectItem[] {
  const repo = projectCodeRepository(root, ray, id),
    files = repo ? repositoryPreviews(repo) : [];
  // A branch's page belongs to that branch, not to the project's artifacts.
  const found = pages(path.join(root, ray, ".apetown", "results", id))
    .filter((file) => !file.startsWith("branches/"))
    .map((file) => ".apetown/" + file);
  // A project whose page is still in its own repository keeps it as its artifact.
  if (!found.length && files.some((file) => file.name === OUTCOME_PAGE))
    found.push(OUTCOME_PAGE);
  return [
    ...found.map((file) => ({
      kind: "artifact" as const,
      path: file,
      name:
        path.posix.dirname(file).split("/").slice(1).join("/") || "Main page",
    })),
    ...files
      .filter((file) => /\.(md|markdown|txt|csv)$/i.test(file.name))
      .map((file) => ({
        kind: "document" as const,
        path: file.name,
        name: file.name.replace(/^docs\//, "").replace(/\.(md|markdown)$/i, ""),
      })),
  ];
}

export function findProjectItem(
  root: string,
  ray: string,
  project: string,
  input: unknown,
): ProjectItem {
  const { kind, path: file } = (
    typeof input === "object" && input ? input : {}
  ) as Record<string, unknown>;
  const item = projectItems(root, ray, project).find(
    (one) => one.kind === kind && one.path === file,
  );
  if (!item)
    throw new DeliveryError(
      "This artifact or document is not in the project.",
      404,
    );
  return item;
}
