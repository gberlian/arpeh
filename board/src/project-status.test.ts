// A project's live status (owner 7 Dec): what its summary page reads on load and what a requirement's check can curl.
// No network: npm and the address probe go through a fake fetcher.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

async function fixture(pkg: object) {
  const { createDeliveryProject } = await import("./delivery-projects.ts");
  const { createNewProject } = await import("./new-project.ts");
  const { randomUUID } = await import("node:crypto");
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "status-")));
  const repo = path.join(root, "repo"),
    ray = "status";
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" }).trim();
  await createNewProject(
    root,
    { name: ray, mission: "Build a page", provider: "codex" },
    { testConnection: async () => ({ ok: true, model: "test", detail: "" }) },
  );
  execFileSync("git", ["init", "-q", repo]);
  git("config", "user.email", "t@example.com");
  git("config", "user.name", "t");
  mkdirSync(path.join(repo, "docs"));
  writeFileSync(path.join(repo, "README.md"), "# Clock\n\nShows the time.\n");
  writeFileSync(
    path.join(repo, "docs", "guide.md"),
    "one two three four five\n",
  );
  writeFileSync(path.join(repo, "package.json"), JSON.stringify(pkg));
  git("add", ".");
  git("commit", "-qm", "First clock");
  // Untracked documents count too; ignored ones do not.
  writeFileSync(path.join(repo, "docs", "draft.md"), "six seven\n");
  writeFileSync(path.join(repo, ".gitignore"), "ignored.md\n");
  writeFileSync(path.join(repo, "ignored.md"), "not counted at all\n");
  const project = createDeliveryProject(
    root,
    ray,
    { id: randomUUID(), title: "Clock page", expectations: "Shows the time" },
    repo,
  );
  return { root, ray, repo, project };
}

test("status reports commit, package, npm, documents, addresses and checks", async () => {
  const { projectStatus, clearStatusCache } =
    await import("./project-status.ts");
  const { addBoardTask } = await import("./board-tasks.ts");
  const { randomUUID } = await import("node:crypto");
  clearStatusCache();
  const { root, ray, project } = await fixture({
    name: "clock-page",
    version: "1.2.0",
  });
  try {
    writeFileSync(
      path.join(root, ray, ".board", "project-previews.json"),
      JSON.stringify({ [project.id]: "http://clock.test/" }),
    );
    addBoardTask(root, ray, project.id, {
      id: randomUUID(),
      text: "Digits are large",
    });
    const asked: string[] = [];
    const fetcher = async (url: string) => {
      asked.push(url);
      return url.startsWith("https://registry.npmjs.org/")
        ? Response.json({ version: "1.1.0" })
        : new Response("ok", { status: 200 });
    };
    // A never-checked address gets a short wait on the first answer.
    const first = await projectStatus(root, ray, project.id, { fetcher });
    assert.equal(first.services[0]!.status, 200);
    const s = await projectStatus(root, ray, project.id, {
      fetcher,
      wait: true,
    });
    assert.equal(s.commit?.subject, "First clock");
    assert.match(s.commit!.short!, /^[0-9a-f]{7,}$/);
    assert.deepEqual(
      [s.package?.name, s.package?.version, s.package?.published?.version],
      ["clock-page", "1.2.0", "1.1.0"],
    );
    assert.deepEqual(s.documents, { count: 3, words: 4 + 5 + 2 });
    assert.deepEqual(
      s.services.map((x) => [x.url, x.status, x.ok]),
      [["http://clock.test/", 200, true]],
    );
    assert.deepEqual(
      [
        s.requirements.total,
        s.requirements.inbox,
        s.requirements.cards[0]!.text,
      ],
      [1, 1, "Digits are large"],
    );
    assert.ok(asked.includes("https://registry.npmjs.org/clock-page/latest"));
    // Cached: asking again does not go to the network.
    const before = asked.length;
    await projectStatus(root, ray, project.id, { fetcher, wait: true });
    assert.equal(asked.length, before);
  } finally {
    rmSync(root, { recursive: true, force: true });
    clearStatusCache();
  }
});

test("a down address and an unpublished package read as such; a private package is not looked up", async () => {
  const { projectStatus, clearStatusCache } =
    await import("./project-status.ts");
  clearStatusCache();
  const { root, ray, project } = await fixture({
    name: "never-published-xyz",
    version: "0.0.1",
  });
  try {
    writeFileSync(
      path.join(root, ray, ".board", "project-previews.json"),
      JSON.stringify({ [project.id]: "http://down.test/" }),
    );
    const fetcher = async (url: string) => {
      if (url.includes("npmjs")) return new Response("{}", { status: 404 });
      throw new Error("refused");
    };
    const s = await projectStatus(root, ray, project.id, {
      fetcher,
      wait: true,
    });
    assert.equal(s.package?.published?.version, null);
    assert.ok(s.package?.published?.checkedAt);
    assert.deepEqual(
      s.services.map((x) => [x.status, x.ok]),
      [[null, false]],
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
    clearStatusCache();
  }
  // npm is never waited on: a slow registry leaves the version unknown and the answer comes at once.
  const slow = await fixture({ name: "slow-registry", version: "1.0.0" });
  try {
    const t0 = Date.now();
    const s = await projectStatus(slow.root, slow.ray, slow.project.id, {
      fetcher: () => new Promise(() => {}),
    });
    assert.equal(s.package?.published?.version, null);
    assert.ok(Date.now() - t0 < 1000);
  } finally {
    rmSync(slow.root, { recursive: true, force: true });
    clearStatusCache();
  }
  const priv = await fixture({
    name: "secret",
    version: "2.0.0",
    private: true,
  });
  try {
    let calls = 0;
    const s = await projectStatus(priv.root, priv.ray, priv.project.id, {
      fetcher: async () => {
        calls++;
        return new Response("");
      },
      wait: true,
    });
    assert.equal(s.package?.published, null);
    assert.equal(calls, 0);
  } finally {
    rmSync(priv.root, { recursive: true, force: true });
    clearStatusCache();
  }
});

test("GET .../status answers JSON through the project routes", async () => {
  const { handleDeliveryProjects } =
    await import("./delivery-project-routes.ts");
  const { clearStatusCache } = await import("./project-status.ts");
  clearStatusCache();
  // Private package and no address: the route touches no network.
  const { root, ray, project } = await fixture({
    name: "clock",
    version: "3.0.0",
    private: true,
  });
  try {
    const res = (await handleDeliveryProjects(
      new Request(
        "http://127.0.0.1/api/rays/" +
          ray +
          "/projects/" +
          project.id +
          "/status",
      ),
      root,
      [ray],
      false,
    ))!;
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
    const s = await res.json();
    assert.equal(s.project.title, "Clock page");
    assert.equal(s.package.version, "3.0.0");
    assert.equal(s.documents.count, 3);
    assert.deepEqual(s.services, []);
  } finally {
    rmSync(root, { recursive: true, force: true });
    clearStatusCache();
  }
});

test("the result page lists each registered app service as a link, without a frame", async () => {
  const { deliveryProjectFolder, projectPreviewFile, readDeliveryPreviews } =
    await import("./delivery-projects.ts");
  const { starterOutcomePage } = await import("./outcome-starter.ts");
  const { projectStatus } = await import("./project-status.ts");
  const { root, ray, project } = await fixture({
    name: "clock",
    private: true,
  });
  try {
    const dir = deliveryProjectFolder(root, ray, project.id);
    for (const [name, port] of [
      ["clock", 43201],
      ["calendar", 43202],
    ] as const) {
      const file = projectPreviewFile(dir, name);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(
        file,
        JSON.stringify({
          name,
          label: name,
          command: "bun server.ts",
          env: { PORT: String(port) },
        }),
      );
    }
    assert.deepEqual(
      readDeliveryPreviews(path.join(root, ray)).map((service) => service.name),
      ["calendar", "clock"],
    );
    const html = await starterOutcomePage(
      root,
      ray,
      project.id,
      "localhost",
    ).text();
    assert.match(html, /<script type="module" src=".\/index.tsx"><\/script>/);
    assert.match(
      html,
      /<a href="http:\/\/localhost:43202\/"[^>]*>calendar ↗<\/a>/,
    );
    assert.match(
      html,
      /<a href="http:\/\/localhost:43201\/"[^>]*>clock ↗<\/a>/,
    );
    assert.doesNotMatch(html, /<iframe/i);
    const status = await projectStatus(root, ray, project.id, {
      fetcher: async () => new Response("ok"),
    });
    assert.deepEqual(
      status.services.map((service) => service.label),
      ["calendar", "clock"],
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Result accepts JSX source and serves it as a browser module", async () => {
  const { handleDeliveryProjects } =
    await import("./delivery-project-routes.ts");
  const { readSummaryPage, saveSummaryPage } =
    await import("./summary-page.ts");
  const { root, ray, project } = await fixture({
    name: "clock",
    private: true,
  });
  try {
    const starter = await readSummaryPage(
      root,
      ray,
      project.id,
      "localhost",
      "auto",
    );
    assert.equal(starter.source, "tsx");
    assert.match(starter.text, /<Facts status=/);
    assert.doesNotMatch(starter.text, /Requirements/);
    const url =
      "http://localhost/api/rays/" +
      ray +
      "/projects/" +
      project.id +
      "/preview/.apetown/index.tsx";
    const getModule = () =>
      handleDeliveryProjects(new Request(url), root, [ray], true);
    const initial = await getModule();
    assert.equal(
      initial.headers.get("content-type"),
      "text/javascript; charset=utf-8",
    );
    assert.match(await initial.text(), /h\(Facts,/);
    await assert.rejects(
      saveSummaryPage(root, ray, project.id, "const page = <h1>", "tsx"),
      /compile the Result JSX/,
    );
    const source =
      'import { h } from "/board/vendor/tradjs-render.js"; export const page = <h1>Clock</h1>;';
    assert.equal(
      (await saveSummaryPage(root, ray, project.id, source, "tsx")).changed,
      true,
    );
    assert.match(await (await getModule()).text(), /h\('h1'.*"Clock"/);
    assert.equal(
      (
        await handleDeliveryProjects(
          new Request(url.replace("/.apetown", "")),
          root,
          [ray],
          true,
        )
      ).status,
      404,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
