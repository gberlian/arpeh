import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  createDeliveryProject,
  listArtifacts,
  publishArtifact,
} from "./delivery-projects.ts";
import { handleDocSources } from "./doc-embeds.ts";

function fixture() {
  const base = mkdtempSync(path.join(tmpdir(), "doc-delete-")),
    rays = path.join(base, "rays"),
    code = path.join(base, "code"),
    ws = path.join(rays, "ws"),
    repo = path.join(code, "repo");
  for (const dir of [
    ws + "/.board",
    ws + "/docs/projects/repo/docs",
    repo + "/docs",
    repo + "/src",
  ])
    mkdirSync(dir, { recursive: true });
  writeFileSync(
    ws + "/.board/project-repos.json",
    JSON.stringify({ "1": repo }),
  );
  writeFileSync(ws + "/docs/loose.md", "# Loose\n");
  writeFileSync(ws + "/docs/projects/repo/docs/public.md", "# Public\n");
  for (const name of ["plan.md", "public.md", "list.csv", "other.md"])
    writeFileSync(repo + "/docs/" + name, "# " + name + "\n");
  writeFileSync(repo + "/src/a.ts", "export {};\n");
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: repo, encoding: "utf8" });
  git("init", "--quiet");
  git("config", "user.name", "Tester");
  git("config", "user.email", "t@example.com");
  git("add", ".");
  git("commit", "--quiet", "-m", "First");
  const remove = async (refs: unknown, trusted = true) => {
    const response = await handleDocSources(
      new Request("http://localhost/api/rays/ws/source", {
        method: "POST",
        body: JSON.stringify({ delete: true, refs }),
      }),
      { rays, code },
      ["ws"],
      trusted,
    );
    return [response!.status, await response!.json()] as const;
  };
  return { base, ws, repo, git, remove };
}

test("a deleted document is committed alone, and its last text is kept", async () => {
  const { base, ws, repo, git, remove } = fixture();
  try {
    writeFileSync(repo + "/docs/plan.md", "# Plan\n\nNot committed yet\n");
    writeFileSync(repo + "/docs/other.md", "# Edited elsewhere\n");
    expect((await remove(["repo:1/docs/plan.md"], false))[0]).toBe(403);
    expect(existsSync(repo + "/docs/plan.md")).toBe(true);
    expect(await remove(["repo:1/docs/plan.md"])).toEqual([
      200,
      { deleted: ["repo:1/docs/plan.md"] },
    ]);
    expect(existsSync(repo + "/docs/plan.md")).toBe(false);
    expect(
      git("show", "--name-status", "--format=%s", "HEAD").trim().split(/\n+/),
    ).toEqual(["Delete docs/plan.md", "D\tdocs/plan.md"]);
    expect(git("status", "--porcelain").trim()).toBe("M docs/other.md");
    const bin = ws + "/.board/deleted-documents",
      kept = path.join(bin, readdirSync(bin)[0]!, "1-plan.md");
    expect(readFileSync(kept, "utf8")).toContain("Not committed yet");
    expect((await remove(["repo:1/docs/plan.md"]))[0]).toBe(404);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("any kind of document can be deleted, a public one with its source; code and closed folders cannot", async () => {
  const { base, ws, repo, remove } = fixture();
  try {
    writeFileSync(repo + "/docs/new.md", "# Never committed\n");
    for (const ref of [
      "rays:ws/docs/loose.md",
      "repo:1/docs/list.csv",
      "repo:1/docs/new.md",
      "repo:1/docs/public.md",
    ])
      expect((await remove([ref]))[0]).toBe(200);
    for (const file of [
      ws + "/docs/loose.md",
      repo + "/docs/list.csv",
      repo + "/docs/new.md",
      repo + "/docs/public.md",
      ws + "/docs/projects/repo/docs/public.md",
    ])
      expect([file, existsSync(file)]).toEqual([file, false]);
    expect((await remove(["repo:1/docs/other.md", "repo:1/src/a.ts"]))[0]).toBe(
      400,
    );
    expect((await remove(["rays:ws/.board/project-repos.json"]))[0]).toBe(403);
    expect((await remove([]))[0]).toBe(400);
    expect(
      existsSync(repo + "/docs/other.md") && existsSync(repo + "/src/a.ts"),
    ).toBe(true);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("a document Git refuses to delete is put back", async () => {
  const { base, repo, remove } = fixture();
  try {
    writeFileSync(
      repo + "/.git/hooks/pre-commit",
      "#!/bin/sh\necho no >&2\nexit 1\n",
      { mode: 0o755 },
    );
    const [status, body] = await remove(["repo:1/docs/plan.md"]);
    expect([status, body.error]).toEqual([
      409,
      "Not deleted: Git refused the change. no",
    ]);
    expect(readFileSync(repo + "/docs/plan.md", "utf8")).toBe("# plan.md\n");
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("a published file and a note can be deleted, and a copy of each is kept", async () => {
  const { base, ws, repo, git, remove } = fixture();
  try {
    const root = path.dirname(ws),
      id = randomUUID();
    createDeliveryProject(
      root,
      "ws",
      { id, title: "Demo", expectations: "It works" },
      repo,
    );
    const publish = (kind: string, value: string) =>
      publishArtifact(root, "ws", id, repo, {
        title: "A " + kind,
        expectation: 1,
        kind,
        value,
      });
    const file = publish("file", "docs/plan.md"),
      note = publish("note", "Remember the roses."),
      other = publish("note", "Stays.");
    for (const item of [file, note])
      expect((await remove([`artifact:${id}/${item.id}`]))[0]).toBe(200);
    expect(listArtifacts(root, "ws", id).map((item) => item.id)).toEqual([
      other.id,
    ]);
    // The published copy goes, not the file in the repository it was made from.
    expect(existsSync(repo + "/docs/plan.md")).toBe(true);
    expect(git("status", "--porcelain").trim()).toBe("");
    const bin = ws + "/.board/deleted-documents",
      kept = readdirSync(bin, { recursive: true }).map(String);
    expect(kept.filter((name) => name.endsWith("artifact.json"))).toHaveLength(
      2,
    );
    expect(kept.filter((name) => name.endsWith("content"))).toHaveLength(1);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
