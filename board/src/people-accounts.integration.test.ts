import { expect, test } from "bun:test";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { ask } from "./decisions.ts";

async function ports() {
  const sockets = [createServer(), createServer()];
  try {
    return await Promise.all(sockets.map(socket => new Promise<number>((resolve, reject) => {
      socket.once("error", reject).listen(0, "127.0.0.1", () => resolve((socket.address() as { port: number }).port));
    })));
  } finally { await Promise.all(sockets.map(socket => new Promise(resolve => socket.close(resolve)))); }
}

test("teammate account lifecycle on the workspace listener with six-character temporary passwords", async () => {
  const sandbox = mkdtempSync(path.join(tmpdir(), "arpeh-team-test-"));
  const root = path.join(sandbox, "workspaces"), data = path.join(sandbox, "data"), home = path.join(sandbox, "home");
  const host = "team.example.test", origin = "https://" + host, [ownerPort, teamPort] = await ports();
  const ownerOrigin = "http://127.0.0.1:" + ownerPort;
  const team = (endpoint: string, init: RequestInit = {}) => fetch(`http://127.0.0.1:${teamPort}${endpoint}`, {
    redirect: "manual", signal: AbortSignal.timeout(2500), ...init, headers: { host, ...init.headers },
  });
  let child: ReturnType<typeof Bun.spawn> | undefined;
  const stop = async () => { if (child) { child.kill(); await child.exited; child = undefined; } };
  const log = path.join(sandbox, "board.log");
  async function start(enabled: boolean) {
    writeFileSync(path.join(data, "settings.json"), JSON.stringify({ root, codeRoot: path.join(sandbox, "code"), port: ownerPort, publicBoard: { port: teamPort, host, teamAccounts: enabled }, token: randomUUID(), runtime: process.execPath, runtimeArgs: [], ownsRoot: true, agent: "claude-code", scheduledChecks: false }));
    child = Bun.spawn([process.execPath, new URL("./server.ts", import.meta.url).pathname], { env: { NODE_ENV: "test", HOME: home, USERPROFILE: home, PATH: process.env.PATH, APETOWN_HOME: data, APETOWN_AGENTS: "off" }, stdout: Bun.file(log), stderr: "inherit" });
    for (let i = 0; i < 80 && child.exitCode === null; i++) {
      if (await fetch(ownerOrigin + "/health", { signal: AbortSignal.timeout(500) }).then(r => r.ok, () => false)) return;
      await Bun.sleep(50);
    }
    throw Error("Fixture board did not start: " + readFileSync(log, "utf8"));
  }
  const accountPath = "/api/rays/museum/people";
  const ownerList = (endpoint = accountPath) => fetch(ownerOrigin + endpoint).then(r => r.json());
  const ownerWrite = async (body: object, endpoint = accountPath, withToken = true) => {
    const html = await fetch(ownerOrigin + "/board/p/museum").then(r => r.text());
    const token = JSON.parse(/id="board-page-data">([^<]+)/.exec(html)![1]!).token;
    return fetch(ownerOrigin + endpoint, { method: "POST", headers: { "content-type": "application/json", origin: ownerOrigin, ...(withToken ? { "x-decision-token": token } : {}) }, body: JSON.stringify(body) });
  };
  const form = (endpoint: string, fields: Record<string, string>, cookie?: string, from = origin) => team(endpoint, {
    method: "POST", headers: { origin: from, ...(cookie ? { cookie } : {}) }, body: new URLSearchParams(fields),
  });
  const auth = (cookie: string) => ({ headers: { cookie } });
  const cookie = (response: Response) => {
    const raw = response.headers.get("set-cookie")!;
    expect(raw).toMatch(/^__Host-arpeh_team=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000$/);
    return raw.split(";")[0]!;
  };
  const setup = { action: "add", name: "Anna", username: "Anna.Museum", password: "Ab3m7Z" };
  const temp = setup.password, first = "a proper new password A", second = "a proper new password B", reset = "Cs8y2F";
  const signIn = (password: string, username = setup.username) => form("/sign-in", { username, password });
  const change = (session: string, current: string, password: string, confirmation = password) => form("/account/password", { current, password, confirmation }, session);
  try {
    for (const dir of [home, data, path.join(sandbox, "code"), path.join(root, "museum", "docs"), path.join(root, "garden", "docs")]) mkdirSync(dir, { recursive: true });
    for (const workspace of ["museum", "garden"]) {
      writeFileSync(path.join(root, workspace, "GOALS.md"), `# ${workspace}\n`);
      writeFileSync(path.join(root, workspace, "docs", "example.md"), `# ${workspace} sample\n`);
    }
    const decision = ask(path.join(root, "museum"), "Team test", "Which color?", [{ key: "blue", label: "Blue" }]);
    const otherDecision = ask(path.join(root, "garden"), "Other test", "Which color?", [{ key: "blue", label: "Blue" }]);
    await start(false);
    expect(await (await team("/")).text()).not.toContain('name="password"');
    expect((await signIn(temp)).status).toBe(403);
    expect((await ownerWrite(setup)).status).toBe(403);
    expect((await team("/join/old-invite")).status).toBe(410);
    await stop(); await start(true);

    const gate = await team("/");
    expect(await gate.text()).toContain('name="username"');
    expect(gate.headers.get("cache-control")).toBe("no-store");
    expect((await team("/", { headers: { host: "wrong.example.test" } })).status).toBe(404);
    expect((await team("/api/rays/museum/projects", { headers: { "tailscale-user-login": "fake@example.test", "x-arpeh-member": "fake" } })).status).toBe(403);
    expect((await form("/sign-in", { username: setup.username, password: temp }, undefined, "https://elsewhere.example")).status).toBe(403);
    expect((await ownerWrite(setup, accountPath, false)).status).toBe(403);
    const created = await ownerWrite(setup);
    expect(created.status).toBe(200);
    const summary = await created.json();
    expect(summary.signIn).toBe(origin + "/sign-in");
    expect(summary.people).toEqual([{ id: expect.any(String), name: "Anna", username: "anna.museum", workspace: "museum", mustChange: true }]);
    const id = summary.people[0].id;
    expect(JSON.stringify(summary)).not.toContain(temp);
    expect((await ownerWrite(setup, "/api/rays/garden/people")).status).toBe(409);
    expect((await ownerWrite({ ...setup, name: "Boris", username: "boris" }, "/api/rays/garden/people")).status).toBe(200);
    expect((await ownerList()).people.length).toBe(1);
    expect((await ownerList("/api/rays/garden/people")).people.map((person: { name: string }) => person.name)).toEqual(["Boris"]);
    expect((await ownerWrite({ action: "revoke", id }, "/api/rays/garden/people")).status).toBe(404);

    const pending = await signIn(temp), pendingCookie = cookie(pending);
    expect(pending.headers.get("location")).toBe("/account/password");
    expect((await team("/api/rays/museum/projects", auth(pendingCookie))).status).toBe(403);
    expect((await team("/board/p/museum", auth(pendingCookie))).headers.get("location")).toBe("/account/password");
    expect((await change(pendingCookie, temp, "seven77")).status).toBe(400);
    expect((await change(pendingCookie, temp, first, "not the same password")).status).toBe(400);
    const changed = await change(pendingCookie, temp, first), deviceA = cookie(changed);
    expect(changed.headers.get("location")).toBe("/board/p/museum");
    expect((await team("/api/board/me", auth(pendingCookie))).status).toBe(403);
    expect((await signIn(temp)).status).toBe(401);
    const deviceB = cookie(await signIn(first));
    expect(deviceB).not.toBe(deviceA);
    const store = readFileSync(path.join(data, "team-accounts.json"), "utf8");
    expect(store).toContain("$argon2id$");
    expect(store).not.toContain(first);
    expect(store).not.toContain(temp);
    const rawSession = deviceB.split("=")[1]!;
    expect(store).not.toContain(rawSession);
    expect(store).toContain(createHash("sha256").update(rawSession).digest("hex"));
    await stop(); await start(true);
    for (const device of [deviceA, deviceB]) {
      expect(await (await team("/api/board/me", auth(device))).json()).toEqual({ guest: true, name: "Anna", username: "anna.museum", workspace: "museum", workspaces: ["museum"] });
      expect((await team("/board/p/museum", auth(device))).status).toBe(200);
    }
    const pageToken = await (await form("/api/board/page-token", {}, deviceB)).json();
    const answer = (ray: string, id: string) => team("/api/decisions/answer", {
      method: "POST", headers: { "content-type": "application/json", origin, cookie: deviceB, "x-decision-token": pageToken.token },
      body: JSON.stringify({ ray, id, key: "blue", note: "Team answer" }),
    });
    expect((await answer("garden", otherDecision.id)).status).toBe(403);
    expect((await answer("museum", decision.id)).status).toBe(200);
    expect((await team("/api/rays/museum/people", auth(deviceB))).status).toBe(403);
    expect((await team("/api/rays/museum/settings", auth(deviceB))).status).toBe(403);
    expect((await team("/api/board/subscriptions", auth(deviceB))).status).toBe(403);
    expect((await team("/api/rays/garden/projects", auth(deviceB))).status).toBe(403);
    expect((await team("/board/p/garden", auth(deviceB))).headers.get("location")).toBe("/board/p/museum");
    expect((await team("/api/rays/museum/source?ref=rays:museum/docs/example.md", auth(deviceB))).status).toBe(200);
    for (const endpoint of ["source?ref=rays:garden/docs/example.md", "book?ref=rays:garden/docs/example.md", "pdf?ref=rays:garden/docs/example.md", "history?ref=rays:garden/docs/example.md", "embed?from=rays:garden/docs/example.md&ref=example.md"])
      expect((await team("/api/rays/museum/" + endpoint, auth(deviceB))).status).toBe(403);
    expect((await form("/api/board/logout", {}, deviceA, "https://elsewhere.example")).status).toBe(403);
    const logout = await form("/api/board/logout", {}, deviceA);
    expect(logout.status).toBe(303);
    expect(logout.headers.get("set-cookie")).toContain("Max-Age=0");
    expect((await team("/api/board/me", auth(deviceA))).status).toBe(403);
    expect((await team("/api/board/me", auth(deviceB))).status).toBe(200);
    const deviceC = cookie(await signIn(first));
    expect((await change(deviceB, "wrong current password", second)).status).toBe(400);
    const deviceD = cookie(await change(deviceB, first, second));
    expect((await team("/api/board/me", auth(deviceB))).status).toBe(403);
    expect((await team("/api/board/me", auth(deviceC))).status).toBe(403);
    expect((await team("/api/board/me", auth(deviceD))).status).toBe(200);
    expect((await ownerWrite({ action: "reset", id, password: reset })).status).toBe(200);
    expect((await team("/api/board/me", auth(deviceD))).status).toBe(403);
    expect((await signIn(second)).status).toBe(401);
    const resetDevice = await signIn(reset);
    expect(resetDevice.headers.get("location")).toBe("/account/password");
    expect((await ownerWrite({ action: "revoke", id })).status).toBe(200);
    expect((await team("/api/board/me", auth(cookie(resetDevice)))).status).toBe(403);
    expect((await signIn(reset)).status).toBe(401);
    for (let i = 0; i < 8; i++) expect((await signIn("invalid demo password", "unknown.account")).status).toBe(401);
    expect((await signIn("invalid demo password", "unknown.account")).status).toBe(429);
  } finally { await stop(); rmSync(sandbox, { recursive: true, force: true }); }
}, 25000);

test("an owner changes a teammate's access and a whole-workspace teammate creates a project", async () => {
  const sandbox = mkdtempSync(path.join(tmpdir(), "arpeh-access-test-"));
  const root = path.join(sandbox, "workspaces"), data = path.join(sandbox, "data"), home = path.join(sandbox, "home"), code = path.join(sandbox, "code");
  const host = "team.example.test", origin = "https://" + host, [ownerPort, teamPort] = await ports();
  const ownerOrigin = "http://127.0.0.1:" + ownerPort, log = path.join(sandbox, "board.log");
  for (const dir of [home, data, code, path.join(root, "museum", "docs")]) mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(root, "museum", "GOALS.md"), "# museum\n");
  writeFileSync(path.join(data, "settings.json"), JSON.stringify({ root, codeRoot: code, port: ownerPort, publicBoard: { port: teamPort, host, teamAccounts: true }, token: randomUUID(), runtime: process.execPath, runtimeArgs: [], ownsRoot: true, agent: "claude-code", scheduledChecks: false }));
  const child = Bun.spawn([process.execPath, new URL("./server.ts", import.meta.url).pathname], { env: { NODE_ENV: "test", HOME: home, USERPROFILE: home, PATH: process.env.PATH, APETOWN_HOME: data, APETOWN_AGENTS: "off" }, stdout: Bun.file(log), stderr: "inherit" });
  try {
    let up = false;
    for (let i = 0; i < 80 && child.exitCode === null && !up; i++) {
      up = await fetch(ownerOrigin + "/health", { signal: AbortSignal.timeout(500) }).then(r => r.ok, () => false);
      if (!up) await Bun.sleep(50);
    }
    if (!up) throw Error("Fixture board did not start: " + readFileSync(log, "utf8"));
    const team = (endpoint: string, init: RequestInit = {}) => fetch(`http://127.0.0.1:${teamPort}${endpoint}`, {
      redirect: "manual", signal: AbortSignal.timeout(8000), ...init, headers: { host, ...init.headers },
    });
    const ownerWrite = async (body: object, endpoint = "/api/rays/museum/people") => {
      const html = await fetch(ownerOrigin + "/board/p/museum").then(r => r.text());
      const token = JSON.parse(/id="board-page-data">([^<]+)/.exec(html)![1]!).token;
      return fetch(ownerOrigin + endpoint, { method: "POST", headers: { "content-type": "application/json", origin: ownerOrigin, "x-decision-token": token }, body: JSON.stringify(body) });
    };
    const form = (endpoint: string, fields: Record<string, string>, cookie?: string) => team(endpoint, { method: "POST", headers: { origin, ...(cookie ? { cookie } : {}) }, body: new URLSearchParams(fields) });
    const cookie = (response: Response) => response.headers.get("set-cookie")!.split(";")[0]!;
    const hall = randomUUID();
    expect((await ownerWrite({ id: hall, title: "Hall", expectations: "Open the hall" }, "/api/rays/museum/projects")).status).toBe(201);
    const added = await ownerWrite({ action: "add", name: "Anna", username: "anna", password: "Ab3m7Z", projectId: hall });
    expect(added.status).toBe(200);
    const person = (await added.json()).people[0];
    expect(person.projectId).toBe(hall);
    const pending = cookie(await form("/sign-in", { username: "anna", password: "Ab3m7Z" }));
    const session = cookie(await form("/account/password", { current: "Ab3m7Z", password: "a proper new password A", confirmation: "a proper new password A" }, pending));
    const me = async () => (await team("/api/board/me", { headers: { cookie: session } })).json();
    const create = async (title: string) => {
      const token = await team("/api/board/page-token", { method: "POST", headers: { origin, cookie: session } }).then(r => r.json()).then(d => String(d.token ?? ""), () => "");
      return team("/api/rays/museum/projects", { method: "POST", headers: { "content-type": "application/json", origin, cookie: session, "x-decision-token": token },
        body: JSON.stringify({ id: randomUUID(), title, expectations: "Show it", repository: { kind: "folder", path: home } }) });
    };
    const repositories = () => readdirSync(code).length, before = repositories();
    // Limited to one project: no new projects.
    expect((await me()).projectId).toBe(hall);
    expect((await create("Annex")).status).not.toBe(201);
    expect(repositories()).toBe(before);
    // The owner widens the same login to the whole workspace; the password and the open session stay.
    expect((await ownerWrite({ action: "access", id: person.id, projectId: randomUUID() })).status).toBe(400);
    const widened = await ownerWrite({ action: "access", id: person.id });
    expect(widened.status).toBe(200);
    expect((await widened.json()).people[0].projectId).toBeUndefined();
    expect((await me()).projectId).toBeUndefined();
    const made = await create("Annex");
    expect(made.status).toBe(201);
    expect((await made.json()).title).toBe("Annex");
    // A teammate's project always gets a new repository, never a folder they name on the host.
    expect(repositories()).toBe(before + 1);
    expect(existsSync(path.join(home, ".git"))).toBe(false);
    const listed = await (await team("/api/rays/museum/projects", { headers: { cookie: session } })).json();
    expect(listed.projects.map((p: { title: string }) => p.title).sort()).toEqual(["Annex", "Hall"]);
    // And narrows it back.
    expect((await ownerWrite({ action: "access", id: person.id, projectId: hall })).status).toBe(200);
    expect((await me()).projectId).toBe(hall);
    expect((await create("Cellar")).status).not.toBe(201);
    expect(repositories()).toBe(before + 1);
  } finally { child.kill(); await child.exited; rmSync(sandbox, { recursive: true, force: true }); }
}, 40000);
