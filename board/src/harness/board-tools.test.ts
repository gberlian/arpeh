import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Confined, executeTool } from "./tool-execution.ts";

const GOALS = [
  "# alpha", "", "**Ultimate Vision:** A small tool.", "**Ultimate Purpose:** So it works.", "**Roles:** Builder.",
  "**Week of 2026-11-30:** done: none; crossed off: none; carried over: none.", "",
  "## 1. First result", "- **Result:** One thing works.", "- **Purpose:** So that the owner can use it.", "- **Plan:**",
  "  - [x] * Write the spec (session, 15m)", "    proof: docs/spec.md", "  - [~] Build the tool (session, 1h)", "  - [ ] Ship it (session, 20m)",
  "- **Check:** It runs.", "  check: run bun --version", "- **Now:** The tool is being built.", "",
  "## 2. Second result", "- **Result:** Another thing.", "- **Purpose:** So that more works.", "- **Plan:**",
  "  - [~] * Start (session, 10m)", "- **Check:** It runs.", "  check: manual", "- **Now:** Starting.", "",
].join("\r\n");

function project() {
  const root = realpathSync.native(mkdtempSync(path.join(tmpdir(), "board-tools-"))), ray = path.join(root, "alpha");
  mkdirSync(ray, { recursive: true });
  writeFileSync(path.join(ray, "README.md"), "# alpha\n");
  writeFileSync(path.join(ray, "GOALS.md"), GOALS);
  const c = new Confined(root, "alpha");
  const call = (name: string, args: Record<string, unknown>) => executeTool(c, { id: "1", name, args } as any);
  return { root, ray, call, goals: () => readFileSync(path.join(ray, "GOALS.md"), "utf8") };
}

test("card_add appends a card with who and duration, keeps CRLF, and a running card is the only [~]", async () => {
  const p = project();
  const r = await p.call("card_add", { result: 1, text: "Write the README", must: true, duration: "30m", mark: "running" });
  assert.equal(r.isError, undefined, r.content);
  const g = p.goals();
  assert.ok(g.includes("  - [~] * Write the README (session, 30m)\r\n- **Check:**"));
  assert.ok(g.includes("  - [ ] Build the tool (session, 1h)"));
  assert.ok(!/[^\r]\n/.test(g), "all line endings stay CRLF");
  assert.ok(g.includes("  - [~] * Start (session, 10m)"), "result 2 untouched");
  assert.match(r.content, /RPM check/);
  assert.equal((await p.call("card_add", { result: 1, text: "No duration" })).isError, true);
  assert.equal((await p.call("card_add", { result: 9, text: "x", duration: "1h" })).isError, true);
  assert.equal((await p.call("card_add", { result: 1, text: "Write the README", must: true, duration: "30m" })).isError, true);
});

test("card_mark done needs proof and writes an indented proof line; card_list shows marks", async () => {
  const p = project();
  assert.equal((await p.call("card_mark", { result: 1, card: "Build the tool", mark: "done" })).isError, true);
  const r = await p.call("card_mark", { result: 1, card: "Build the tool", mark: "done", proof: "bun test 5 pass" });
  assert.equal(r.isError, undefined, r.content);
  assert.ok(p.goals().includes("  - [x] Build the tool (session, 1h)\r\n    proof: bun test 5 pass\r\n  - [ ] Ship it"));
  await p.call("card_mark", { result: 1, card: "Ship", mark: "running" });
  const list = (await p.call("card_list", { result: 1 })).content;
  assert.match(list, /\[~\] Ship it/);
  assert.equal((list.match(/\[~\]/g) ?? []).length, 1);
  assert.equal((await p.call("card_mark", { result: 1, card: "Nope", mark: "open" })).isError, true);
});

test("planning a card with acceptance stores the criteria and the check scope", async () => {
  const p = project();
  try {
    const criteria = "The README documents the start command.\nA fresh invocation returns HTTP 200.";
    await p.call("card_acceptance", { result:1, card:"Build the tool", acceptance:criteria });
    const plan = { title:"Implement startup", role:"dev", card:"Build the tool", message:"Implement startup", files:[], validate:"process.exit(1)" };
    const missing = await p.call("plan_task", plan);
    assert.equal(missing.isError, true);
    assert.match(missing.content, /checks the card's acceptance criteria/);
    const recorded = await p.call("plan_task", { ...plan, checks:"Reads the README and requests the started service." });
    assert.equal(recorded.isError, undefined, recorded.content);
    const task = JSON.parse(recorded.content);
    assert.equal(task.acceptance, criteria);
    assert.equal(task.checks, "Reads the README and requests the started service.");
  } finally { rmSync(p.root, { recursive:true, force:true }); }
});

test("result_now replaces only that result's Now line", async () => {
  const p = project();
  const r = await p.call("result_now", { result: 2, now: "Half done." });
  assert.equal(r.isError, undefined, r.content);
  assert.ok(p.goals().includes("- **Now:** Half done.\r\n"));
  assert.ok(p.goals().includes("- **Now:** The tool is being built."));
  assert.equal((await p.call("result_now", { result: 2, now: "two\nlines" })).isError, true);
});

test("ask_decision writes a valid pending decision stamped now; decision_answer_read reads it", async () => {
  const p = project(), before = Date.now();
  const r = await p.call("ask_decision", { title: "Pick a name", question: "Which name?", options: JSON.stringify([{ key: "a", label: "Alpha" }, { key: "b", label: "Beta" }]), card: "Ship it" });
  assert.equal(r.isError, undefined, r.content);
  const id = r.content.match(/d-\d{8}T\d{6}-[0-9a-f]{10}/)![0];
  const d = JSON.parse(readFileSync(path.join(p.ray, "decisions", "pending", `${id}.json`), "utf8"));
  assert.ok(Math.abs(Date.parse(d.createdAt) - before) < 60_000, "createdAt is the real time");
  assert.ok(p.goals().includes(`decision: ${id}`), "card linked");
  assert.match((await p.call("decision_answer_read", { id })).content, /not answered yet/);
  writeFileSync(path.join(p.ray, "decisions", "pending", `${id}.answer.json`), JSON.stringify({ key: "b", note: "", at: new Date().toISOString() }));
  assert.match((await p.call("decision_answer_read", { id })).content, /answered .*b \(Beta\)/);
  const q = await p.call("ask_decision", { title: "Survey", questions: JSON.stringify([{ key: "q1", question: "Color?", options: [{ key: "red", label: "Red" }] }, { key: "q2", question: "Why?", text: true }]) });
  assert.equal(q.isError, undefined, q.content);
  assert.equal((await p.call("ask_decision", { title: "Bad", question: "x", options: "[]" })).isError, true);
  assert.equal((await p.call("write_file", { path: "decisions/pending/x.json", content: "{}" })).isError, true, "hand-written decisions are refused");
});

test("insight_write never overwrites; status_write keeps the last exchange", async () => {
  const p = project();
  const r = await p.call("insight_write", { title: "Chrome needs a second to paint", text: "Screenshots right after load are blank." });
  assert.equal(r.isError, undefined, r.content);
  const files = readdirSync(path.join(p.ray, "insights"));
  assert.equal(files.length, 1); assert.match(files[0]!, /^\d{4}-\d\d-\d\d-chrome-needs-a-second-to-paint\.md$/);
  assert.match(readFileSync(path.join(p.ray, "insights", files[0]!), "utf8"), /^# Chrome needs a second to paint\r\n\r\nScreenshots/);
  assert.equal((await p.call("insight_write", { title: "Chrome needs a second to paint", text: "again" })).isError, true);
  mkdirSync(path.join(p.ray, ".board"), { recursive: true });
  writeFileSync(path.join(p.ray, ".board", "status.md"), "## Now\nold\n\n## Last exchange (2026-12-01 10:00 UTC)\nAsked: hi\n");
  assert.equal((await p.call("status_write", { body: "## Now\nnew\n\n## Next\n1. ship" })).isError, undefined);
  const s = readFileSync(path.join(p.ray, ".board", "status.md"), "utf8");
  assert.match(s, /^## Now\nnew\n\n## Next\n1\. ship\n\n## Last exchange \(2026-12-01 10:00 UTC\)\nAsked: hi\n$/);
  assert.equal((await p.call("edit_file", { path: ".board/status.md", old: "new", new: "x" })).isError, true);
});

test("note_to_project writes the note and queues it for a harness project", async () => {
  const p = project(), other = path.join(p.root, "beta");
  mkdirSync(path.join(other, ".board"), { recursive: true });
  writeFileSync(path.join(other, "README.md"), "# beta\n"); writeFileSync(path.join(other, "GOALS.md"), "# beta\n"); writeFileSync(path.join(other, ".board", "harness.json"), "{}");
  const r = await p.call("note_to_project", { to: "beta", slug: "api-change", text: "# The API moved\nUse /v2." });
  assert.equal(r.isError, undefined, r.content);
  assert.equal(readdirSync(path.join(other, "plans")).filter((f) => f.includes("from-alpha-api-change")).length, 1);
  assert.match(readFileSync(path.join(other, ".board", "harness", "inbox.jsonl"), "utf8"), /"kind":"note".*The API moved/);
});

test("scratch is git-ignored; background jobs log and report their exit code; view_image attaches", async () => {
  const p = project();
  assert.equal((await p.call("write_file", { path: ".board/scratch/a.txt", content: "x" })).isError, undefined);
  assert.equal(readFileSync(path.join(p.ray, ".board", "scratch", ".gitignore"), "utf8"), "*\n");
  const started = await p.call("run_background", { command: "echo hello-from-job; exit 3" });
  const id = started.content.match(/job-[\w-]+/)![0];
  let s = "";
  for (let i = 0; i < 100 && !/exit 3/.test(s); i++) { await new Promise((r) => setTimeout(r, 100)); s = (await p.call("job_status", { id })).content; }
  assert.match(s, /exit 3/); assert.match(s, /hello-from-job/);
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  writeFileSync(path.join(p.ray, ".board", "scratch", "dot.png"), png);
  const v = await p.call("view_image", { path: ".board/scratch/dot.png" });
  assert.equal(v.attachments?.[0]?.mimeType, "image/png");
  assert.ok(existsSync(v.attachments![0]!.path));
  assert.equal((await p.call("view_image", { path: "README.md" })).isError, true);
});

test("result_add writes a whole result that passes the RPM rules on an empty board", async () => {
  const p = project();
  writeFileSync(path.join(p.ray, "GOALS.md"), "# alpha\n\n**Ultimate Vision:** A clock.\n**Ultimate Purpose:** see the time.\n**Roles:** Builder.\n**Week of " + new Date().toISOString().slice(0, 10) + ":** done: none; crossed off: none; carried over: none.\n");
  const r = await p.call("result_add", { title: "The clock page", result: "A page on this machine shows the current time and updates every second.", purpose: "see the time",
    cards: JSON.stringify([{ text: "Serve the page", who: "session", duration: "30m" }, { text: "Tick every second", duration: "20m" }, { text: "Look at it on a phone", duration: "10m" }]),
    check: "The page answers", checkLine: "http GET http://localhost:4123/ 200", now: "Nothing is built yet." });
  assert.equal(r.isError, undefined, String(r.content));
  const g = p.goals();
  assert.match(g, /## 1\. The clock page\n- \*\*Result:\*\*/);
  assert.match(g, /- \*\*Purpose:\*\* so that see the time/);
  assert.match(g, /  - \[~\] \* Serve the page \(session, 30m\)\n  - \[ \] Tick every second \(session, 20m\)/);
  assert.match(g, /  check: http GET http:\/\/localhost:4123\/ 200\n- \*\*Now:\*\* Nothing is built yet\.\n$/);
  assert.match(String(r.content), /RPM check: all hard rules pass/);
  assert.equal((await p.call("result_add", { title: "x", result: "y", purpose: "z", cards: "[]", check: "c", checkLine: "run bun test", now: "n" })).isError, true);
});
