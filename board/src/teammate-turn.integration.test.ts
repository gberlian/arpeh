import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

async function freePorts() {
  const servers = [createServer(), createServer()];
  try {
    return await Promise.all(servers.map(server => new Promise<number>((resolve, reject) =>
      server.once("error", reject).listen(0, "127.0.0.1", () => resolve((server.address() as { port: number }).port)))));
  } finally {
    await Promise.all(servers.map(server => new Promise(resolve => server.close(resolve))));
  }
}

const liveProfile = process.env.ARPEH_TEST_CHATGPT_PROFILE;

// Best-effort sampled RSS sum of the board and descendants. Shared pages may be counted twice.
function treeRss(pid: number): number {
  const processes = execFileSync("/bin/ps", ["-ax", "-o", "pid=,ppid=,rss="], { encoding: "utf8" }).trim().split("\n")
    .map(line => line.trim().split(/\s+/).map(Number));
  const pids = new Set([pid]);
  let size: number;
  do {
    size = pids.size;
    for (const [child, parent] of processes) if (pids.has(parent!)) pids.add(child!);
  } while (size !== pids.size);
  return processes.reduce((sum, [id, , rss]) => sum + (pids.has(id!) ? rss! : 0), 0);
}

test("signed-in teammate sends a Markdown file and reads a completed workspace turn", async () => {
  if (process.platform === "win32") return;
  const [ownerPort, teamPort] = await freePorts();
  const sandbox = mkdtempSync(path.join(tmpdir(), "arpeh-team-turn-"));
  const [root, data, code, home, bin] = ["workspaces", "data", "code", "home", "bin"].map(dir => path.join(sandbox, dir));
  const host = "board.example.test", teamOrigin = `https://${host}`, ownerOrigin = `http://127.0.0.1:${ownerPort}`;
  const team = (endpoint: string, init?: RequestInit) => fetch(`http://127.0.0.1:${teamPort}${endpoint}`, {
    signal: AbortSignal.timeout(3000), redirect: "manual", ...init, headers: { host, ...init?.headers },
  });
  const owner = (endpoint: string, init?: RequestInit) => fetch(ownerOrigin + endpoint, { signal: AbortSignal.timeout(3000), ...init });
  const log = path.join(sandbox, "board.log"), captured = path.join(sandbox, "prompt");
  const workspace = "/api/rays/test-bot", projectId = randomUUID(), siblingId = randomUUID(), turnId = randomUUID();
  const answerMarker = "BLUE-SAMPLE-42", noteText = "# Teammate notes — ü ✓\n\n- one\n";
  const message = liveProfile ? `For an isolated synthetic smoke test, answer exactly ${answerMarker}. Do not use tools.` : "Check selected sample conversation 42.";
  const reply = "Sample conversation 42 has one question.";
  let child: ReturnType<typeof Bun.spawn> | undefined;
  try {
    for (const dir of [data, code, home, bin, path.join(root, "test-bot", ".board"), path.join(root, "other")]) mkdirSync(dir, { recursive: true });
    for (const ray of ["test-bot", "other"]) writeFileSync(path.join(root, ray, "GOALS.md"), `# ${ray}\n`);
    writeFileSync(path.join(root, "test-bot", ".board", "harness.json"), JSON.stringify(liveProfile
      ? { provider: "codex", auth: "chatgpt-plan", model: process.env.ARPEH_TEST_CHATGPT_MODEL || "gpt-6.2-sol", effort: "low", workflow: "delivery" }
      : { provider: "claude", auth: "oauth", model: "claude-sonnet-4-6", workflow: "delivery" }));
    writeFileSync(path.join(data, "settings.json"), JSON.stringify({ root, codeRoot: code, port: ownerPort, publicBoard: { port: teamPort, host, teamAccounts: true }, token: randomUUID(), runtime: process.execPath, runtimeArgs: [], ownsRoot: true, agent: "claude-code", scheduledChecks: false }));
    // Only the provider is a fixture. The board, REST routes, Git worktree and turn process are real.
    if (liveProfile) {
      const { access, expiry } = JSON.parse(readFileSync(liveProfile, "utf8"));
      if (typeof access !== "string" || !access || !(expiry > Date.now() + 240_000)) throw Error("Connect ChatGPT on the test board first and supply a fresh profile (at least four minutes before expiry).");
      mkdirSync(path.join(data, "chatgpt-plan"), { mode: 0o700 });
      // Copy only the short-lived token into throwaway state. Never refresh or mutate the supplied profile.
      writeFileSync(path.join(data, "chatgpt-plan", "profile.json"), JSON.stringify({ access, expiry, scope: "" }), { mode: 0o600 });
      for (const cli of ["claude", "codex"]) writeFileSync(path.join(bin, cli), '#!/bin/sh\nprintf "%s\\n" "$0" >> "$ARPEH_TEST_CAPTURE"\nexit 97\n', { mode: 0o755 });
    } else writeFileSync(path.join(bin, "claude"), `#!/bin/sh\ncat > "$ARPEH_TEST_CAPTURE"\nprintf '%s\\n' '${JSON.stringify({ type: "result", subtype: "success", is_error: false, result: reply, structured_output: { text: reply, calls: [] } })}'\n`, { mode: 0o755 });
    const started = performance.now();
    child = Bun.spawn([process.execPath, new URL("./server.ts", import.meta.url).pathname], {
      env: { NODE_ENV: "test", HOME: home, USERPROFILE: home, PATH: bin + path.delimiter + (liveProfile ? "/usr/bin:/bin" : process.env.PATH), APETOWN_HOME: data, ARPEH_TEST_CAPTURE: captured, GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "ARPEH Test", GIT_AUTHOR_EMAIL: "test@localhost", GIT_COMMITTER_NAME: "ARPEH Test", GIT_COMMITTER_EMAIL: "test@localhost" },
      stdout: Bun.file(log), stderr: "inherit",
    });
    for (let i = 0; i < 80; i++) {
      if (await owner("/health").then(r => r.ok, () => false)) break;
      if (i === 79 || child.exitCode !== null) throw Error("Fixture board did not start: " + readFileSync(log, "utf8"));
      await Bun.sleep(50);
    }
    const startupMs = Math.round(performance.now() - started);
    let peakRss = 0;
    const sample = () => { if (liveProfile && child) peakRss = Math.max(peakRss, treeRss(child.pid)); };
    sample();
    const readyRss = peakRss;
    const pageData = await owner("/board/p/test-bot").then(r => r.text());
    const ownerToken = JSON.parse(/id="board-page-data">([^<]+)/.exec(pageData)![1]!).token;
    const ownerWrite = (route: string, body: object) => owner(route, {
      method: "POST", headers: { "content-type": "application/json", origin: ownerOrigin, "x-decision-token": ownerToken }, body: JSON.stringify(body),
    });
    const created = await ownerWrite(`${workspace}/projects`, { id: projectId, title: "Test bot discussion", repository: { kind: "new" } });
    if (created.status !== 201) throw Error(`Create project (${created.status}): ${await created.text()}`);
    if (!liveProfile) {
      const sibling = await ownerWrite(`${workspace}/projects`, { id: siblingId, title: "Second project in the same workspace", repository: { kind: "new" } });
      expect(sibling.status).toBe(201);
    }
    const temp = "temporary-password-001", password = "permanent-password-002";
    expect((await ownerWrite(`${workspace}/people`, { action: "add", name: "Test Cofounder", username: "cofounder", password: temp })).status).toBe(200);
    const form = (route: string, fields: Record<string, string>, cookie = "") => team(route, {
      method: "POST", headers: { origin: teamOrigin, cookie }, body: new URLSearchParams(fields),
    });
    const signedIn = await form("/sign-in", { username: "cofounder", password: temp });
    expect(signedIn.headers.get("location")).toBe("/account/password");
    const changed = await form("/account/password", { current: temp, password, confirmation: password }, signedIn.headers.get("set-cookie")!.split(";")[0]);
    expect(changed.headers.get("location")).toBe("/board/p/test-bot");
    const cookie = changed.headers.get("set-cookie")!.split(";")[0];
    const pageToken = await team("/api/board/page-token", { method: "POST", headers: { origin: teamOrigin, cookie, "sec-fetch-site": "same-origin" } }).then(r => r.json());
    const input = { method: "POST", headers: { "content-type": "application/json", origin: teamOrigin, "x-decision-token": pageToken.token, cookie }, body: JSON.stringify({ id: turnId, text: message, ownerAccess:true, images:[{ name:"notes.md", mimeType:"text/markdown", data:Buffer.from(noteText).toString("base64") }] }) };
    expect((await team(`/api/rays/other/projects/${projectId}/chat`, input)).status).toBe(403);
    // Current grants are workspace-wide, including another project inside the same workspace.
    if (!liveProfile) expect((await team(`${workspace}/projects/${siblingId}/status`, { headers: { cookie } })).status).toBe(200);
    const turnStarted = performance.now();
    const sent = await team(`${workspace}/projects/${projectId}/chat`, input);
    if (sent.status !== 202) throw Error(`Send (${sent.status}): ${await sent.text()}`);
    const chat = await sent.json();
    for (let i = 0; i < (liveProfile ? 1100 : 100); i++) {
      sample();
      const view = await team(`${workspace}/chats/${chat.id}`, { headers: { cookie } }).then(r => r.json());
      const turn = view.turns?.find((item: { id: string }) => item.id === turnId);
      if (turn?.endedAt && !view.busy) {
        expect(view.title).toBe("Test bot discussion");
        expect(turn).toMatchObject({ text: message, by: "Test Cofounder" });
        expect(turn.error).toBeUndefined();
        if (liveProfile) {
          expect(turn).toMatchObject({ provider: "codex", auth: "chatgpt-plan" });
          expect(turn.answer?.trim()).toBe(answerMarker);
          expect(existsSync(captured)).toBe(false);
          console.log(JSON.stringify({ platform: process.platform, arch: process.arch, bun: Bun.version, startupMs, readyRssKiB: readyRss, turnMs: Math.round(performance.now() - turnStarted), sampledTurnTreeRssKiB: peakRss }));
          return;
        }
        expect(turn.answer).toBe(reply);
        const prompt = readFileSync(captured, "utf8");
        expect(prompt).toContain(message);
        expect(prompt).toContain("Test Cofounder");
        // The Markdown file the teammate attached reaches the agent by its saved path, intact.
        const saved = /- notes\.md: (\/[^\s\\"]+?\.md)/.exec(prompt)?.[1];
        expect(saved).toBeTruthy();
        expect(readFileSync(saved!, "utf8")).toBe(noteText);
        expect(prompt).not.toContain("workspace_directory");
        const ownerId = randomUUID();
        expect((await ownerWrite(`${workspace}/projects/${projectId}/chat`, {id:ownerId,text:"Inspect the authorized workspace list"})).status).toBe(202);
        for (let n=0;n<100;n++) {
          const result = await owner(`${workspace}/chats/${chat.id}`).then(r=>r.json());
          if (result.turns?.some((t:{id:string;endedAt?:string})=>t.id===ownerId && t.endedAt) && !result.busy) break;
          await Bun.sleep(100);
        }
        expect(readFileSync(captured,"utf8")).toContain("workspace_directory");
        return;
      }
      await Bun.sleep(liveProfile ? 100 : 75);
    }
    throw Error("Turn did not finish: " + readFileSync(log, "utf8"));
  } finally {
    if (child) { child.kill(); await child.exited; }
    rmSync(sandbox, { recursive: true, force: true });
  }
}, liveProfile ? 140_000 : 20_000);
