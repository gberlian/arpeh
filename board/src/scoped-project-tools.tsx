// @jsxImportSource jsx-ai
import { lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import type { CanonicalToolCall } from "jsx-ai";
import {
  boardProjects,
  DELIVERY_ID,
  deliveryProjectFolder,
  projectCodeRepository,
  projectRepository,
} from "./delivery-projects.ts";
import { taskLane } from "./card-lane.ts";
import type { BoardTask } from "./board-tasks.ts";

const allowedDocument =
  /^(?:(?:docs|chapters)\/)?(?:[\p{L}\p{N}_ -][\p{L}\p{N}._ -]*\/)*[\p{L}\p{N}_ -][\p{L}\p{N}._ -]*\.(?:md|markdown)$/iu;
const under = (base: string, target: string) =>
  target === base || target.startsWith(base + path.sep);
const canonical = (file: string) => realpathSync.native(file);

export function scopedRepository(
  root: string,
  workspace: string,
  project: string,
): string | undefined {
  try {
    const repo = projectRepository(root, workspace, project);
    if (!repo) return;
    const base = canonical(repo);
    if (!lstatSync(path.join(base, ".git")).isDirectory()) return;
    // Neither a shared checkout, a parent checkout nor an alias of a sibling is a project boundary.
    if (under(base, canonical(path.join(root, workspace)))) return;
    for (const sibling of boardProjects(root, workspace)) {
      if (sibling.id === project) continue;
      const other = projectCodeRepository(root, workspace, sibling.id);
      if (
        other &&
        (under(base, canonical(other)) || under(canonical(other), base))
      )
        return;
    }
    return base;
  } catch {
    return;
  }
}

export function scopedDocument(repo: string | undefined, file: unknown) {
  if (
    !repo ||
    typeof file !== "string" ||
    file.length > 300 ||
    !allowedDocument.test(file) ||
    (file.includes("/") && !/^(docs|chapters)\//.test(file))
  )
    return;
  try {
    const absolute = path.join(repo, file),
      info = lstatSync(absolute);
    if (
      !info.isFile() ||
      info.nlink !== 1 ||
      info.size > 64_000 ||
      canonical(absolute) !== absolute
    )
      return;
    const data = readFileSync(absolute);
    if (data.includes(0)) return;
    return data.toString("utf8");
  } catch {
    return;
  }
}

export function scopedDocuments(repo: string | undefined) {
  const rows: string[] = [];
  if (!repo) return rows;
  function visit(dir: string, depth: number) {
    try {
      for (const entry of readdirSync(path.join(repo!, dir), {
        withFileTypes: true,
      })) {
        if (rows.length >= 200) break;
        const file = dir ? `${dir}/${entry.name}` : entry.name;
        if (
          entry.isDirectory() &&
          ((depth === 0 && /^(docs|chapters)$/.test(file)) ||
            (depth > 0 && depth < 5 && !entry.name.startsWith(".")))
        )
          visit(file, depth + 1);
        if (entry.isFile() && scopedDocument(repo, file) !== undefined)
          rows.push(file);
      }
    } catch {
      /* no readable directory */
    }
  }
  visit("", 0);
  return rows.sort();
}

export function scopedRequirements(
  root: string,
  workspace: string,
  project: string,
) {
  const dir = path.join(
    deliveryProjectFolder(path.resolve(root), workspace, project),
    "tasks",
  );
  try {
    const expected = path.join(
      deliveryProjectFolder(canonical(root), workspace, project),
      "tasks",
    );
    if (canonical(dir) !== expected) return [];
    return readdirSync(dir, { withFileTypes: true })
      .filter(
        (entry) =>
          entry.isFile() &&
          entry.name.endsWith(".json") &&
          DELIVERY_ID.test(entry.name.slice(0, -5)),
      )
      .slice(0, 1000)
      .flatMap((entry) => {
        try {
          const file = path.join(expected, entry.name),
            stat = lstatSync(file);
          if (!stat.isFile() || stat.nlink !== 1 || stat.size > 2_000_000)
            return [];
          const task = JSON.parse(readFileSync(file, "utf8")) as BoardTask;
          if (
            task.project !== project ||
            task.archived ||
            typeof task.text !== "string"
          )
            return [];
          const lane = taskLane(task);
          return [
            {
              id: entry.name.slice(0, -5),
              name:
                typeof task.name === "string"
                  ? task.name.slice(0, 40)
                  : undefined,
              area:
                typeof task.area === "string"
                  ? task.area.slice(0, 40)
                  : undefined,
              plan:
                typeof task.plan === "string"
                  ? task.plan.slice(0, 600)
                  : undefined,
              proves:
                typeof task.proves === "string"
                  ? task.proves.slice(0, 600)
                  : undefined,
              text: task.text.slice(0, 4000),
              detail:
                typeof task.details === "string"
                  ? task.details.slice(0, 2000)
                  : undefined,
              status:
                lane === "unbuilt"
                  ? "not built yet"
                  : lane === "unknown"
                    ? "not known"
                    : lane,
            },
          ];
        } catch {
          return [];
        }
      });
  } catch {
    return [];
  }
}

export const scopedTools = (
  <>
    <tool
      name="board_status"
      description="Read the requirements of this project."
    />
    <tool
      name="list_documents"
      description="List Markdown documents in this project's repository."
    />
    <tool
      name="read_document"
      description="Read one of this project's Markdown documents by its listed relative path."
    >
      <param name="path" type="string" required>
        Relative document path
      </param>
    </tool>
  </>
);

export function scopedTool(
  root: string,
  workspace: string,
  project: string,
  call: CanonicalToolCall,
) {
  const deny = {
    content: "Not available to this project agent.",
    isError: true,
  };
  // This dispatcher receives only a server-issued project. Never select a project or a path root from model input.
  const keys = Object.keys(call.args);
  if (call.name === "board_status" && !keys.length)
    return {
      content: JSON.stringify(
        scopedRequirements(root, workspace, project),
      ).slice(0, 36_000),
    };
  if (call.name === "list_documents" && !keys.length)
    return {
      content: JSON.stringify(
        scopedDocuments(scopedRepository(root, workspace, project)),
      ),
    };
  if (
    call.name === "read_document" &&
    keys.length === 1 &&
    keys[0] === "path"
  ) {
    const text = scopedDocument(
      scopedRepository(root, workspace, project),
      call.args.path,
    );
    if (text !== undefined) return { content: text };
  }
  return deny;
}
