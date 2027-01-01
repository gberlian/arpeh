import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
export type ReviewedTurn = {
  id: string;
  chat: string;
  branch: string;
  at: string;
};
/** One review. Its ID is the turn that wrote it. */
export type ReviewRun = {
  id: string;
  at: string;
  /** The chat it was written in. */
  chat: string;
  scheduled: boolean;
  report?: string;
  turns: ReviewedTurn[];
};
export type BranchReview = {
  id: string;
  from: { ray: string; project: string };
  to: { project: string; card: string };
  everyHours: number;
  lookedAt?: string;
  runs: ReviewRun[];
};
// Cross-workspace subscriptions belong to the owner, not to files checked into a workspace.
const folder = (root: string, ray: string) =>
  path.join(root, ".branch-reviews", ray);
const key = (id: string) => typeof id === "string" && /^[a-z0-9-]+$/.test(id);
function valid(r: BranchReview, ray: string) {
  return (
    key(ray) &&
    key(r?.id) &&
    key(r?.from?.ray) &&
    key(r?.from?.project) &&
    key(r?.to?.project) &&
    key(r?.to?.card) &&
    !(ray === r.from.ray && r.from.project === r.to.project) &&
    Number.isFinite(r.everyHours) &&
    r.everyHours > 0 &&
    Array.isArray(r.runs) &&
    r.runs.every(
      (run) =>
        key(run.id) &&
        key(run.chat) &&
        (!run.report || /^[\w-]+[.]md$/.test(run.report)) &&
        Array.isArray(run.turns),
    )
  );
}
export const readReviewJson = (file: string): any => {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
};

export function branchReviews(root: string, ray: string): BranchReview[] {
  const dir = folder(root, ray);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .flatMap((name) => {
      const r = readReviewJson(path.join(dir, name));
      return valid(r, ray) && name === r.id + ".json" ? [r] : [];
    });
}
export function saveBranchReview(
  root: string,
  ray: string,
  review: BranchReview,
) {
  if (!valid(review, ray)) throw Error("Invalid review schedule");
  const dir = folder(root, ray),
    file = path.join(dir, review.id + ".json"),
    temp = file + "." + process.pid + ".tmp";
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(temp, JSON.stringify(review, null, 2), { mode: 0o600 });
  renameSync(temp, file);
}
