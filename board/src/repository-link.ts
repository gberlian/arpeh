/** One owner-configured pair. Git transports objects, the existing private board bridge acknowledges the exact review ref. */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { measure } from "measure-fn";
import { installDir } from "./config.ts";
import { gitQueued } from "./git-queue.ts";
import {
  projectMainBranch,
  projectCodeRepository,
} from "./delivery-projects.ts";
import { remoteBoards } from "./remote-boards.ts";
import { remoteJson, remoteWrite } from "./harness/workspace-messages.ts";
import { withMergeLock } from "./harness/agent-merge.ts";
import { atomicWrite } from "./harness/tasks.ts";
import { z } from "zod";

const place = z.object({
  workspace: z.string().regex(/^[a-z0-9-]+$/),
  project: z.uuid(),
  title: z.string().min(1),
  repository: z.string().min(1),
  branch: z.string().min(1),
});
const oid = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/);
const pairSchema = z.object({
  side: z.enum(["local", "server"]),
  board: z.string().min(1),
  origin: z.string().optional(),
  retiredTip: oid.optional(),
  local: place,
  server: place,
});
type Pair = z.infer<typeof pairSchema>;
const refs = z.array(
  z.object({
    name: z
      .string()
      .min(1)
      .regex(/^[^\s\x00-\x1f]+$/),
    hash: oid,
  }),
);
type Heads = z.infer<typeof refs>;
const parcel = z.object({
  local: place,
  server: place,
  base: oid,
  head: oid,
  branches: refs,
});
export function repositoryLink(
  root: string,
  workspace: string,
  project: string,
) {
  const file = path.join(installDir(), "repository-links.json");
  if (!existsSync(file)) return;
  const rows = JSON.parse(readFileSync(file, "utf8")) as unknown[];
  const matches = rows
    .filter((row: any) => row?.[row?.side]?.project === project)
    .map((row) => pairSchema.parse(row));
  if (!matches.length) return;
  const pair = matches[0],
    here = pair[pair.side];
  if (
    matches.length !== 1 ||
    here.workspace !== workspace ||
    projectCodeRepository(root, workspace, project) !== here.repository
  )
    throw Error("Check the repository link: the workspace or folder changed.");
  return pair;
}
const review = (pair: Pair) =>
  "mac/" + pair.local.project + "/" + pair.local.branch;
const inbox = (hash: string) => "refs/arpeh/inbox/" + hash;
const receipt = (pair: Pair) =>
  path.join(installDir(), "review-" + pair.server.project + ".json");
const target = (pair: Pair) =>
  "/api/rays/" +
  pair.server.workspace +
  "/projects/" +
  pair.server.project +
  "/code/sync";
const boardFor = (pair: Pair) => {
  const board = remoteBoards().find((b) => b.name === pair.board);
  if (!board) throw Error("The linked board is not configured.");
  return board;
};
async function git(dir: string, ...args: string[]) {
  const r = await gitQueued(dir, args, { timeout: 30000 });
  if (r.status)
    throw Error(
      "Git " + args[0] + " failed. Check the linked repository and retry.",
    );
  return r.stdout.trim();
}
async function heads(dir: string): Promise<Heads> {
  const lines = await git(
    dir,
    "for-each-ref",
    "--format=%(refname:lstrip=2) %(objectname)",
    "refs/heads/",
  );
  return lines
    .split("\n")
    .filter(Boolean)
    .map((row) => {
      const [name, hash] = row.split(" ");
      return { name, hash };
    });
}
const hashOf = (rows: Heads, branch: string) =>
  rows.find((r) => r.name === branch)?.hash;
const same = (a: Pair["local"], b: Pair["local"]) =>
  a.workspace === b.workspace &&
  a.project === b.project &&
  a.repository === b.repository &&
  a.branch === b.branch;
async function selected(root: string, pair: Pair) {
  const here = pair[pair.side];
  const branch =
    projectMainBranch(root, here.workspace, here.project) ||
    (await git(here.repository, "branch", "--show-current"));
  if (branch !== here.branch)
    throw Error("Select " + here.branch + " to use this repository link.");
  return git(here.repository, "rev-parse", "--verify", "refs/heads/" + branch);
}
export async function serverSnapshot(root: string, pair: Pair) {
  if (pair.side !== "server") throw Error("Not a receiving project.");
  const branches = await heads(pair.server.repository);
  const base = await selected(root, pair);
  return { local: pair.local, server: pair.server, branches, base };
}
async function peer(pair: Pair) {
  const data = await remoteJson(boardFor(pair).url, target(pair), {
    signal: AbortSignal.timeout(3500),
  });
  const view = z
    .object({ local: place, server: place, branches: refs, base: oid })
    .parse(data);
  if (!same(pair.local, view.local) || !same(pair.server, view.server))
    throw Error("The two boards disagree about the paired projects.");
  return view;
}
export async function linkView(root: string, pair: Pair) {
  const local = pair.side === "local",
    here = pair[pair.side];
  const current = await heads(here.repository);
  let remote: Heads | undefined, at: string | undefined;
  if (local) {
    remote = await peer(pair)
      .then((p) => p.branches)
      .catch(() => undefined);
  } else if (existsSync(receipt(pair))) {
    const last = JSON.parse(readFileSync(receipt(pair), "utf8"));
    if (same(last.local, pair.local) && same(last.server, pair.server)) {
      remote = last.branches;
      at = last.at;
    }
  }
  const server = local ? remote : current,
    mac = local ? current : remote;
  const branch = review(pair),
    shared = hashOf(server ?? [], pair.server.branch),
    sent = hashOf(server ?? [], branch),
    tip = hashOf(mac ?? [], pair.local.branch);
  const active =
    projectMainBranch(root, here.workspace, here.project) ||
    (await git(here.repository, "branch", "--show-current"));
  return {
    side: pair.side,
    active,
    local: { ...pair.local, branches: mac },
    server: { ...pair.server, branches: server },
    at,
    review: branch,
    shared,
    sent,
    tip,
    status:
      active !== here.branch
        ? "Select " + here.branch + " to sync"
        : !shared
          ? "Server not verified"
          : !tip
            ? "No local snapshot"
            : shared === tip
              ? "Matches shared main"
              : sent === tip
                ? "Synced for review"
                : sent
                  ? "Review differs from local"
                  : "Not sent for review",
  };
}
// A ref is never inferred from a URL or request. Reject split push URLs, stale links and Git mirrors.
async function verifyOrigin(pair: Pair) {
  const dir = pair.local.repository;
  for (const flags of [[], ["--push"]]) {
    const url = await git(
      dir,
      "remote",
      "get-url",
      ...flags,
      "--all",
      "origin",
    );
    if (
      url.includes("\n") ||
      url !== pair.origin ||
      !(
        url === pair.server.repository ||
        (/^ssh:\/\//.test(url) &&
          new URL(url).pathname === pair.server.repository)
      )
    )
      throw Error("Origin must point to the linked server repository.");
  }
  const mirror = await gitQueued(dir, [
    "config",
    "--bool",
    "--get",
    "remote.origin.mirror",
  ]);
  if (mirror.stdout.trim() === "true") throw Error("Cannot sync a mirror.");
}
export async function linkedTransfer(root: string, pair: Pair, push: boolean) {
  if (pair.side !== "local")
    throw Error("Use the local project to sync. Server main is protected.");
  return withMergeLock(
    pair.local.repository,
    async () => {
      const dir = pair.local.repository,
        head = await selected(root, pair);
      await verifyOrigin(pair);
      const { base } = await peer(pair);
      const main = pair.server.branch;
      await git(
        dir,
        "fetch",
        "--no-tags",
        "origin",
        "refs/heads/" + main + ":refs/remotes/origin/" + main,
      );
      if ((await git(dir, "rev-parse", "refs/remotes/origin/" + main)) !== base)
        throw Error("Shared main changed. Refresh and try again.");
      if (!push) {
        if (head === base) return { note: "Matches shared main." };
        if (
          !(await gitQueued(dir, ["merge-base", "--is-ancestor", base, head]))
            .status
        )
          return { note: "Already includes shared main." };
        if (
          (await gitQueued(dir, ["merge-base", "--is-ancestor", head, base]))
            .status
        )
          throw Error(
            "Both copies have new commits. Reconcile them locally before pushing.",
          );
        if ((await git(dir, "branch", "--show-current")) === pair.local.branch)
          await git(
            dir,
            "merge",
            "--ff-only",
            "--no-autostash",
            "--no-overwrite-ignore",
            base,
          );
        else
          await git(
            dir,
            "fetch",
            "--no-tags",
            ".",
            base + ":refs/heads/" + pair.local.branch,
          );
        return { note: "Pulled shared main at " + base.slice(0, 10) + "." };
      }
      if (
        (await gitQueued(dir, ["merge-base", "--is-ancestor", base, head]))
          .status
      )
        throw Error("Not pushed: shared main has newer work. Pull first.");
      const branches = await heads(dir);
      if (hashOf(branches, pair.local.branch) !== head)
        throw Error("Local branch changed. Retry Push.");
      if (head !== base)
        await git(
          dir,
          "push",
          "--no-follow-tags",
          "--recurse-submodules=no",
          "origin",
          head + ":" + inbox(head),
        );
      const response = await remoteWrite(
        boardFor(pair),
        pair.server.workspace,
        target(pair),
        { local: pair.local, server: pair.server, branches, head, base },
      );
      if (response.head !== head || response.base !== base)
        throw Error("Server pull not confirmed. Refresh before retrying.");
      return {
        note:
          head === base
            ? "Server confirmed the same commit."
            : `Server pulled ${head.slice(0, 10)} for review. Live main unchanged.`,
      };
    },
    3000,
  );
}
export async function receiveReview(root: string, pair: Pair, body: unknown) {
  const sent = parcel.parse(body);
  if (
    pair.side !== "server" ||
    !same(pair.local, sent.local) ||
    !same(pair.server, sent.server) ||
    hashOf(sent.branches, pair.local.branch) !== sent.head
  )
    throw Error("Wrong source or destination for this review.");
  const dir = pair.server.repository,
    dest = "refs/heads/" + review(pair);
  return withMergeLock(
    dir,
    async () => {
      const { base, head } = sent;
      if ((await selected(root, pair)) !== base)
        throw Error("Server main moved. Pull first.");
      if (head !== base) {
        if (
          (await gitQueued(dir, ["merge-base", "--is-ancestor", base, head]))
            .status
        )
          throw Error("Review lacks shared work.");
        if (
          (
            await gitQueued(dir, ["rev-parse", "--verify", dest])
          ).stdout.trim() !== head
        ) {
          if ((await git(dir, "rev-parse", "--verify", inbox(head))) !== head)
            throw Error("Missing incoming commit.");
          // Fetch into a branch: Git itself refuses a non-fast-forward or a checked-out destination.
          await measure("Pull review branch", () =>
            git(
              dir,
              "fetch",
              "--no-tags",
              "--no-write-fetch-head",
              ".",
              head + ":" + dest,
            ),
          ).catch(() => {
            throw Error(
              "Server review not updated. Preserve and reconcile its existing work first.",
            );
          });
        }
        if ((await git(dir, "rev-parse", "--verify", dest)) !== head)
          throw Error("Review changed during pull.");
        await gitQueued(dir, ["update-ref", "-d", inbox(head), head]);
      }
      if ((await selected(root, pair)) !== base)
        throw Error("Shared main moved during sync. Refresh before review.");
      atomicWrite(
        receipt(pair),
        JSON.stringify({ ...sent, at: new Date().toISOString() }),
      );
      return { base, head };
    },
    3000,
  );
}

/** Same project coordinates for general and task chats. Do not expose either machine's other folders or credentials. */
export async function repositoryPosition(
  root: string,
  workspace: string,
  project: string,
  checkout: string,
) {
  try {
    const pair = repositoryLink(root, workspace, project);
    if (!pair) return "";
    const position = await linkView(root, pair);
    const [branch, tip] = await Promise.all([
      git(checkout, "branch", "--show-current"),
      git(checkout, "rev-parse", "--short", "HEAD"),
    ]);
    const point = (p: Pair["local"]) =>
      `${p.workspace} / ${p.title} (${p.project}) · ${p.branch}`;
    return [
      "## Linked repository",
      `Here: ${pair.side} · ${workspace} / ${project} · checkout ${branch || "detached"} at ${tip}. Active project branch: ${position.active}.`,
      `Local: ${point(pair.local)} at ${position.tip?.slice(0, 10) ?? "unknown"}${position.at ? " as of push " + position.at : ""}.`,
      `Server: ${point(pair.server)} at ${position.shared?.slice(0, 10) ?? "unverified"}.`,
      `Review: ${position.review} at ${position.sent?.slice(0, 10) ?? "not confirmed"}. ${position.status}.`,
      pair.side === "local"
        ? "Start from current server main; if it diverges, preserve local work and reconcile it before pushing."
        : "Local branch positions are from the last confirmed Push.",
      "Push for review sends committed project work only. It is not a merge into shared main or a release. Do not push to shared main.",
    ].join("\n");
  } catch {
    return "Linked repository: current position unknown. Verify both sides before syncing.";
  }
}
