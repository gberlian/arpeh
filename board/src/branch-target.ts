import path from "node:path";
import { measureSync } from "measure-fn";
import {
  DeliveryError,
  getBoardProject,
  listArtifacts,
  projectCodeRepository,
  projectPreviewSpecs,
} from "./delivery-projects.ts";
import { projectItems } from "./project-items.ts";
import { docsList } from "./docs-list.ts";
import { projectServices } from "./services-tab.ts";
import { serviceBindings } from "./remote-services.ts";

/** One stable reference, never a URL, command, log snapshot or absolute filename. An omitted target is the branch's own artifact. */
export type BranchTarget =
  | "artifact"
  | `document:${string}`
  | `workspace:${string}`
  | `note:${string}`
  | `service:${string}`
  | `remote:${string}`;
export type TargetChoice = { target: BranchTarget; title: string };

/** Both the picker and agent edits use the board's existing document and service catalogs. */
export function branchTargets(
  root: string,
  ray: string,
  project: string,
  only?: string,
) {
  getBoardProject(root, ray, project);
  const choices: TargetChoice[] = [
    { target: "artifact", title: "Branch artifact" },
  ];
  const warnings: string[] = [];
  function add(kind: string, read: () => TargetChoice[]) {
    if (only && !only.startsWith(kind + ":")) return;
    const count = measureSync("List branch " + kind, () => {
      const rows = read();
      choices.push(...rows);
      return rows.length;
    });
    if (count == null) warnings.push("Could not list " + kind + " choices.");
  }
  add("document", () =>
    projectItems(root, ray, project).map((file) => ({
      target: `document:${file.path}`,
      title: file.path,
    })),
  );
  add("workspace", () =>
    docsList(root, ray).map((doc) => {
      const name = doc.path.slice(ray.length + 1);
      return { target: `workspace:${name}`, title: doc.title + " · " + name };
    }),
  );
  add("note", () =>
    listArtifacts(root, ray, project)
      .filter((a) => a.kind === "note")
      .map((note) => ({ target: `note:${note.id}`, title: note.title })),
  );
  add("service", () => {
    const repo = projectCodeRepository(root, ray, project);
    const declared = new Set(
      projectPreviewSpecs(root, ray, project).map((s) => s.name),
    );
    return projectServices(root, ray)
      .filter((s) => {
        if (declared.has(s.name)) return true;
        if (!s.directory) return false;
        const relative = repo && path.relative(repo, s.directory);
        return (
          (relative !== undefined &&
            relative !== ".." &&
            !relative.startsWith(".." + path.sep) &&
            !path.isAbsolute(relative)) ||
          s.directory.replaceAll("\\", "/").includes("/chats/" + project + "/")
        );
      })
      .map((s) => ({
        target: `service:${s.name}`,
        title: s.label ? s.label + " · " + s.name : s.name,
      }));
  });
  add("remote", () =>
    serviceBindings(ray, project)
      .filter((s) => s.manager !== "legacy" && !s.unsupported)
      .map((s) => ({
        target: `remote:${s.id}`,
        title: s.label + " · " + s.name,
      })),
  );
  return { choices, warnings };
}

export function branchTarget(
  root: string,
  ray: string,
  project: string,
  value: unknown,
  owner: boolean,
): BranchTarget {
  if (!owner)
    throw new DeliveryError(
      "Only the owner can change what a branch is responsible for.",
      403,
    );
  if (typeof value !== "string" || !value)
    throw new DeliveryError("Choose one document, artifact or service.");
  const { choices, warnings } = branchTargets(root, ray, project, value);
  const found = choices.find((c) => c.target === value);
  if (!found)
    throw new DeliveryError(
      warnings[0] ||
        "That document or service is not available to this project.",
    );
  return found.target;
}
