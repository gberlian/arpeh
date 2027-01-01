/** Owner 31 Dec: each branch has its own worktree with a status of how it is merged or not. Read from Git when asked,
 * because the saved outcome of the last merge says nothing about what the agent changed since. */
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  projectCodeRepository,
  projectMainBranch,
} from "./delivery-projects.ts";
import { gitQueued } from "./git-queue.ts";
import { readMerges } from "./harness/agent-merge.ts";
import {
  checkoutOfRepository,
  checkoutPath,
  listProjectChats,
} from "./harness/project-chats.ts";

export type BranchMerge = {
  card: string;
  branch: string;
  state: "merged" | "open" | "conflict" | "empty" | "unknown";
  /** The state in plain words. */
  line: string;
  /** Commits the main branch lacks, commits it has more, and files changed but not committed. */
  ahead: number;
  behind: number;
  changed: number;
};

const count = (n: number, word: string) =>
  n + " " + word + (n === 1 ? "" : "s");

export function mergeState(input: {
  main: string;
  ahead: number;
  behind: number;
  changed: number;
  /** Something of this branch reached the main branch before. */
  mergedBefore: boolean;
  /** Files of the conflict that stopped the last merge. */
  conflict?: string[];
}): Pick<BranchMerge, "state" | "line"> {
  const { main, ahead, behind, changed, conflict } = input;
  if (conflict && ahead)
    return {
      state: "conflict",
      line:
        "Not merged: conflicts with " +
        main +
        (conflict.length ? " in " + conflict.slice(0, 3).join(", ") : ""),
    };
  if (ahead || changed)
    return {
      state: "open",
      line:
        "Not merged: " +
        [
          ahead ? count(ahead, "commit") : "",
          changed ? count(changed, "uncommitted file") : "",
        ]
          .filter(Boolean)
          .join(", "),
    };
  const later = behind
    ? "; " + main + " has " + count(behind, "newer commit")
    : "";
  return input.mergedBefore
    ? { state: "merged", line: "Merged into " + main + later }
    : { state: "empty", line: "Nothing to merge yet" + later };
}

function hasOwnCommits(chatDir: string) {
  try {
    return (
      JSON.parse(readFileSync(path.join(chatDir, "own-commits.json"), "utf8"))
        .length > 0
    );
  } catch {
    return false;
  }
}

/** The branch of a project that its other branches merge into. */
export const mainBranch = async (
  root: string,
  ray: string,
  project: string,
  repo: string,
) =>
  projectMainBranch(root, ray, project) ||
  (
    await gitQueued(repo, ["symbolic-ref", "--quiet", "--short", "HEAD"])
  ).stdout.trim();

/** The merge status of every branch of a project that has a worktree, or of one card's branch. */
export async function branchMerges(
  root: string,
  ray: string,
  project: string,
  card = "",
): Promise<BranchMerge[]> {
  const repo = projectCodeRepository(root, ray, project);
  if (!repo) return [];
  const seen = new Set<string>(),
    chats = listProjectChats(root, ray).filter((chat) => {
      const own = chat.topic?.card;
      // The newest chat of a card is its branch.
      if (chat.projectId !== project || !own || seen.has(own)) return false;
      seen.add(own);
      return !card || own === card;
    });
  if (!chats.length) return [];
  const main = await mainBranch(root, ray, project, repo),
    merges: BranchMerge[] = [];
  for (const chat of chats) {
    if (!chat.branch) continue;
    const checkout = checkoutPath(root, ray, chat.id),
      dir = path.dirname(checkout),
      base = { card: chat.topic!.card!, branch: chat.branch },
      unknown: BranchMerge = {
        ...base,
        state: "unknown",
        line: "Merge status unavailable",
        ahead: 0,
        behind: 0,
        changed: 0,
      };
    if (!main || !checkoutOfRepository(checkout, repo)) {
      merges.push(unknown);
      continue;
    }
    const commits = await gitQueued(repo, [
        "rev-list",
        "--left-right",
        "--count",
        "refs/heads/" + main + "...refs/heads/" + chat.branch,
      ]),
      // Without optional locks: the agent may be using Git in this worktree now.
      files = await gitQueued(checkout, [
        "--no-optional-locks",
        "status",
        "--porcelain=v2",
        "--branch",
        "--untracked-files=all",
      ]),
      numbers = /^([0-9]+)[^0-9]+([0-9]+)/.exec(commits.stdout.trim());
    const lines = files.stdout.split("\n");
    if (
      commits.status ||
      files.status ||
      !numbers ||
      !lines.includes("# branch.head " + chat.branch)
    ) {
      merges.push(unknown);
      continue;
    }
    const last = readMerges(dir)[project],
      sizes = {
        ahead: Number(numbers[2]),
        behind: Number(numbers[1]),
        changed: lines.filter((line) => line && !line.startsWith("# ")).length,
      };
    merges.push({
      ...base,
      ...sizes,
      ...mergeState({
        main,
        ...sizes,
        mergedBefore: last?.status === "merged" || hasOwnCommits(dir),
        conflict: last?.status === "conflict" ? (last.files ?? []) : undefined,
      }),
    });
  }
  return merges;
}
