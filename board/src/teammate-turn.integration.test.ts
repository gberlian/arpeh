import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

test("signed-in teammate sends and reads a completed workspace turn", async () => {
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
  const workspace = "/api/rays/test-bot", projectId = randomUUID(), turnId = randomUUID();
  const message = "Check selected sample conversation 42.", reply = "Sample conversation 42 has one question.";
  let child: ReturnType<typeof Bun.spawn> | undefined;
  try {
    for (const dir of [data, code, home, bin, path.join(root, "test-bot", ".board"), path.join(root, "other")]) mkdirSync(dir, { recursive: true });
    for (const ray of ["test-bot", "other"]) writeFileSync(path.join(root, ray, "GOALS.md"), `# ${ray}\n`);
    writeFileSync(path.join(root, "test-bot", ".board", "harness.json"), JSON.stringify({ provider: "claude", auth: "oauth", model: "claude-sonnet-4-6", workflow: "delivery" }));
    writeFileSync(path.join(data, "settings.json"), JSON.stringify({ root, codeRoot: code, port: ownerPort, publicBoard: { port: teamPort, host, teamAccounts: true }, token: randomUUID(), runtime: process.execPath, runtimeArgs: [], ownsRoot: true, agent: "claude-code", scheduledChecks: false }));
    // Only the provider is a fixture. The board, REST routes, Git worktree and turn process are real.
    writeFileSync(path.join(bin, "claude"), `#!/bin/sh\ncat > "$ARPEH_TEST_CAPTURE"\nprintf '%s\\n' '${JSON.stringify({ type: "result", subtype: "success", is_error: false, result: reply, structured_output: { text: reply, calls: [] } })}'\n`, { mode: 0o755 });
    child = Bun.spawn([process.execPath, new URL("./server.ts", import.meta.url).pathname], {
      env: { NODE_ENV: "test", HOME: home, USERPROFILE: home, PATH: bin + path.delimiter + process.env.PATH, APETOWN_HOME: data, ARPEH_TEST_CAPTURE: captured, GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "ARPEH Test", GIT_AUTHOR_EMAIL: "test@localhost", GIT_COMMITTER_NAME: "ARPEH Test", GIT_COMMITTER_EMAIL: "test@localhost" },
      stdout: Bun.file(log), stderr: "inherit",
    });
    for (let i = 0; i < 80; i++) {
      if (await owner("/health").then(r => r.ok, () => false)) break;
      if (i === 79 || child.exitCode !== null) throw Error("Fixture board did not start: " + readFileSync(log, "utf8"));
      await Bun.sleep(50);
    }
    const pageData = await owner("/board/p/test-bot").then(r => r.text());
    const ownerToken = JSON.parse(/id="board-page-data">([^<]+)/.exec(pageData)![1]!).token;
    const ownerWrite = (route: string, body: object) => owner(route, {
      method: "POST", headers: { "content-type": "application/json", origin: ownerOrigin, "x-decision-token": ownerToken }, body: JSON.stringify(body),
    });
    const created = await ownerWrite(`${workspace}/projects`, { id: projectId, title: "Test bot discussion", repository: { kind: "new" } });
    if (created.status !== 201) throw Error(`Create project (${created.status}): ${await created.text()}`);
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
    const input = { method: "POST", headers: { "content-type": "application/json", origin: teamOrigin, "x-decision-token": pageToken.token, cookie }, body: JSON.stringify({ id: turnId, text: message }) };
    expect((await team(`/api/rays/other/projects/${projectId}/chat`, input)).status).toBe(403);
    const sent = await team(`${workspace}/projects/${projectId}/chat`, input);
    if (sent.status !== 202) throw Error(`Send (${sent.status}): ${await sent.text()}`);
    const chat = await sent.json();
    for (let i = 0; i < 100; i++) {
      const view = await team(`${workspace}/chats/${chat.id}`, { headers: { cookie } }).then(r => r.json());
      const turn = view.turns?.find((item: { id: string }) => item.id === turnId);
      if (turn?.endedAt && !view.busy) {
        expect(view.title).toBe("Test bot discussion");
        expect(turn).toMatchObject({ text: message, answer: reply, by: "Test Cofounder" });
        expect(turn.error).toBeUndefined();
        const prompt = readFileSync(captured, "utf8");
        expect(prompt).toContain(message);
        expect(prompt).toContain("Test Cofounder");
        return;
      }
      await Bun.sleep(75);
    }
    throw Error("Turn did not finish: " + readFileSync(log, "utf8"));
  } finally {
    if (child) { child.kill(); await child.exited; }
    rmSync(sandbox, { recursive: true, force: true });
  }
}, 20_000);
