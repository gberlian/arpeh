import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createTask, readTask, taskDir, updateTask } from "./tasks.ts";
import { executeTask, nextTask, readProgress, type AttemptInput } from "./executor.ts";
import { jobStatus, runBackground } from "./background-jobs.ts";
import { DEFAULT_ROLES, readRoles, setRole } from "./roles.ts";
import { cardAcceptance, markTaskCard } from "./board-tools.ts";
import { Confined, executeTool } from "./tool-execution.ts";
import { collectEvents } from "./runner.tsx";
import { drain, pending } from "./inbox.ts";
import { handleRolesApi } from "./roles-api.ts";

const GOALS = ["# alpha", "", "## 1. Clock", "- **Result:** r", "- **Plan:**", "  - [ ] * Serve the clock page (session, 1h)", "  - [ ] Style it (session, 20m)", "- **Now:** n", ""].join("\n");

function fixture(t: any, roles: unknown = DEFAULT_ROLES) {
  const root = mkdtempSync(path.join(tmpdir(), "executor-")), dir = path.join(root, "alpha");
  mkdirSync(path.join(dir, ".board"), { recursive: true });
  writeFileSync(path.join(dir, "README.md"), "# alpha\n");
  writeFileSync(path.join(dir, "GOALS.md"), GOALS);
  writeFileSync(path.join(dir, ".board", "harness.json"), JSON.stringify({ provider: "claude", auth: "relay", model: "m" }));
  writeFileSync(path.join(dir, ".board", "roles.json"), JSON.stringify(roles));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return { root, dir };
}
/** The check: clock.txt in the project must say "tick". */
const validate = (dir: string) => `import {readFileSync} from "node:fs"; let s=""; try { s=readFileSync(${JSON.stringify(path.join(dir, "clock.txt"))},"utf8") } catch {} console.log("clock.txt:", JSON.stringify(s)); process.exit(s.trim()==="tick"?0:1);`;
const plan = (dir: string, extra = {}) => ({ title: "Serve the clock page", role: "dev", card: "Serve the clock", message: "Write tick into clock.txt", files: [], validate: validate(dir), ...extra });

test("a task that passes on the first attempt is applied in place and its card moves running -> done", async (t) => {
  const { root, dir } = fixture(t);
  const task = createTask(root, "alpha", plan(dir));
  const seen: string[] = [], cards: string[] = [];
  const out = await executeTask(root, "alpha", task.id, {
    attempt: async (a: AttemptInput) => { cards.push(readFileSync(path.join(dir, "GOALS.md"), "utf8").match(/\[(.)\] \* Serve/)![1]!); a.progress({ kind: "text", text: "writing" }); a.progress({ kind: "tool", text: "write_file clock.txt" }); writeFileSync(path.join(dir, "clock.txt"), "tick"); return { text: "done" }; },
    markCard: markTaskCard, changed: (t) => seen.push(t.status),
  });
  assert.equal(out.status, "applied");
  assert.deepEqual(seen, ["running", "validating", "done", "applied"]);
  assert.deepEqual(cards, ["~"], "the card is running while the agent works");
  assert.match(readFileSync(path.join(dir, "GOALS.md"), "utf8"), /\[x\] \* Serve the clock page[\s\S]*proof: task .* passed validation \(attempt 1/);
  const t1 = readTask(root, "alpha", task.id);
  assert.equal(t1.inPlace, true); assert.equal(t1.attempts.length, 1); assert.equal(t1.attempts[0]!.validation!.exit, 0);
  const folder = taskDir(root, "alpha", task.id);
  assert.match(readFileSync(path.join(folder, "validation", "1.log"), "utf8"), /^exit: 0/);
  assert.equal(existsSync(path.join(folder, "claim")), false, "the claim is released");
  const kinds = readProgress(folder).items.map((p) => p.kind);
  for (const k of ["status", "text", "tool", "validation"]) assert.ok(kinds.includes(k as any), k);
});

test("validation waits for worker setup and a failed job feeds the retry", async t => {
  const { root, dir } = fixture(t);
  const task = createTask(root, "alpha", plan(dir));
  const prompts: string[] = [];
  const finished = await executeTask(root, "alpha", task.id, {
    attempt: async a => {
      prompts.push(a.prompt);
      const cwd = dir;
      const owner = { taskId: a.task.id, attempt: a.n };
      runBackground(dir, a.n === 1 ? "sleep 0.2; echo download-failed; exit 7" : "sleep 0.2; printf tick > clock.txt", cwd, owner);
      return { text: "Setup started" };
    },
  });
  assert.equal(finished.status, "applied");
  assert.equal(finished.attempts.length, 2);
  assert.match(prompts[1]!, /Background setup:[\s\S]*exit 7[\s\S]*download-failed/);
  assert.match(jobStatus(dir), /exit 0/);
  assert.ok(readProgress(taskDir(root, "alpha", task.id)).items.some(item => /before validation/.test(item.text)));
});

test("a check for earlier acceptance cannot close a card after its criteria change", async t => {
  const { root, dir } = fixture(t);
  await cardAcceptance(dir, { result:1, card:"Serve the clock", acceptance:"The file contains tick." });
  const task = createTask(root, "alpha", plan(dir, {
    acceptance:"The file contains tick.",
    checks:"Reads clock.txt and expects tick."
  }));
  const result = await executeTask(root, "alpha", task.id, {
    attempt: async () => {
      writeFileSync(path.join(dir, "clock.txt"), "tick");
      await cardAcceptance(dir, { result:1, card:"Serve the clock", acceptance:"The page shows the current time." });
      return { text:"Implemented the earlier check" };
    },
    markCard: markTaskCard,
  });
  assert.equal(result.attempts[0]?.validation?.exit, 0);
  assert.doesNotMatch(readFileSync(path.join(dir, "GOALS.md"), "utf8"), /\[x\] \* Serve the clock/);
  assert.match(readProgress(taskDir(root, "alpha", task.id)).items.map(x => x.text).join("\n"), /acceptance changed/i);
});

test("a failing attempt is retried with the validation output; three failures end as failed", async (t) => {
  const { root, dir } = fixture(t);
  const a = createTask(root, "alpha", plan(dir));
  const prompts: string[] = [];
  const ok = await executeTask(root, "alpha", a.id, { attempt: async (x) => { prompts.push(x.prompt); if (x.n === 2) writeFileSync(path.join(dir, "clock.txt"), "tick"); return { text: "try " + x.n }; } });
  assert.equal(ok.status, "applied"); assert.equal(ok.attempts.length, 2);
  assert.equal(prompts[0], "Write tick into clock.txt");
  assert.match(prompts[1]!, /did not pass validation[\s\S]*clock\.txt: ""[\s\S]*validate\.ts:/);
  rmSync(path.join(dir, "clock.txt"));
  const b = createTask(root, "alpha", plan(dir, { title: "Never works" }));
  const statuses: string[] = [];
  const bad = await executeTask(root, "alpha", b.id, { attempt: async () => { throw new Error("model down"); }, changed: (t) => statuses.push(t.status) });
  assert.equal(bad.status, "failed"); assert.equal(bad.attempts.length, 3);
  assert.deepEqual(statuses, ["running", "validating", "fixing", "validating", "fixing", "validating", "failed"]);
  assert.match(readFileSync(path.join(taskDir(root, "alpha", b.id), "output", "1", "reply.md"), "utf8"), /model down/);
});

test("the executor takes planned built-in tasks in order, one at a time, and leaves external roles alone", (t) => {
  const { root, dir } = fixture(t, { dev: { provider: "claude", model: "claude-opus-5-5" }, research: ["chatgpt"] });
  const ext = createTask(root, "alpha", { ...plan(dir), title: "External", role: "research" }, new Date("2026-12-01T10:00:00Z"));
  const second = createTask(root, "alpha", plan(dir, { title: "Second", order: 2 }), new Date("2026-12-01T10:01:00Z"));
  const first = createTask(root, "alpha", plan(dir, { title: "First", order: 1 }), new Date("2026-12-01T10:02:00Z"));
  assert.equal(nextTask(root, "alpha")?.id, first.id);
  updateTask(root, "alpha", first.id, { status: "running", worker: "built-in:dev" });
  writeFileSync(path.join(taskDir(root, "alpha", first.id), "claim"), JSON.stringify({ worker: "built-in:dev", pid: 4242 }));
  assert.equal(nextTask(root, "alpha", () => true), null, "one task per project while a live executor holds one");
  assert.equal(nextTask(root, "alpha", () => false)?.id, first.id, "a dead executor's task is resumed");
  updateTask(root, "alpha", first.id, { status: "validating", attempts: [{ at: "x", sent: "x", validation: { exit: 0, ms: 1 } }] });
  updateTask(root, "alpha", first.id, { status: "done" });
  assert.equal(nextTask(root, "alpha")?.id, second.id);
  assert.notEqual(nextTask(root, "alpha")?.id, ext.id);
});

test("roles: defaults, the relay's codex ids, legacy arrays, unknown roles refused", (t) => {
  const { root, dir } = fixture(t);
  rmSync(path.join(dir, ".board", "roles.json"));
  const d = readRoles(dir);
  assert.deepEqual(d.dev, { provider: "claude", model: "claude-opus-5-5" });
  assert.deepEqual(d.coder, { provider: "external", workers: ["chatgpt"] }, "older projects keep their ChatGPT roles");
  setRole(dir, "dev", { model: "codex:gpt-5.6-sol" });
  setRole(dir, "review", { provider: "chatgpt" });
  const saved = JSON.parse(readFileSync(path.join(dir, ".board", "roles.json"), "utf8"));
  assert.deepEqual(saved.dev, { provider: "codex", model: "gpt-5.6-sol" });
  assert.deepEqual(saved.review, ["chatgpt"]);
  assert.throws(() => setRole(dir, "bad role", { model: "claude-opus-5-5" }), /role/);
  assert.throws(() => createTask(root, "alpha", { ...plan(dir), role: "nobody" }), /unknown or unassigned role/);
});

test("roles API lists roles with the model choices and saves an owner's change", async (t) => {
  const { root, dir } = fixture(t);
  const url = "http://localhost/api/rays/alpha/roles", models = "http://localhost:1/none";
  const got = await (await handleRolesApi(new Request(url), root, () => true, models))!.json() as any;
  assert.deepEqual(got.roles, [{ role: "dev", provider: "claude", model: "claude-opus-5-5", builtIn: true }]);
  assert.ok(got.models.some((m: any) => m.id === "claude-opus-5-5") && !got.models.some((m: any) => m.id === "chatgpt"));
  const post = (body: unknown, owner = true) => handleRolesApi(new Request(url, { method: "POST", body: JSON.stringify(body) }), root, () => owner, models);
  assert.equal((await post({ role: "dev", model: "claude-sonnet-5-5" }, false))!.status, 403);
  assert.equal((await post({ role: "dev", model: "made-up" }))!.status, 400);
  assert.equal((await post({ role: "dev", model: "claude-sonnet-5-5" }))!.status, 200);
  assert.deepEqual(readRoles(dir).dev, { provider: "claude", model: "claude-sonnet-5-5" });
});

test("plan_task runs the check once: a check that already passes refuses the task", async (t) => {
  const { root, dir } = fixture(t);
  const c = new Confined(root, "alpha");
  const call = (args: any) => executeTool(c, { id: "1", name: "plan_task", args } as any);
  const fails = await call(plan(dir));
  assert.equal(fails.isError, undefined, fails.content);
  assert.match(fails.content, /fails before the work, as it should/);
  const planned = JSON.parse(fails.content);
  const stored = readTask(root, "alpha", planned.id).precheck!;
  assert.equal(stored.exit, 1); assert.match(stored.output, /clock\.txt: ""/); assert.ok(Date.parse(stored.at) > 0);
  assert.match(readProgress(taskDir(root, "alpha", planned.id)).items[0]!.text, /^check before the work: exit 1/);
  writeFileSync(path.join(dir, "clock.txt"), "tick");
  const passes = await call(plan(dir, { title: "Already true" }));
  assert.equal(passes.isError, true);
  assert.match(passes.content, /the check already passes[\s\S]*clock\.txt: "tick"/);
});

test("every task change wakes the project; cards moved while no turn runs wake it too", async (t) => {
  const { root, dir } = fixture(t);
  writeFileSync(path.join(dir, ".board", "harness.json"), JSON.stringify({ provider: "claude", auth: "relay", model: "m", wakeMinutes: 0 }));
  collectEvents(root, "alpha");                 // first look: records, wakes nothing
  const task = createTask(root, "alpha", plan(dir));
  collectEvents(root, "alpha");
  assert.equal(pending(root, "alpha").length, 0, "the turn that planned it knows");
  await executeTask(root, "alpha", task.id, { attempt: async () => { writeFileSync(path.join(dir, "clock.txt"), "tick"); return { text: "ok" }; }, markCard: markTaskCard, changed: () => {} });
  collectEvents(root, "alpha");
  const items = drain(root, "alpha");
  assert.ok(items.some((i) => i.kind === "task" && /passed validation on attempt 1; its work is already in the project files/.test(i.text ?? "")), JSON.stringify(items));
  assert.ok(items.some((i) => i.kind === "note" && /Board changed: "1\. Serve the clock page \(session, 1h\)" planned -> done/.test(i.text ?? "")), JSON.stringify(items));
  const b = createTask(root, "alpha", plan(dir, { title: "Second" }));
  collectEvents(root, "alpha");
  updateTask(root, "alpha", b.id, { status: "running", worker: "built-in:dev" });
  collectEvents(root, "alpha");
  assert.match(drain(root, "alpha").map((i) => i.text).join(" "), /Task "Second" was taken by built-in:dev \(dev\) and is running/);
});

test("PUT roles sets several roles at once; progress?after=N returns only newer lines", async (t) => {
  const { root, dir } = fixture(t);
  const url = "http://localhost/api/rays/alpha/roles", models = "http://localhost:1/none";
  const r = await handleRolesApi(new Request(url, { method: "PUT", body: JSON.stringify({ roles: { dev: { model: "codex:gpt-6.2-sol" }, research: { provider: "chatgpt" } } }) }), root, () => true, models);
  assert.equal(r!.status, 200, await r!.clone().text());
  assert.deepEqual(readRoles(dir), { dev: { provider: "codex", model: "gpt-6.2-sol" }, research: { provider: "external", workers: ["chatgpt"] } });
  const { handleTasksApi } = await import("./tasks-api.ts");
  setRole(dir, "dev", { model: "claude-opus-5-5" });
  const task = createTask(root, "alpha", plan(dir));
  await executeTask(root, "alpha", task.id, { attempt: async (a) => { a.progress({ kind: "text", text: "hi" }); writeFileSync(path.join(dir, "clock.txt"), "tick"); return { text: "ok" }; } });
  const get = async (q: string) => (await handleTasksApi(new Request("http://localhost/api/rays/alpha/tasks/" + task.id + "/progress" + q), root)!.json()) as any;
  const all = await get("");
  assert.equal(all.task.status, "applied"); assert.ok(all.items.length > 3); assert.equal(all.attempts[0].validation.exit, 0);
  const later = await get("?after=" + all.next);
  assert.equal(later.items.length, 0); assert.equal(later.next, all.next);
});
