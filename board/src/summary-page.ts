/** The Result editor reads the workspace-owned .apetown/index.tsx module or .apetown/index.html shell.
 *
 *   GET  /api/rays/<ray>/projects/<id>/summary?source=tsx|html|auto
 *   POST /api/rays/<ray>/projects/<id>/summary {text, source} saves and commits one file
 *
 * GET and POST /summary/<card> edit only that branch’s index.tsx, including the starter.
 * Saving commits at once with "Result page edited by the owner", so the agent's end-of-turn merge never sees it as
 * uncommitted owner edits; other uncommitted files in the repository are left as they are. */
import { createHash } from "node:crypto";
import { measureSync } from "measure-fn";
import { boardTask } from "./board-tasks.ts";
import { branchPage } from "./project-items.ts";
import { readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import {
  DeliveryError,
  getBoardProject,
  OUTCOME_PAGE,
  privateResultPath,
  repositoryPreviewFile,
} from "./delivery-projects.ts";
import { gitQueued } from "./git-queue.ts";
import { atomicWrite } from "./harness/tasks.ts";
import { starterOutcomePage, starterBranchSource } from "./outcome-starter.ts";
import {
  compileResultModule,
  OUTCOME_MODULE,
  STARTER_RESULT_JSX,
} from "./result-jsx.ts";

export const SUMMARY_COMMIT = "Result page edited by the owner";
const MAX_BYTES = 2_000_000;

function sourceFile(source: unknown) {
  if (source === "tsx") return OUTCOME_MODULE;
  if (source === "html" || source === undefined) return OUTCOME_PAGE;
  throw new DeliveryError("Choose HTML or JSX source.");
}

export async function readSummaryPage(
  root: string,
  ray: string,
  id: string,
  host = "",
  input?: string,
) {
  getBoardProject(root, ray, id);
  const privateJsx = privateResultPath(root, ray, id, OUTCOME_MODULE);
  const preferJsx =
    !!privateJsx ||
    (!privateResultPath(root, ray, id, OUTCOME_PAGE) &&
      (!!repositoryPreviewFile(root, ray, id, OUTCOME_MODULE) ||
        !repositoryPreviewFile(root, ray, id, OUTCOME_PAGE)));
  const source =
    input === "auto" ? (preferJsx ? "tsx" : "html") : (input ?? "html");
  const file = repositoryPreviewFile(root, ray, id, sourceFile(source));
  if (file) return { text: readFileSync(file, "utf8"), exists: true, source };
  const text =
    source === "tsx"
      ? STARTER_RESULT_JSX
      : await starterOutcomePage(root, ray, id, host).text();
  return { text, exists: false, source };
}

/** Never accept a client-supplied path or use the project Result as a fallback. */
export function readBranchSource(
  root: string,
  ray: string,
  id: string,
  card: string,
) {
  const task = boardTask(root, ray, id, card);
  if (task.target && task.target !== "artifact")
    throw new DeliveryError("This branch no longer shows an artifact.", 409);
  const file = privateResultPath(root, ray, id, branchPage(card));
  const text = file ? readFileSync(file, "utf8") : starterBranchSource();
  const version = createHash("sha256")
    .update(file ? "file:" : "starter:")
    .update(text)
    .digest("hex");
  return { text, source: "tsx", exists: !!file, version };
}

export async function saveSummaryPage(
  root: string,
  ray: string,
  id: string,
  text: unknown,
  source?: unknown,
  branch?: { card: string; version: unknown },
) {
  const entry = branch ? branchPage(branch.card) : sourceFile(source);
  if (
    typeof text !== "string" ||
    !text.trim() ||
    text.length > MAX_BYTES ||
    text.includes("\0")
  )
    throw new DeliveryError("Enter the Result source (up to 2 MB).");
  if (branch || entry === OUTCOME_MODULE) {
    try {
      measureSync("Compile edited Result", () => {
        compileResultModule(text);
      });
    } catch (error) {
      throw new DeliveryError(
        "Could not compile the Result JSX: " + (error as Error).message,
        422,
      );
    }
  }
  const repo = realpathSync(path.join(root, ray));
  const top = await gitQueued(repo, ["rev-parse", "--show-toplevel"]);
  if (top.status || realpathSync(top.stdout.trim()) !== repo)
    throw new DeliveryError(
      "The workspace needs its own Git repository before saving a Result.",
      409,
    );
  // Check again after the queued Git read, immediately before the synchronous write.
  if (branch) {
    const current = readBranchSource(root, ray, id, branch.card);
    if (current.version !== branch.version)
      throw new DeliveryError(
        "This artifact changed while you were editing. Copy your changes and reopen the editor.",
        409,
      );
    if (text === current.text) return { commit: "", changed: false };
  }
  const file = privateResultPath(root, ray, id, entry, true)!;
  const relative = path.relative(repo, file);
  atomicWrite(file, text);
  const git = async (args: string[]) => {
    const result = await gitQueued(repo, args);
    if (result.status)
      throw new DeliveryError(
        "Saved, but the commit failed: " +
          (result.stderr || result.stdout).trim().split("\n")[0],
        500,
      );
    return result.stdout.trim();
  };
  // Some workspaces ignore generated files. Only the selected artifact is an explicit owner edit.
  await git(["add", ...(branch ? ["-f"] : []), "--", relative]);
  // Nothing changed: nothing to commit.
  if (!(await git(["status", "--porcelain", "--", relative])))
    return { commit: "", changed: false };
  // Only this file, whatever else is staged or changed in the repository.
  await git(["commit", "-m", SUMMARY_COMMIT, "--only", "--", relative]);
  return { commit: await git(["rev-parse", "--short", "HEAD"]), changed: true };
}
