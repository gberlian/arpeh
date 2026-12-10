/** The Result editor reads the project's .apetown/index.tsx module or .apetown/index.html shell.
 *
 *   GET  /api/rays/<ray>/projects/<id>/summary?source=tsx|html|auto
 *   POST /api/rays/<ray>/projects/<id>/summary {text, source} saves and commits one file
 *
 * Saving commits at once with "Result page edited by the owner", so the agent's end-of-turn merge never sees it as
 * uncommitted owner edits; other uncommitted files in the repository are left as they are. */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DeliveryError, getBoardProject, OUTCOME_PAGE, projectCodeRepository } from "./delivery-projects.ts";
import { gitQueued } from "./git-queue.ts";
import { atomicWrite } from "./harness/tasks.ts";
import { starterOutcomePage } from "./outcome-starter.ts";
import { compileResultModule, OUTCOME_MODULE, STARTER_RESULT_JSX } from "./result-jsx.ts";

export const SUMMARY_COMMIT = "Result page edited by the owner";
const MAX_BYTES = 2_000_000;

function repository(root: string, ray: string, id: string) {
  getBoardProject(root, ray, id);
  const repo = projectCodeRepository(root, ray, id);
  if (!repo) throw new DeliveryError("This project has no repository.", 404);
  return repo;
}

function sourceFile(source: unknown) {
  if (source === "tsx") return OUTCOME_MODULE;
  if (source === "html" || source === undefined) return OUTCOME_PAGE;
  throw new DeliveryError("Choose HTML or JSX source.");
}

export async function readSummaryPage(root: string, ray: string, id: string, host = "", input?: string) {
  const repo = repository(root, ray, id);
  const preferJsx = existsSync(path.join(repo, OUTCOME_MODULE)) || !existsSync(path.join(repo, OUTCOME_PAGE));
  const source = input === "auto" ? (preferJsx ? "tsx" : "html") : input ?? "html";
  const file = path.join(repo, sourceFile(source));
  if (existsSync(file)) return { text:readFileSync(file, "utf8"), exists:true, source };
  const text = source === "tsx" ? STARTER_RESULT_JSX : await starterOutcomePage(root, ray, id, host).text();
  return { text, exists:false, source };
}

export async function saveSummaryPage(root: string, ray: string, id: string, text: unknown, source?: unknown) {
  const relative = sourceFile(source);
  if (typeof text !== "string" || !text.trim() || text.length > MAX_BYTES || text.includes("\0")) throw new DeliveryError("Enter the Result source (up to 2 MB).");
  if (relative === OUTCOME_MODULE) {
    try { compileResultModule(text); }
    catch (error) { throw new DeliveryError("Could not compile the Result JSX: " + (error as Error).message, 422); }
  }
  const repo = repository(root, ray, id), file = path.join(repo, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  atomicWrite(file, text);
  const git = async (args: string[]) => {
    const result = await gitQueued(repo, args);
    if (result.status) throw new DeliveryError("Saved, but the commit failed: " + (result.stderr || result.stdout).trim().split("\n")[0], 500);
    return result.stdout.trim();
  };
  await git(["add", "--", relative]);
  // Nothing changed: nothing to commit.
  if (!(await git(["status", "--porcelain", "--", relative]))) return { commit: "", changed: false };
  // Only this file, whatever else is staged or changed in the repository.
  await git(["commit", "-m", SUMMARY_COMMIT, "--only", "--", relative]);
  return { commit: await git(["rev-parse", "--short", "HEAD"]), changed: true };
}
