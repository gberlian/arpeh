import { resultRelative, resultNames, cardId } from "./result-paths.ts";
/** The documents in a project's repository, each with an agent of its own (openItemTopic). Its branches are the saved
 * requirement cards (board-tasks.ts), each with a page of its own (branchPage). Owner 31 Dec: a project has no artifacts. */
import { lstatSync, readdirSync } from "node:fs";
import path from "node:path";
import {
  DeliveryError,
  projectCodeRepository,
  repositoryPreviews,
} from "./delivery-projects.ts";

/** Only a chat started before 31 Dec can still be about an artifact; it keeps a row of its own. */
export type ItemKind = "artifact" | "document";
/** A document's path is in the project's repository. */
export type ItemRef = { kind: ItemKind; path: string };
export type ProjectItem = ItemRef & { name: string };

export const itemId = (item: ItemRef) => item.kind + ":" + item.path;
/** The document an ID such as document:docs/plan.md names; nothing for a command's ID or name. */
export function itemNamed(value: unknown): ItemRef | undefined {
  const file = /^document:(.+)$/.exec(String(value ?? "").trim())?.[1];
  return file ? { kind: "document", path: file } : undefined;
}

/** The page of one branch (a requirement card), beside the project's own in its Result folder. */
export const branchPage = (card: string) =>
  ".apetown/branches/" + card + "/index.tsx";

/** The branches of a project that have a page, each with the time its file changed. */
export function branchPages(root: string, ray: string, project: string) {
  const names = resultNames(root, ray, project),
    folder = path.join(
      root,
      ray,
      resultRelative(root, ray, project),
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
    const id = names ? cardId(names, entry.name) : entry.name;
    if (id && file?.isFile()) found.set(id, String(file.mtimeMs));
  }
  return found;
}

export function projectItems(
  root: string,
  ray: string,
  id: string,
): ProjectItem[] {
  const repo = projectCodeRepository(root, ray, id),
    files = repo ? repositoryPreviews(repo) : [];
  return files
    .filter((file) => /\.(md|markdown|txt|csv)$/i.test(file.name))
    .map((file) => ({
      kind: "document" as const,
      path: file.name,
      name: file.name.replace(/^docs\//, "").replace(/\.(md|markdown)$/i, ""),
    }));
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
    throw new DeliveryError("This document is not in the project.", 404);
  return item;
}
