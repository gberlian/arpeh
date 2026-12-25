// One project, one repository (owner 6 Dec): a new repository goes in the Settings folder, an existing folder or a
// GitHub repository is taken only when no other project uses it.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  createDeliveryProject,
  projectCodeRepository,
} from "./delivery-projects.ts";
import {
  githubUrl,
  listRepositoryFolders,
  parseRepositoryChoice,
  provisionRepository,
} from "./project-repository.ts";

const id = (n: number) => `0000000${n}-0000-4000-8000-000000000000`;

test("new, folder and GitHub repositories are provisioned once and never shared", async () => {
  const base = mkdtempSync(path.join(tmpdir(), "project-repo-"));
  try {
    const root = path.join(base, "rays"),
      code = path.join(base, "code"),
      mine = path.join(base, "mine");
    mkdirSync(path.join(root, "museum"), { recursive: true });
    writeFileSync(
      path.join(root, "museum", "GOALS.md"),
      "# Museum\n\n## 1. Sign\n- **Result:** a sign\n",
    );
    mkdirSync(mine);
    const brief = (n: number, title: string) => ({
      id: id(n),
      title,
      expectations: "Ship it",
    });

    // New: a fresh repository in the Settings folder, named after the project.
    const fresh = await provisionRepository(
      root,
      "museum",
      id(1),
      "Welcome Sign!",
      { kind: "new" },
      { folder: code },
    );
    assert.equal(fresh, path.join(code, "museum-welcome-sign"));
    assert.ok(existsSync(path.join(fresh!, ".git")));
    createDeliveryProject(root, "museum", brief(1, "Welcome Sign!"), fresh);
    assert.equal(projectCodeRepository(root, "museum", id(1)), fresh);

    // Without a Settings folder the repository stays inside the project's own folder.
    assert.equal(
      await provisionRepository(
        root,
        "museum",
        id(9),
        "x",
        { kind: "new" },
        { folder: null },
      ),
      undefined,
    );

    // Folder: an existing folder becomes a repository; a second project may not take it, nor the first one's.
    const taken = await provisionRepository(
      root,
      "museum",
      id(2),
      "Mine",
      parseRepositoryChoice({ kind: "folder", path: mine }),
      { folder: code },
    );
    assert.equal(taken, path.resolve(mine));
    createDeliveryProject(root, "museum", brief(2, "Mine"), taken);
    await assert.rejects(
      provisionRepository(
        root,
        "museum",
        id(3),
        "Again",
        { kind: "folder", path: mine },
        { folder: code },
      ),
      /linked to “Mine” in the “museum” workspace/,
    );
    await assert.rejects(
      provisionRepository(
        root,
        "museum",
        id(3),
        "Again",
        { kind: "folder", path: fresh! },
        { folder: code },
      ),
      /linked to “Welcome Sign!” in the “museum” workspace/,
    );
    await assert.rejects(
      provisionRepository(
        root,
        "museum",
        id(3),
        "Rel",
        { kind: "folder", path: "relative/dir" },
        { folder: code },
      ),
      /full path/,
    );

    mkdirSync(path.join(code, "A folder with spaces"));
    mkdirSync(path.join(code, ".hidden"));
    writeFileSync(path.join(code, "note.txt"), "hello");
    const listing = await listRepositoryFolders(root, code);
    assert.equal(listing.path, realpathSync(code));
    assert.equal(listing.parent, realpathSync(base));
    assert.deepEqual(
      listing.folders.map((folder) => folder.name),
      ["A folder with spaces", "museum-welcome-sign"],
    );
    assert.equal(
      (await listRepositoryFolders(root, fresh)).unavailable,
      "This repository is already linked to “Welcome Sign!” in the “museum” workspace.",
    );
    assert.match(
      (await listRepositoryFolders(root, base)).unavailable ?? "",
      /workspaces folder/,
    );
    await assert.rejects(
      listRepositoryFolders(root, "relative/dir"),
      /full path/,
    );
    await assert.rejects(
      listRepositoryFolders(root, path.join(code, "note.txt")),
      /does not exist/,
    );
    assert.ok(!existsSync(path.join(code, "A folder with spaces", ".git")));

    // GitHub: cloned into the Settings folder; the same remote twice is refused.
    const cloned: string[] = [];
    const fakeClone = async (url: string, dir: string) => {
      cloned.push(url);
      mkdirSync(dir, { recursive: true });
      spawnSync("git", ["init", "-q"], { cwd: dir });
      spawnSync("git", ["remote", "add", "origin", url + ".git"], { cwd: dir });
    };
    const gh = await provisionRepository(
      root,
      "museum",
      id(4),
      "Gh",
      parseRepositoryChoice({
        kind: "github",
        url: "github.com/acme/site.git",
      }),
      { folder: code, cloneRepo: fakeClone },
    );
    assert.equal(gh, path.join(code, "museum-site"));
    assert.deepEqual(cloned, ["https://github.com/acme/site"]);
    createDeliveryProject(root, "museum", brief(4, "Gh"), gh);
    await assert.rejects(
      provisionRepository(
        root,
        "museum",
        id(5),
        "Gh2",
        { kind: "github", url: "https://github.com/acme/site" },
        { folder: code, cloneRepo: fakeClone },
      ),
      /linked to “Gh” in the “museum” workspace/,
    );

    assert.equal(
      githubUrl("git@github.com:acme/site.git"),
      "https://github.com/acme/site",
    );
    assert.throws(() => githubUrl("https://gitlab.com/acme/site"), /GitHub/);
    assert.deepEqual(parseRepositoryChoice(undefined), { kind: "new" });
    assert.throws(() => parseRepositoryChoice({ kind: "none" }), /Choose/);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
