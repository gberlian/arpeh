// The owner edits a project's summary page from the board (owner 7 Dec): Save writes results/clock-page/index.html into the
// project's repository and commits only that file with "Summary page edited by the owner".
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

test("Edit reads the starter, Save writes and commits only the summary page", async () => {
  const { createDeliveryProject } = await import("./delivery-projects.ts");
  const { handleDeliveryProjects } =
    await import("./delivery-project-routes.ts");
  const { createNewProject } = await import("./new-project.ts");
  const { randomUUID } = await import("node:crypto");
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "summary-")));
  const repo = path.join(root, "repo");
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", path.join(root, "summary"), ...args], {
      encoding: "utf8",
    }).trim();
  try {
    const ray = "summary";
    await createNewProject(
      root,
      { name: ray, mission: "Build a page", provider: "codex" },
      { testConnection: async () => ({ ok: true, model: "test", detail: "" }) },
    );
    const workspace = path.join(root, ray);
    execFileSync("git", ["init", "-q", workspace]);
    execFileSync("git", ["init", "-q", repo]);
    git("config", "user.email", "t@example.com");
    git("config", "user.name", "t");
    writeFileSync(path.join(workspace, "README.md"), "# App\n");
    git("add", "README.md");
    git("commit", "-qm", "init");
    const project = createDeliveryProject(
      root,
      ray,
      { id: randomUUID(), title: "Clock page", expectations: "Shows the time" },
      repo,
    );
    const url =
      "http://127.0.0.1/api/rays/" +
      ray +
      "/projects/" +
      project.id +
      "/summary";
    const call = async (init?: RequestInit, trusted = true) =>
      (await handleDeliveryProjects(
        new Request(url, init),
        root,
        [ray],
        trusted,
      ))!;

    const first = await (await call()).json();
    assert.equal(first.exists, false);
    assert.match(first.text, /<h1>Clock page<\/h1>/);

    // Another uncommitted change stays uncommitted.
    writeFileSync(path.join(workspace, "README.md"), "# App, edited\n");
    const post = (text: string, trusted = true) =>
      call({ method: "POST", body: JSON.stringify({ text }) }, trusted);
    assert.equal((await post("<h1>Mine</h1>", false)).status, 403);
    const saved = await (await post("<h1>Mine</h1>")).json();
    assert.equal(saved.changed, true);
    assert.equal(
      readFileSync(
        path.join(workspace, "results", "clock-page", "index.html"),
        "utf8",
      ),
      "<h1>Mine</h1>",
    );
    assert.equal(
      git("log", "-1", "--format=%s"),
      "Result page edited by the owner",
    );
    assert.deepEqual(
      git("show", "--name-only", "--format=", "HEAD").split("\n"),
      ["results/clock-page/index.html"],
    );
    assert.equal(git("status", "--porcelain"), "M README.md");

    const again = await (await call()).json();
    assert.deepEqual(again, {
      text: "<h1>Mine</h1>",
      exists: true,
      source: "html",
    });
    assert.equal((await (await post("<h1>Mine</h1>")).json()).changed, false);
    assert.equal((await post("  ")).status, 400);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
