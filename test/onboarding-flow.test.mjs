import { cleanEnv } from "./lib/clean-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  rmSync,
  existsSync,
  symlinkSync,
  renameSync,
  realpathSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { Script } from "node:vm";
import {
  parseRpm,
  newProjectFiles,
  setHeader,
  setResultField,
} from "../board/src/rpm.ts";
import { parseGoals } from "../board/src/goals.ts";
import {
  DecisionService,
  handleDecisionsApi,
  validateDecision,
  validateAnswer,
} from "../board/src/decisions.ts";
import {
  createOnboardingProject,
  askOnboarding,
  applyQuestionnaire,
  INITIAL_ID,
  RESEARCH_ID,
} from "../board/src/onboard.ts";
import { validName, projectNames } from "../board/src/projects.ts";

const repo = fileURLToPath(new URL("../", import.meta.url));
const src = path.join(repo, "board", "src");
const flags = [
  "--experimental-strip-types",
  "--disable-warning=ExperimentalWarning",
];
const loop = [127, 0, 0, 1].join(".");
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const read = (file) => readFileSync(file, "utf8");
const json = (file) => JSON.parse(read(file));
const free = (host) =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, host, () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
const initial = {
  vision: { note: "A questionnaire vision" },
  purpose: { note: "A useful owner-directed purpose" },
  roles: { note: "Owner approves; agent drafts" },
  rules: { note: "Keep a local evidence trail" },
  "off-limits": { note: "No external calls without consent" },
  "writing-likes": { note: "Plain language\n\nExample: clear sources." },
  "writing-dislikes": { note: "Avoid unsupported claims" },
  collaborators: { note: "The owner reviews" },
  "done-when": { note: "Evidence and owner sign-off" },
  "first-result": { note: "A reviewable evidence brief" },
};
const research = {
  "domain-region": { note: "Community archives in the selected region" },
  sources: { note: "Owner notes and local index" },
  constraints: { note: "Local files only; no paid calls" },
  unknowns: { note: "Which sources cover the topic?" },
  direction: { key: "gaps" },
};
async function expectStatus(response, status) {
  const body = await response.text();
  assert.equal(response.status, status, body);
  try {
    return JSON.parse(body);
  } catch {
    return body;
  }
}
function parsePage(html) {
  for (const [, js] of html.matchAll(/<script>([\s\S]*?)<\/script>/g))
    new Script(js);
  const token = JSON.parse(/id="board-page-data">([^<]+)/.exec(html)[1]).token;
  assert.ok(token);
  assert.ok(token, "project issues an owner decision token");
  return token;
}
async function fixture(t, { share = false } = {}) {
  const temp = realpathSync(mkdtempSync(path.join(tmpdir(), "arpe-onboard-")));
  const home = path.join(temp, "home with spaces");
  mkdirSync(home);
  const root = path.join(home, "rays"),
    managed = path.join(home, ".arpe");
  const port = await free("localhost");
  const env = {
    ...cleanEnv(),
    HOME: home,
    USERPROFILE: home,
    RAY_BOARD_PORT: String(port),
    RAY_RUNTIME: "node",
    RAY_NO_BROWSER: "1",
    RAY_TEST_NO_USER_PATH: "1",
    RAY_RESTORE_MANUAL: "1",
  };
  for (const key of [
    "RAYS_ROOT",
    "BUN_INSTALL",
    "RAY_AGENT_BIN",
    "RAY_BOARD_DEMO",
    "RAY_BOARD_CLICK_FIXTURE_ROOT",
    "RAY_WINDOW_SCRIPT",
    "RAY_AUTOHOTKEY_BIN",
  ])
    delete env[key];
  function run(file, args, extra = {}, check = true) {
    const r = spawnSync(process.execPath, [...flags, file, ...args], {
      env: { ...env, ...extra },
      encoding: "utf8",
      timeout: 120000,
    });
    if (check)
      assert.equal(
        r.status,
        0,
        `${path.basename(file)} ${args.join(" ")}\n${r.error ?? ""}\n${r.stdout}\n${r.stderr}`,
      );
    return r;
  }
  t.after(() => {
    try {
      if (existsSync(path.join(managed, "settings.json")))
        run(
          path.join(src, "install.ts"),
          ["--uninstall", "--purge"],
          {},
          false,
        );
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });
  run(path.join(src, "install.ts"), ["--agent", "codex"]);
  const settingsFile = path.join(managed, "settings.json");
  const cli = (args, extra = {}, check = true) =>
    run(path.join(managed, "board", "src", "arpe-cli.ts"), args, extra, check);
  // The installer makes no project; these tests start from one plain project named demo.
  cli(["new", "demo", "A small demo of the RPM board"]);
  const sharePort = share ? await free(loop) : null;
  if (share) cli(["share", "start", String(sharePort)]);
  const base = `http://localhost:${port}`;
  const post = (route, body, extra = {}) =>
    fetch(base + route, {
      method: "POST",
      headers: { "content-type": "application/json", origin: base, ...extra },
      body: JSON.stringify(body),
    });
  const get = (route) => fetch(base + route, { cache: "no-store" });
  const create = (body, status = 200) =>
    post("/api/board/projects", body).then((r) => expectStatus(r, status));
  const detail = (ray) =>
    get("/api/board/project/" + encodeURIComponent(ray)).then((r) =>
      expectStatus(r, 200),
    );
  const page = async (href) => {
    const html = await expectStatus(await get(href), 200);
    return { html, token: parsePage(html) };
  };
  const answer = (ray, id, answers, token, status = 200, extra = {}) =>
    post(
      "/api/decisions/answer",
      { ray, id, answers, ...extra },
      { "x-decision-token": token },
    ).then((r) => expectStatus(r, status));
  const record = path.join(temp, "agent-record.json");
  const fake = path.join(
    home,
    process.platform === "win32" ? "fake agent.cmd" : "fake agent",
  );
  const fakeScript = path.join(temp, "fake-agent.mjs");
  writeFileSync(
    fakeScript,
    `import {writeFileSync} from 'node:fs';writeFileSync(process.env.RAY_TEST_RECORD,JSON.stringify({cwd:process.cwd(),args:process.argv.slice(2)}));\n`,
  );
  writeFileSync(
    fake,
    process.platform === "win32"
      ? '@echo off\r\n"%RAY_TEST_NODE%" "%RAY_TEST_AGENT_SCRIPT%" %*\r\n'
      : '#!/bin/sh\nexec "$RAY_TEST_NODE" "$RAY_TEST_AGENT_SCRIPT" "$@"\n',
    { mode: 0o755 },
  );
  const launch = (ray) =>
    cli(["open", ray], {
      RAY_AGENT_BIN: fake,
      RAY_TEST_RECORD: record,
      RAY_TEST_NODE: process.execPath,
      RAY_TEST_AGENT_SCRIPT: fakeScript,
    });
  return {
    temp,
    home,
    root,
    managed,
    settingsFile,
    sharePort,
    base,
    post,
    get,
    create,
    detail,
    page,
    answer,
    record,
    launch,
    cli,
  };
}

function decisionFiles(dir) {
  return readdirSync(path.join(dir, "decisions", "pending"))
    .filter((n) => n.endsWith(".json") && !n.endsWith(".answer.json"))
    .sort();
}
const receipt = (dir, id) => path.join(dir, "decisions", id + ".applied");
const saved = (dir, id) =>
  path.join(dir, "decisions", "pending", id + ".answer.json");

test(
  "installed board: slug, initial answer, owner fields, insights, continuation, planned work, explicit installed agent",
  { timeout: 240000 },
  async (t) => {
    const f = await fixture(t);
    const originalSettings = read(f.settingsFile);
    const created = await f.create({
      name: "Field Research_2",
      vision: "Existing owner vision",
    });
    const ray = "field-research-2",
      dir = path.join(f.root, ray),
      goals = path.join(dir, "GOALS.md");
    assert.deepEqual(created, {
      ok: true,
      ray,
      decision: INITIAL_ID,
      href: `/board/p/${ray}?decision=${INITIAL_ID}`,
    });
    assert.ok(projectNames(f.root).includes(ray));
    assert.deepEqual(decisionFiles(dir), [INITIAL_ID + ".json"]);
    assert.ok(existsSync(path.join(dir, "AGENTS.md")));
    assert.ok(!existsSync(f.record));
    const page = await f.page(created.href);
    // The questionnaire and the opening of a linked decision are in the script this page loads.
    const script = "/board/client/workspace.js";
    assert.ok(page.html.includes('src="' + script + '"'));
    const code = await expectStatus(await f.get(script), 200);
    assert.ok(code.includes("Answer required: "));
    assert.ok(code.includes('.get("decision")'));
    let d = await f.detail(ray);
    assert.equal(d.decisionInbox.length, 1);
    const decision = d.decisionInbox[0];
    assert.equal(decision.state, "pending");
    assert.deepEqual(
      decision.decision.questions.map((q) => q.key),
      Object.keys(initial),
    );
    assert.equal(d.results[0].cards.length, 0, "creation starts no work");
    // Preserve a preexisting result as well as the supplied vision.
    writeFileSync(
      goals,
      setResultField(
        read(goals),
        "1",
        "result",
        "Owner already selected this result",
      ),
    );
    assert.deepEqual(
      await f.create({ name: "Field Research_2", vision: "Do not overwrite" }),
      created,
    );
    assert.match(read(goals), /Existing owner vision/);
    await f.create({ name: "demo" }, 409); // legacy project must never be adopted
    await f.answer(ray, INITIAL_ID, { ...initial, roles: {} }, page.token, 400);
    assert.ok(!existsSync(saved(dir, INITIAL_ID)));
    await f.answer(ray, INITIAL_ID, initial, "invalid", 403);
    const ans = await f.answer(ray, INITIAL_ID, initial, page.token);
    assert.equal(ans.next, RESEARCH_ID);
    assert.deepEqual(json(saved(dir, INITIAL_ID)), ans.answer);
    assert.deepEqual(
      decisionFiles(dir),
      [RESEARCH_ID + ".json", INITIAL_ID + ".json"].sort(),
    );
    let rpm = parseRpm(read(goals), ray);
    assert.equal(rpm.vision, "Existing owner vision");
    assert.equal(rpm.purpose, initial.purpose.note);
    assert.equal(rpm.roles, initial.roles.note);
    assert.equal(rpm.results[0].result, "Owner already selected this result");
    const insightNames = readdirSync(path.join(dir, "insights")).sort();
    assert.equal(insightNames.length, 10);
    const likes = insightNames.find((n) => n.includes("writing-likes"));
    assert.ok(likes);
    assert.ok(
      read(path.join(dir, "insights", likes)).includes(
        initial["writing-likes"].note,
      ),
    );
    d = await f.detail(ray);
    assert.equal(d.library.insights.length, 10);
    assert.ok(d.library.insights.every((i) => i.date));
    assert.equal(
      d.decisionInbox.find((x) => x.id === RESEARCH_ID).state,
      "pending",
    );
    assert.equal(
      d.decisionInbox.find((x) => x.id === INITIAL_ID).applicationPending,
      false,
    );
    assert.match(
      await expectStatus(
        await f.get(`/api/board/project/${ray}/decision?id=${INITIAL_ID}`),
        200,
      ),
      /A questionnaire vision/,
    );
    // A completed retry must not refill an intentionally cleared field or replace edited insights.
    writeFileSync(goals, setHeader(read(goals), "purpose", ""));
    writeFileSync(
      path.join(dir, "insights", likes),
      "# Owner edited writing examples\n",
    );
    const beforeRetry = read(goals);
    const duplicate = await f.answer(
      ray,
      INITIAL_ID,
      Object.fromEntries(Object.entries(initial).reverse()),
      page.token,
    );
    assert.deepEqual(duplicate.answer, ans.answer);
    assert.equal(read(goals), beforeRetry);
    assert.equal(
      read(path.join(dir, "insights", likes)),
      "# Owner edited writing examples\n",
    );
    await f.answer(
      ray,
      INITIAL_ID,
      { ...initial, vision: { note: "different" } },
      page.token,
      409,
    );
    // An answered decision can be changed; that never refills a cleared field or replaces edited insights.
    await f.answer(ray, INITIAL_ID, initial, page.token, 200, { change: true });
    assert.equal(read(goals), beforeRetry);
    assert.equal(
      read(path.join(dir, "insights", likes)),
      "# Owner edited writing examples\n",
    );
    const rp = await f.page(`/board/p/${ray}?decision=${RESEARCH_ID}`);
    const rd = (await f.detail(ray)).decisionInbox.find(
      (x) => x.id === RESEARCH_ID,
    ).decision;
    assert.deepEqual(
      rd.questions.map((q) => q.key),
      Object.keys(research),
    );
    assert.deepEqual(
      rd.questions.at(-1).options.map((o) => o.key),
      ["sources", "landscape", "gaps"],
    );
    await f.answer(
      ray,
      RESEARCH_ID,
      { ...research, direction: { key: "unknown" } },
      rp.token,
      400,
    );
    assert.ok(!existsSync(f.record));
    const result = await f.answer(ray, RESEARCH_ID, research, rp.token);
    assert.equal(result.next, null);
    assert.deepEqual(json(saved(dir, RESEARCH_ID)), result.answer);
    const final = read(goals);
    rpm = parseRpm(final, ray);
    assert.equal(rpm.results.length, 2);
    assert.match(rpm.results[1].title, /evidence gaps/);
    assert.match(rpm.results[1].result, /Community archives/);
    assert.equal(rpm.results[1].steps.length, 3);
    assert.ok(
      rpm.results[1].steps.every(
        (x) =>
          x.mark === " " &&
          x.proofs.length === 0 &&
          x.text.includes("UNVERIFIED"),
      ),
    );
    assert.deepEqual(parseGoals(final, ray).goals[1].checkDeclarations, [
      "check: manual",
    ]);
    assert.match(final, /Check:\*\* UNVERIFIED/);
    assert.doesNotMatch(final, /\[[x~]\]/);
    d = await f.detail(ray);
    assert.equal(d.library.insights.length, 15);
    assert.equal(d.results[1].cards.length, 3);
    assert.ok(d.results[1].cards.every((x) => x.column === "planned"));
    assert.deepEqual(
      (await f.answer(ray, RESEARCH_ID, research, rp.token)).answer,
      result.answer,
    );
    assert.equal(read(goals), final);
    assert.equal(decisionFiles(dir).length, 2);
    assert.ok(!existsSync(f.record), "no automatic agent launch");
    assert.equal(read(f.settingsFile), originalSettings);
    f.launch(ray);
    assert.deepEqual(json(f.record), { cwd: realpathSync(dir), args: [] });
    assert.equal(read(f.settingsFile), originalSettings);
    assert.ok(read(path.join(f.root, "rays.txt")).split(/\r?\n/).includes(ray));
    assert.ok(!existsSync(path.join(f.managed, `session-${ray}.json`)));
    f.cli(["new", "legacy-demo", "Legacy mission"]);
    assert.ok(f.cli(["list"]).stdout.includes("legacy-demo"));
    assert.match(
      read(path.join(f.root, "legacy-demo", "GOALS.md")),
      /Legacy mission/,
    );
  },
);

test(
  "saved answers survive partial insight/goal writes and research decision retry; receipts prevent duplicates",
  { timeout: 240000 },
  async (t) => {
    const f = await fixture(t),
      ray = "retry-project";
    const out = await f.create({ name: ray });
    const { token } = await f.page(out.href);
    const dir = path.join(f.root, ray),
      goals = path.join(dir, "GOALS.md"),
      insights = path.join(dir, "insights");
    // Filesystem fault after the answer is committed: insight directory cannot be created.
    writeFileSync(insights, "blocker");
    const failed = await f.answer(ray, INITIAL_ID, initial, token, 500);
    assert.equal(failed.saved, true);
    assert.match(failed.error, /Answer saved/);
    const persisted = read(saved(dir, INITIAL_ID));
    assert.equal(
      (await f.detail(ray)).decisionInbox.find((x) => x.id === INITIAL_ID)
        .applicationPending,
      true,
    );
    const decisionsPage = await f.page(`/board/decisions?p=${ray}`);
    assert.equal(
      JSON.parse(/id="board-page-data">([^<]+)/.exec(decisionsPage.html)[1])
        .ray,
      ray,
    );
    rmSync(insights);
    mkdirSync(insights);
    // A later interruption: the research decision cannot be published. Initial insights and goals persist.
    const blocked = path.join(
      dir,
      "decisions",
      "pending",
      RESEARCH_ID + ".json",
    );
    mkdirSync(blocked);
    assert.equal(
      (await f.answer(ray, INITIAL_ID, initial, token, 500)).saved,
      true,
    );
    assert.equal(read(saved(dir, INITIAL_ID)), persisted);
    assert.equal(readdirSync(insights).length, 10);
    assert.match(read(goals), /A questionnaire vision/);
    assert.match(read(goals), /A reviewable evidence brief/);
    const named = readdirSync(insights).find((n) => n.includes("vision"));
    writeFileSync(path.join(insights, named), "# Owner revised insight\n");
    writeFileSync(
      goals,
      setHeader(read(goals), "vision", "Owner revised vision"),
    );
    rmSync(blocked, { recursive: true });
    const recovered = await f.answer(ray, INITIAL_ID, initial, token);
    assert.equal(recovered.next, RESEARCH_ID);
    assert.equal(read(saved(dir, INITIAL_ID)), persisted);
    assert.equal(read(path.join(insights, named)), "# Owner revised insight\n");
    assert.match(read(goals), /Owner revised vision/);
    assert.ok(existsSync(receipt(dir, INITIAL_ID)));
    assert.equal(decisionFiles(dir).length, 2);
    // Replay after a simulated crash just before the initial receipt was published.
    rmSync(receipt(dir, INITIAL_ID));
    await f.answer(ray, INITIAL_ID, initial, token);
    assert.equal(decisionFiles(dir).length, 2);
    // Replay after the research GOALS block was published but its receipt was lost.
    await f.answer(
      ray,
      RESEARCH_ID,
      { ...research, direction: { key: "sources" } },
      token,
    );
    assert.match(read(goals), /Inventory and assess existing sources/);
    const before = read(goals) + "\nOwner retained note.\n";
    writeFileSync(goals, before);
    rmSync(receipt(dir, RESEARCH_ID));
    await f.answer(
      ray,
      RESEARCH_ID,
      { ...research, direction: { key: "sources" } },
      token,
    );
    assert.equal(read(goals), before);
    assert.equal(readdirSync(insights).length, 15);
    assert.equal(parseRpm(before, ray).results.length, 2);
    // Archiving both files does not turn an identical retry into a new decision.
    mkdirSync(path.join(dir, "decisions", "answered"));
    for (const suffix of [".json", ".answer.json"])
      renameSync(
        path.join(dir, "decisions", "pending", INITIAL_ID + suffix),
        path.join(dir, "decisions", "answered", INITIAL_ID + suffix),
      );
    await f.answer(ray, INITIAL_ID, initial, token);
    assert.equal(read(goals), before);
  },
);

test(
  "portable path validation, symlink/junction refusal, guest isolation, and legacy answer compatibility",
  { timeout: 240000 },
  async (t) => {
    const f = await fixture(t, { share: true });
    for (const name of [
      "con",
      "NUL",
      "com1",
      "lpt9",
      "tools",
      "templates",
      "docs",
      "plans",
      "decisions",
      "insights",
      "handoffs",
      "../escape",
      "..\\escape",
      "/absolute",
      "drive:folder",
      "%2e%2e%2fescape",
      "---",
    ])
      await f.create({ name }, 400);
    for (const name of [
      "con",
      "..",
      "../escape",
      "UPPER",
      "name.with.dot",
      "a/b",
      "a\\b",
    ])
      assert.equal(validName(name), false);
    const outside = path.join(f.temp, "outside");
    mkdirSync(outside);
    writeFileSync(path.join(outside, "GOALS.md"), "# Outside\n");
    const linkType = process.platform === "win32" ? "junction" : "dir";
    symlinkSync(outside, path.join(f.root, "redirected"), linkType);
    await f.create({ name: "redirected" }, 409);
    await expectStatus(await f.get("/board/p/redirected"), 404);
    assert.equal(read(path.join(outside, "GOALS.md")), "# Outside\n");
    const out = await f.create({ name: "secure-project" });
    const { token } = await f.page(out.href);
    const dir = path.join(f.root, out.ray);
    await f.answer("../outside", INITIAL_ID, initial, token, 404);
    await f.answer(out.ray, "../outside", initial, token, 400);
    await expectStatus(
      await f.post(
        "/api/decisions/answer",
        { ray: out.ray, id: INITIAL_ID, answers: initial },
        { origin: "https://example.invalid", "x-decision-token": token },
      ),
      403,
    );
    symlinkSync(outside, path.join(dir, "insights"), linkType);
    assert.equal(
      (await f.answer(out.ray, INITIAL_ID, initial, token, 500)).saved,
      true,
    );
    assert.deepEqual(readdirSync(outside), ["GOALS.md"]);
    rmSync(path.join(dir, "insights"), { recursive: true, force: true });
    await f.answer(out.ray, INITIAL_ID, initial, token);
    // Explicitly published questionnaire IDs still cannot be read or answered by guest editors.
    const sharePort = f.sharePort;
    const invitation = new URL(
      f.cli(["share", out.ray, "Guest", "editor", "1"]).stdout.trim(),
    );
    const guestToken = invitation.hash.split("/")[1];
    await expectStatus(
      await f.post("/api/companies/" + out.ray, {
        op: "publish",
        artifacts: [],
        decisions: [INITIAL_ID, RESEARCH_ID],
        handoffs: [],
      }),
      200,
    );
    const guestBase = `http://${loop}:${sharePort}`,
      guestHeaders = { authorization: "Bearer " + guestToken };
    const guest = await expectStatus(
      await fetch(`${guestBase}/c/${out.ray}/api`, { headers: guestHeaders }),
      200,
    );
    assert.deepEqual(guest.decisions, []);
    await expectStatus(
      await fetch(`${guestBase}/c/${out.ray}/api/answer`, {
        method: "POST",
        headers: {
          ...guestHeaders,
          origin: guestBase,
          "content-type": "application/json",
        },
        body: JSON.stringify({ id: RESEARCH_ID, key: research, note: "" }),
      }),
      404,
    );
    assert.ok(!existsSync(saved(dir, RESEARCH_ID)));
    // Single-option and legacy decision JSON still work after questionnaire support.
    const legacy = path.join(f.root, "demo", "decisions", "review.json");
    writeFileSync(
      legacy,
      JSON.stringify({
        id: "review",
        title: "Review",
        question: "Approve?",
        options: [{ key: "yes", label: "Yes" }],
      }),
    );
    const oldPage = await f.page("/board/p/demo");
    const oldAnswer = await expectStatus(
      await f.post(
        "/api/decisions/answer",
        { ray: "demo", id: "review", key: "yes", note: "" },
        { "x-decision-token": oldPage.token },
      ),
      200,
    );
    assert.equal(oldAnswer.answer.key, "yes");
    assert.equal(json(legacy.replace(".json", ".answer.json")).key, "yes");
  },
);

test("pure helpers: stable IDs, choice validation, scoped plans, and remote address guard", async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), "arpe-pure-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const service = new DecisionService(root, () => Date.UTC(2026, 0, 2, 3));
  const d = createOnboardingProject(
    root,
    "scope-test",
    newProjectFiles("scope-test", "", "", ""),
  );
  const dir = path.join(root, "scope-test");
  assert.equal(askOnboarding(dir).id, d.id);
  assert.equal(decisionFiles(dir).length, 1);
  assert.throws(
    () =>
      validateAnswer(
        { answers: { ...initial, extra: { note: "bad" } }, at: d.createdAt },
        d,
      ),
    /invalid answer/,
  );
  assert.throws(
    () =>
      validateDecision({ ...d, questions: [d.questions[0], d.questions[0]] }),
    /duplicate question/,
  );
  const malicious = {
    ...initial,
    "first-result": {
      note: "Owner goal\n## 99. Untrusted\n  check: run forbidden",
    },
  };
  service.answer("scope-test", d.id, malicious, "");
  assert.equal(applyQuestionnaire(dir, d.id), RESEARCH_ID);
  service.answer(
    "scope-test",
    RESEARCH_ID,
    { ...research, direction: { key: "landscape" } },
    "",
  );
  applyQuestionnaire(dir, RESEARCH_ID);
  const goals = parseGoals(read(path.join(dir, "GOALS.md")), "scope-test");
  assert.equal(goals.goals.length, 2);
  assert.ok(
    goals.goals.every((g) =>
      g.checkDeclarations.every((x) => x === "check: manual"),
    ),
  );
  assert.match(goals.goals[1].title, /regional landscape/);
  const u = new URL("http://localhost/api/decisions/answer");
  const req = new Request(u, {
    method: "POST",
    headers: {
      origin: u.origin,
      host: u.host,
      "content-type": "application/json",
      "x-decision-token": service.issueToken(),
    },
    body: JSON.stringify({
      ray: "scope-test",
      id: INITIAL_ID,
      answers: initial,
    }),
  });
  const r = await handleDecisionsApi(
    req,
    u,
    service,
    "localhost",
    "remote-peer",
  );
  assert.equal(r.status, 403);
});

// Optional dependency-free, real Chromium smoke test. No browser is installed by this test.
// Set RAY_TEST_BROWSER_BIN to an existing Chromium executable to enable it.
test(
  "browser: create dialog opens each questionnaire and saves selected cards",
  { skip: !process.env.RAY_TEST_BROWSER_BIN, timeout: 60000 },
  async (t) => {
    const f = await fixture(t),
      debugPort = await free(loop);
    const browser = spawn(
      process.env.RAY_TEST_BROWSER_BIN,
      [
        "--headless=new",
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--disable-background-networking",
        "--disable-sync",
        "--disable-extensions",
        "--disable-component-update",
        "--disable-default-apps",
        "--no-first-run",
        "--no-proxy-server",
        `--host-resolver-rules=MAP localhost ${loop}`,
        `--user-data-dir=${path.join(f.temp, "browser")}`,
        `--remote-debugging-port=${debugPort}`,
        `--remote-debugging-address=${loop}`,
        "about:blank",
      ],
      { stdio: "ignore" },
    );
    let ws;
    t.after(async () => {
      ws?.close();
      if (browser.exitCode === null) {
        browser.kill();
        await Promise.race([
          new Promise((r) => browser.once("exit", r)),
          delay(3000),
        ]);
      }
    });
    const poll = async (fn, label) => {
      let error;
      for (let i = 0; i < 150; i++) {
        try {
          const result = await fn();
          if (result) return result;
        } catch (e) {
          error = e;
        }
        await delay(100);
      }
      throw Error(`Timed out: ${label}${error ? " — " + error.message : ""}`);
    };
    const target = await poll(async () => {
      const list = await (
        await fetch(`http://${loop}:${debugPort}/json/list`)
      ).json();
      return list.find((x) => x.type === "page");
    }, "Chromium debugging target");
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", reject, { once: true });
    });
    let seq = 0;
    const waiting = new Map();
    ws.addEventListener("message", (e) => {
      const m = JSON.parse(e.data);
      if (waiting.has(m.id)) {
        const { resolve, reject } = waiting.get(m.id);
        waiting.delete(m.id);
        if (m.error) reject(Error(m.error.message));
        else resolve(m.result);
      }
    });
    const cdp = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = ++seq;
        waiting.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });
    const evaluate = async (expression) => {
      const result = await cdp("Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise: true,
      });
      if (result.exceptionDetails)
        throw Error(
          result.exceptionDetails.exception?.description ||
            result.exceptionDetails.text,
        );
      return result.result.value;
    };
    await cdp("Page.navigate", { url: f.base + "/board/projects" });
    await poll(async () => {
      const d = await evaluate(
        `({url:location.href,ready:!!document.querySelector('#new')&&!document.querySelector('#new').hidden,body:document.body?.innerText.slice(0,300)})`,
      );
      if (!d.ready) throw Error(JSON.stringify(d));
      return true;
    }, "create button");
    await evaluate(
      `document.querySelector('#new').click();document.querySelector('[name=name]').value='Browser_Project';document.querySelector('#form').requestSubmit();true`,
    );
    await poll(
      () =>
        evaluate(
          `location.search.includes('${INITIAL_ID}') && !!document.querySelector('textarea[name=note-vision]')`,
        ),
      "initial questionnaire",
    );
    await evaluate(
      `(()=>{for(const [key,value] of Object.entries(${JSON.stringify(initial)})){document.querySelector('[name="note-'+key+'"]').value=value.note;}document.querySelector('#card-decision-form').requestSubmit();return true;})()`,
    );
    await poll(
      () =>
        evaluate(
          `location.search.includes('${RESEARCH_ID}') && !!document.querySelector('input[name=key-direction]')`,
        ),
      "domain discovery questionnaire",
    );
    await evaluate(
      `(()=>{for(const [key,value] of Object.entries(${JSON.stringify(research)})){if(value.note)document.querySelector('[name="note-'+key+'"]').value=value.note;else document.querySelector('[name="key-'+key+'"][value="'+value.key+'"]').checked=true;}document.querySelector('#card-decision-form').requestSubmit();return true;})()`,
    );
    await poll(
      () =>
        evaluate(
          `document.querySelector('#pbody')?.textContent.includes('Plan saved, not started')`,
        ),
      "saved plan and explicit open instruction",
    );
    const project = await f.detail("browser-project");
    assert.equal(project.results[1].cards.length, 3);
    assert.equal(project.library.insights.length, 15);
    assert.ok(!existsSync(f.record));
  },
);
