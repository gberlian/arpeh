import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { handleDocSources, readSource, resolveEmbed, saveSource, sourceRef } from "./doc-embeds.ts";

// Owner 6 Dec: an embed in a board document shows the live text of its source (a heading's section, a phrase's
// paragraph, a line range) and opens the source; Markdown documents can be edited and saved.
function fixture() {
  const base = mkdtempSync(path.join(tmpdir(), "doc-embeds-")), rays = path.join(base, "rays"), code = path.join(base, "code");
  mkdirSync(path.join(rays, "ws", "docs"), { recursive: true });
  mkdirSync(path.join(rays, "ws", ".board"), { recursive: true });
  mkdirSync(path.join(code, "repo", "src"), { recursive: true });
  writeFileSync(path.join(rays, "ws", "docs", "decision.md"), "# The decision\n\n## Why\n\nBecause tokens are billed.\n\n## Next\n\nShip it. Ask only for money.\n");
  writeFileSync(path.join(rays, "ws", "docs", "note.md"), "# Note\n\n![[decision.md#Why]]\n");
  writeFileSync(path.join(code, "repo", "src", "a.ts"), "line 1\nline 2\nline 3\nline 4\n");
  writeFileSync(path.join(rays, "ws", ".board", "secret.md"), "no");
  // repo is the workspace's project 1: only a workspace's own repositories (and granted folders) can be read.
  execFileSync("git", ["init", "--quiet"], { cwd: path.join(code, "repo") });
  writeFileSync(path.join(rays, "ws", ".board", "project-repos.json"), JSON.stringify({ "1": path.join(code, "repo") }));
  return { base, roots: { rays, code } };
}

test("embeds resolve a heading, a phrase and a line range to the source's current text", () => {
  const { base, roots } = fixture();
  try {
    const from = "rays:ws/docs/note.md";
    const heading = resolveEmbed(roots, "ws", from, "decision.md#Why") as any;
    assert.equal(heading.source, "rays:ws/docs/decision.md");
    assert.match(heading.text, /Because tokens are billed/);
    assert.doesNotMatch(heading.text, /Ship it/);
    assert.equal(heading.title, "The decision");
    assert.equal(heading.kind, "md");
    assert.match((resolveEmbed(roots, "ws", from, 'decision#"Ask only for money"') as any).text, /Ship it/);
    const included = resolveEmbed(roots, "ws", from, "decision.md#why,next", true);
    assert.deepEqual(included.text?.match(/^#### .*$/gm), ["#### Why", "#### Next"]);
    assert.match(included.text ?? "", /Because tokens are billed[\s\S]*Ship it/);
    assert.match(resolveEmbed(roots, "ws", from, "decision.md#why,missing", true).error ?? "", /missing/);
    const lines = resolveEmbed(roots, "ws", from, "../../../code/repo/src/a.ts#L2-L3") as any;
    assert.deepEqual([lines.source, lines.text, lines.label, lines.kind, lines.start], ["repo:1/src/a.ts", "line 2\nline 3", "L2-L3", "code", 2]);
    // Live: a changed source shows its new text at once.
    writeFileSync(path.join(roots.rays, "ws", "docs", "decision.md"), "# The decision\n\n## Why\n\nBecause tokens cost money.\n");
    assert.match((resolveEmbed(roots, "ws", from, "decision.md#Why") as any).text, /cost money/);
    assert.match((resolveEmbed(roots, "ws", from, "missing.md#Why") as any).error, /not found/);
    assert.match((resolveEmbed(roots, "ws", from, "decision.md#Nowhere") as any).error, /Nowhere|heading/i);
    // Dot folders stay closed.
    assert.match((resolveEmbed(roots, "ws", from, "../.board/secret.md") as any).error, /outside|not found/);
    assert.equal(sourceRef(roots, "ws", path.join(roots.code, "repo", "src", "a.ts")), "repo:1/src/a.ts");
  } finally { rmSync(base, { recursive: true, force: true }); }
});

test("a document opens as text and saves back to its file; only Markdown and text are editable", async () => {
  const { base, roots } = fixture();
  try {
    assert.equal(readSource(roots, "ws", "rays:ws/docs/decision.md").title, "The decision");
    saveSource(roots, "ws", "rays:ws/docs/note.md", "# Note\n\nEdited.\n");
    const pending = readSource(roots, "ws", "rays:ws/docs/note.md");
    assert.equal(readFileSync(path.join(roots.rays, "ws", "docs", "note.md"), "utf8"), "# Note\n\nEdited.\n");
    assert.throws(() => saveSource(roots, "ws", "code:repo/src/a.ts", "x"), /Markdown/);
    assert.throws(() => readSource(roots, "ws", "rays:ws/.board/secret.md"), /outside/);
    assert.throws(() => readSource(roots, "ws", "rays:../etc/passwd"), /outside|not found/);
    const post = (trusted: boolean) => handleDocSources(new Request("http://localhost/api/rays/ws/source", {
      method: "POST", body: JSON.stringify({ ref: "rays:ws/docs/note.md", text: "# Note\n\nAgain.\n" }) }), roots, ["ws"], trusted);
    assert.equal((await post(false))!.status, 403);
    assert.equal((await (await post(true))!.json()).text, "# Note\n\nAgain.\n");
    assert.throws(() => saveSource(roots, "ws", "rays:ws/docs/note.md", "Stale edit", pending.version), /changed since/);
    const embed = await handleDocSources(new Request("http://localhost/api/rays/ws/embed?" + new URLSearchParams({ from: "rays:ws/docs/note.md", ref: "decision.md#Why" })), roots, ["ws"], false);
    assert.match((await embed!.json()).text, /Because tokens/);
    const open = await handleDocSources(new Request("http://localhost/api/rays/ws/embed?" + new URLSearchParams({
      from:"rays:ws/docs/note.md", ref:"decision.md#Why", open:"1",
    })), roots, ["ws"], false);
    assert.equal(open?.status, 302);
    const target = new URL(open!.headers.get("location")!, "http://localhost");
    assert.equal(target.pathname, "/board/p/ws");
    assert.equal(target.searchParams.get("doc"), "rays:ws/docs/decision.md");
  } finally { rmSync(base, { recursive: true, force: true }); }
});

// Owner 15 Dec: a repository handbook showed its pictures as a document but not in its PDF.
test("the Read tab and PDF page of a repository document carries the document's own pictures", async () => {
  const { base, roots } = fixture();
  try {
    mkdirSync(path.join(roots.code, "repo", "docs", "pictures"), { recursive: true });
    mkdirSync(path.join(roots.rays, "ws", "docs", "pictures"), { recursive: true });
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>', data = "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
    writeFileSync(path.join(roots.code, "repo", "docs", "pictures", "machine.svg"), svg);
    writeFileSync(path.join(roots.rays, "ws", "docs", "pictures", "plan.svg"), svg);
    writeFileSync(path.join(roots.code, "repo", "docs", "guide.md"), "# Guide\n\n![The machine](pictures/machine.svg)\n\n![Gone](pictures/missing.svg)\n\n![Hidden](../.git/config.svg)\n\n![Web](https://example.com/a.png)\n");
    writeFileSync(path.join(roots.rays, "ws", "docs", "plan.md"), "# Plan\n\n![The plan](pictures/plan.svg)\n");
    const page = async (ref: string, print: boolean, team = false) => { const r = (await handleDocSources(new Request("http://localhost/api/rays/ws/book?" + new URLSearchParams({ ref, ...(print ? { print: "1" } : {}) })), { ...roots, team }, ["ws"], false))!; return print ? r.text() : (await r.json() as { html: string }).html; };
    for (const print of [true, false]) for (const team of [false, true]) {
      const html = await page("repo:1/docs/guide.md", print, team);
      assert.ok(html.includes('<img src="' + data + '" alt="The machine"'), "repository picture inlined");
      assert.ok(html.includes('<img src="pictures/missing.svg"'));
      assert.ok(html.includes('<img src="../.git/config.svg"'));
      assert.ok(html.includes('<img src="https://example.com/a.png"'));
      assert.ok((await page("rays:ws/docs/plan.md", print, team)).includes('<img src="' + data + '" alt="The plan"'), "workspace picture inlined");
    }
  } finally { rmSync(base, { recursive: true, force: true }); }
});

// Owner 17 Dec: a document references the exact function by name, and the reference follows it when lines move.
test("a code reference by name shows that declaration with its comment and follows it when its lines move", () => {
  const { base, roots } = fixture();
  try {
    const file = path.join(roots.code, "repo", "src", "b.ts"), from = "rays:ws/docs/note.md", ref = "../../../code/repo/src/b.ts#";
    const body = "/** Adds. */\nexport function add(a: number, b: { n: number }) {\n  if (a) { return a + b.n; }\n  return 0;\n}\n\nexport const twice = (n: number) => n * 2;\nconst after = 1;\n";
    writeFileSync(file, body);
    const add = resolveEmbed(roots, "ws", from, ref + "add") as any;
    assert.deepEqual([add.start, add.end, add.label, add.kind], [1, 5, "add", "code"]);
    assert.equal(add.text, body.split("\n").slice(0, 5).join("\n"));
    assert.equal((resolveEmbed(roots, "ws", from, ref + "twice") as any).text, "export const twice = (n: number) => n * 2;");
    writeFileSync(file, "// moved\n\n" + body);
    const moved = resolveEmbed(roots, "ws", from, ref + "add") as any;
    assert.deepEqual([moved.start, moved.end], [3, 7]);
    assert.match((resolveEmbed(roots, "ws", from, ref + "missing") as any).error, /not declared/);
  } finally { rmSync(base, { recursive: true, force: true }); }
});

// Owner 21 Dec: a Result file link under a reply (rays:<ws>/.apetown/results/<project>/<file>) opens that file; the
// workspace's other dot-folders, another workspace's Results and dot-folders inside a Result stay closed.
test("a Result file under the workspace's .apetown/results opens, other hidden folders stay closed", async () => {
  const { base, roots } = fixture();
  try {
    const dir = path.join(roots.rays, "ws", ".apetown", "results", "p1");
    mkdirSync(path.join(dir, ".hidden"), { recursive: true });
    mkdirSync(path.join(roots.rays, "other", ".apetown", "results", "p2"), { recursive: true });
    writeFileSync(path.join(dir, "index.tsx"), "export const page = 1;\n");
    writeFileSync(path.join(dir, ".hidden", "x.md"), "no");
    writeFileSync(path.join(roots.rays, "ws", ".apetown", "secret.md"), "no");
    writeFileSync(path.join(roots.rays, "other", ".apetown", "results", "p2", "index.tsx"), "no");
    assert.match(readSource(roots, "ws", "rays:ws/.apetown/results/p1/index.tsx").text, /export const page/);
    assert.match(readSource({ ...roots, team: true }, "ws", "rays:ws/.apetown/results/p1/index.tsx").text, /export const page/);
    const res = await handleDocSources(new Request("http://localhost/api/rays/ws/source?ref=" + encodeURIComponent("rays:ws/.apetown/results/p1/index.tsx")), roots, ["ws"], false);
    assert.equal(res!.status, 200);
    assert.match((await res!.json()).text, /export const page/);
    assert.throws(() => readSource(roots, "ws", "rays:ws/.apetown/secret.md"), /outside/);
    assert.throws(() => readSource(roots, "ws", "rays:ws/.apetown/results/p1/.hidden/x.md"), /outside/);
    assert.throws(() => readSource(roots, "ws", "rays:ws/.board/secret.md"), /outside/);
    assert.throws(() => readSource({ ...roots, team: true }, "ws", "rays:other/.apetown/results/p2/index.tsx"), /outside/);
    writeFileSync(path.join(dir, "shot.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 1, 2]));
    const picture = await handleDocSources(new Request("http://localhost/api/rays/ws/download?ref=" + encodeURIComponent("rays:ws/.apetown/results/p1/shot.png")), roots, ["ws"], false);
    assert.equal(picture!.status, 200);
    assert.equal(picture!.headers.get("content-type"), "image/png");
    assert.equal(Buffer.from(await picture!.arrayBuffer()).length, 11);
  } finally { rmSync(base, { recursive: true, force: true }); }
});
