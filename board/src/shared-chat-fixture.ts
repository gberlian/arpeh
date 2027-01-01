import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
/** Requirement checks start this board outside bun test, where its own expect is not available. */
const expect = (value: unknown) => ({
  toBe(want: unknown) {
    if (value !== want)
      throw Error(
        "The throwaway board gave " +
          String(value) +
          " instead of " +
          String(want),
      );
  },
  toBeTruthy() {
    if (!value) throw Error("The throwaway board gave no value");
  },
});

async function freePorts() {
  const servers = [createServer(), createServer(), createServer()];
  try {
    return await Promise.all(
      servers.map(
        (server) =>
          new Promise<number>((resolve, reject) =>
            server
              .once("error", reject)
              .listen(0, "127.0.0.1", () =>
                resolve((server.address() as { port: number }).port),
              ),
          ),
      ),
    );
  } finally {
    await Promise.all(
      servers.map((server) => new Promise((resolve) => server.close(resolve))),
    );
  }
}

// Only the AI subscriptions are fixtures. Use real HTTPS sessions, worker processes, Git and chat persistence.
type Session = {
  cookie: string;
  ask: (route: string, body?: object) => Promise<Response>;
};
export async function withTeam(
  run: (fixture: {
    ann: Session;
    bob: Session;
    agent: { id: string };
    owner: string;
    browser: import("puppeteer-core").Browser;
    origin: string;
    board: string;
    dir: string;
    project: string;
    gpt: string;
    claude: string;
    post: (route: string, body: object) => Promise<Response>;
    loginAs: (session: Session) => void;
    serverPid: number;
    restart: (downtimeMs?: number) => Promise<void>;
  }) => Promise<void>,
  options: {
    claude?: string[];
    /** More GPT models, such as a backup for the main one. */
    gpt?: string[];
    prepare?: (dir: string) => Record<string, string>;
  } = {},
) {
  const [port, teamPort, sharePort] = await freePorts(),
    dir = mkdtempSync(path.join(tmpdir(), "team-chat-"));
  const root = path.join(dir, "workspaces"),
    data = path.join(dir, "data"),
    home = path.join(dir, "home"),
    bin = path.join(dir, "bin"),
    code = path.join(dir, "code");
  const board = path.join(root, "team", ".board"),
    host = "board.example.test",
    origin = "https://" + host,
    owner = "http://127.0.0.1:" + port,
    ws = "/api/rays/team";
  const write = (f: string, v: unknown) => writeFileSync(f, JSON.stringify(v));
  for (const folder of [
    board,
    home,
    bin,
    code,
    path.join(data, "chatgpt-plan"),
    path.join(data, "subscriptions", "claude-backup"),
  ])
    mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(root, "team", "GOALS.md"), "# Team");
  write(path.join(data, "settings.json"), {
    root,
    codeRoot: code,
    port,
    sharePort,
    publicBoard: { port: teamPort, host, teamAccounts: true },
    token: randomUUID(),
    runtime: process.execPath,
    runtimeArgs: [],
    ownsRoot: true,
    agent: "claude-code",
    scheduledChecks: false,
  });
  write(path.join(data, "subscriptions", "state.json"), {
    accounts: [{ provider: "claude", id: "backup" }],
    active: {},
  });
  for (const profile of [
    path.join(home, ".claude"),
    path.join(data, "subscriptions", "claude-backup"),
  ]) {
    mkdirSync(profile, { recursive: true });
    if (process.platform === "linux")
      write(path.join(profile, ".credentials.json"), {
        claudeAiOauth: { refreshToken: "fixture" },
      });
  }
  write(path.join(data, "chatgpt-plan", "profile.json"), {
    scope: "chatgpt.tokens.use.direct",
    expiry: Date.now() + 3600000,
    access: "test-not-for-browser",
  });
  write(path.join(board, "harness.json"), {
    provider: "codex",
    auth: "chatgpt-plan",
    model: "gpt-6.3-astra",
    workflow: "delivery",
  });
  const claude = "claude-opus-5-6",
    gpt = "gpt-6.3-astra";
  const entry = (...ids: string[]) => ({
    at: Date.now(),
    models: ids.map((id) => ({ id, name: id })),
  });
  write(path.join(board, "model-catalog.json"), {
    claude: entry(claude),
    "claude-code": entry(claude, ...(options.claude ?? [])),
    "chatgpt-plan": entry(gpt, ...(options.gpt ?? [])),
  });
  writeFileSync(
    path.join(bin, "claude"),
    `#!/bin/sh
if [ "$1" = auth ]; then echo '{"loggedIn":true}'; exit; fi
cat > "$HOME/fixture-prompt-$$"
cp "$HOME/fixture-prompt-$$" "$HOME/fixture-prompt"
if [ -z "$CLAUDE_CONFIG_DIR" ]; then echo '{"type":"result","is_error":true,"result":"usage limit reached"}'; exit 1; fi
echo '{"type":"result","is_error":false,"result":"answered","structured_output":{"text":"answered by backup","calls":[]}}'
`,
    { mode: 0o755 },
  );
  const extra = options.prepare?.(dir),
    start = () =>
      Bun.spawn(
        [process.execPath, new URL("./server.ts", import.meta.url).pathname],
        {
          env: {
            NODE_ENV: "test",
            HOME: home,
            USERPROFILE: home,
            PATH: bin + path.delimiter + process.env.PATH,
            APETOWN_HOME: data,
            ARPEH_RELEASE_LOGS: path.join(dir, "logs"),
            GIT_AUTHOR_NAME: "Test",
            GIT_AUTHOR_EMAIL: "t@local",
            GIT_COMMITTER_NAME: "Test",
            GIT_COMMITTER_EMAIL: "t@local",
            ...extra,
          },
          stdout: "ignore",
          stderr: "inherit",
        },
      );
  let child = start();
  const up = async () => {
    for (let i = 0; i < 400; i++) {
      if (
        await fetch(owner + "/health").then(
          (r) => r.ok,
          () => false,
        )
      )
        return;
      await Bun.sleep(50);
    }
  };
  const restart = async (downtimeMs = 0) => {
    child.kill();
    await child.exited;
    if (downtimeMs) await Bun.sleep(downtimeMs);
    child = start();
    await up();
  };
  const req = (url: string, init?: RequestInit) =>
    fetch("http://127.0.0.1:" + teamPort + url, {
      ...init,
      redirect: "manual",
      headers: { host, "x-forwarded-proto": "https", ...init?.headers },
    });
  try {
    await up();
    const html = await fetch(owner + "/board/p/team").then((r) => r.text()),
      token = JSON.parse(/id="board-page-data">([^<]+)/.exec(html)![1]!).token;
    const post = (route: string, body: object) =>
      fetch(owner + ws + route, {
        method: "POST",
        headers: {
          origin: owner,
          "x-decision-token": token,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      });
    const project = randomUUID();
    expect(
      (
        await post("/projects", {
          id: project,
          title: "Demo",
          repository: { kind: "new" },
        })
      ).status,
    ).toBe(201);
    async function login(name: string) {
      const temp = "temporary-one",
        password = "strong-fixture-password";
      expect(
        (
          await post("/people", {
            action: "add",
            name,
            username: name.toLowerCase(),
            password: temp,
          })
        ).status,
      ).toBe(200);
      const form = (url: string, body: Record<string, string>, cookie = "") =>
        req(url, {
          method: "POST",
          headers: { origin, cookie },
          body: new URLSearchParams(body),
        }).then((r) => r.headers.get("set-cookie")!.split(";")[0]!);
      const cookie = await form(
        "/account/password",
        { current: temp, password, confirmation: password },
        await form("/sign-in", {
          username: name.toLowerCase(),
          password: temp,
        }),
      );
      const page = await req("/api/board/page-token", {
        method: "POST",
        headers: { cookie, origin, "sec-fetch-site": "same-origin" },
      }).then((r) => r.json());
      const ask = (route: string, body?: object) =>
        req(ws + route, {
          headers: {
            cookie,
            origin,
            "x-decision-token": page.token,
            "content-type": "application/json",
          },
          ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
        });
      return { cookie, ask };
    }
    const ann = await login("Ann"),
      bob = await login("Bob");
    expect(
      (
        await req("/api/board/subscriptions", {
          headers: { cookie: ann.cookie },
        })
      ).status,
    ).toBe(403);
    const agent = await ann.ask("/agent").then((r) => r.json());
    expect(agent.id).toBeTruthy();
    const key = path.join(dir, "key"),
      cert = path.join(dir, "cert");
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-keyout",
        key,
        "-out",
        cert,
        "-days",
        "1",
        "-subj",
        "/CN=" + host,
      ],
      { stdio: "ignore" },
    );
    let cookie = ann.cookie;
    const proxy = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      tls: { key: Bun.file(key), cert: Bun.file(cert) },
      async fetch(request) {
        const u = new URL(request.url);
        if (u.host !== host) return new Response(null, { status: 404 });
        const headers = new Headers(request.headers);
        headers.delete("accept-encoding");
        headers.delete("content-length");
        // Without a chosen login the browser keeps its own cookies, so signing in can be tried too.
        if (cookie) headers.set("cookie", cookie);
        return req(u.pathname + u.search, {
          headers: Object.fromEntries(headers),
          method: request.method,
          body:
            request.method === "POST" ? await request.arrayBuffer() : undefined,
        }).catch(() => new Response(null, { status: 502 }));
      },
    });
    const browser = await (
      await import("puppeteer-core")
    ).default.launch({
      executablePath:
        process.env.HARNESS_CHROME ||
        (process.platform === "darwin"
          ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
          : "/usr/bin/chromium"),
      args: [
        "--no-sandbox",
        "--ignore-certificate-errors",
        "--no-proxy-server",
        `--host-resolver-rules=MAP ${host} 127.0.0.1:${proxy.port}, EXCLUDE 127.0.0.1, MAP * ~NOTFOUND`,
      ],
    });
    try {
      await run({
        ann,
        bob,
        agent,
        owner,
        browser,
        origin,
        board,
        dir,
        project,
        gpt,
        claude,
        post,
        loginAs: (session: typeof ann) => {
          cookie = session.cookie;
        },
        serverPid: child.pid,
        restart,
      });
    } finally {
      await browser.close();
      proxy.stop(true);
    }
  } finally {
    child.kill();
    await child.exited;
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The log of a project's own chat. The project's page has no link to it; a link to one of its messages still opens it. */
export async function openLog(tab: import("puppeteer-core").Page) {
  await tab.waitForSelector(".delivery-project", { visible: true });
  await tab.evaluate(() => {
    history.replaceState({ ...history.state, pane: "overview" }, "");
    history.pushState({ pane: "chat" }, "");
    dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
  });
  await tab.waitForSelector("#parallel-log", { visible: true });
}

/** Chooses Mine ('') or Everyone ('all') in the sidebar settings with real clicks. */
export async function showMessages(
  tab: import("puppeteer-core").Page,
  value: "" | "all",
) {
  // On a phone the handle stands at the foot of the open tree.
  const phone = await tab.$eval(
    "#personal-sidebar-toggle",
    (e) => !e.getClientRects().length,
  );
  if (phone) {
    await tab.click("#pick-btn");
    await tab.waitForSelector("#personal-sidebar-toggle", { visible: true });
  }
  await tab.click("#personal-sidebar-toggle");
  await tab.waitForSelector("#personal-sidebar [data-ps=audience]", {
    visible: true,
  });
  await tab.select("#personal-sidebar [data-ps=audience]", value);
  if (process.env.COMPACT_SHOTS)
    await tab.screenshot({
      path: `${process.env.COMPACT_SHOTS}/sidebar-${tab.viewport()?.width}-${value || "mine"}.png`,
    });
  await tab.click("#personal-sidebar-toggle");
  if (phone) await tab.keyboard.press("Escape");
}
