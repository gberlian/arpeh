/** Owner 29 Dec: inside a project there are artifacts (its index.tsx pages), documents and commands. Commands are the saved
 * requirement cards (board-tasks.ts); this lists the other two. Each item has an agent of its own (openItemTopic). */
import { readdirSync } from "node:fs";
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
  const found = pages(path.join(root, ray, ".apetown", "results", id)).map(
    (file) => ".apetown/" + file,
  );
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
