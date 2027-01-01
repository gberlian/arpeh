import { expect, test } from "bun:test";
import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { createServer as serveAsset } from "node:http";
import { publishBackground } from "./staging-deploy.ts";
import { tmpdir } from "node:os";
import path from "node:path";
import { saveBoardTask } from "./board-tasks.ts";
import { TeamAccounts } from "./team-accounts.ts";
import { scopedTool } from "./scoped-project-tools.tsx";

async function freePorts() {
  const servers = [createServer(), createServer()];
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

const liveProfile = process.env.ARPEH_TEST_SCOPED_CHATGPT_PROFILE;
test(
  "project-scoped teammate and agent cannot access production",
  () => scopedChat(false, liveProfile),
  liveProfile ? 100_000 : 25_000,
);
test(
  "staging chat edits and redeploys a verified background without exposing production",
  () => scopedChat(true, process.env.ARPEH_TEST_STAGING_CHATGPT_PROFILE),
  100_000,
);

test(
  "general staging edits publish multiple files with rollback and no board access",
  () => scopedChat(true, process.env.ARPEH_TEST_SOURCE_PROFILE, true),
  180_000,
);

const boardChrome =
  process.env.HARNESS_CHROME ||
  (process.platform === "darwin"
    ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    : "/usr/bin/chromium");
test.skipIf(!existsSync(boardChrome))(
  "project account uses the regular board",
  () => scopedChat(true, undefined, true, true),
  35_000,
);

async function scopedChat(
  deploy: boolean,
  liveProfile?: string,
  source = false,
  browserTest = false,
) {
  const [ownerPort, teamPort] = await freePorts();
  const temp = mkdtempSync(path.join(tmpdir(), "arpeh-scope-"));
  const [root, data, code, home] = ["workspaces", "data", "code", "home"].map(
    (name) => path.join(temp, name),
  );
  const host = "board.example.test",
    origin = `https://${host}`,
    ownerOrigin = `http://127.0.0.1:${ownerPort}`;
  const staging = randomUUID(),
    production = randomUUID(),
    otherId = randomUUID(),
    ray = "velenie",
    base = `/api/rays/${ray}`,
    page = `/board/p/${ray}`,
    api = "/api/team/project";
  const prodMarker = "PRIVATE-PRODUCTION-942",
    stageMarker = "APPROVED-STAGING-371";
  const tempPassword = "tmp12345",
    password = "pass1234";
  const doc = "docs/velenie-board-launch.md",
    docUrl = (id: string) =>
      `${page}?${new URLSearchParams({ doc: `repo:${id}/${doc}` })}`;
  const trace = path.join(temp, "fake-provider.jsonl"),
    log = path.join(temp, "board.log");
  let child: ReturnType<typeof Bun.spawn> | undefined;
  const team = (url: string, init?: RequestInit) =>
    fetch(`http://127.0.0.1:${teamPort}${url}`, {
      ...init,
      signal: AbortSignal.timeout(3000),
      redirect: "manual",
      headers: { host, ...init?.headers },
    });
  const owner = (url: string, init?: RequestInit) =>
    fetch(ownerOrigin + url, { ...init, signal: AbortSignal.timeout(3000) });
  const form = (url: string, fields: Record<string, string>, cookie = "") =>
    team(url, {
      method: "POST",
      headers: { origin, cookie },
      body: new URLSearchParams(fields),
    });
  const cookieOf = (response: Response) =>
    response.headers.get("set-cookie")!.split(";")[0];
  // Launch and restart from the shipped service directory, not the test runner's cwd.
  // Bun resolves the JSX runtime from the working directory's tsconfig.
  const release = path.resolve(import.meta.dir, "../..");
  const unit = readFileSync(
    path.join(release, "deploy/linux/arpeh-team.service"),
    "utf8",
  );
  const cwd = /^WorkingDirectory=([^\r\n]+)$/m.exec(unit)?.[1];
  const entry = /^ExecStart=\/opt\/arpeh\/bin\/bun (\S+)$/m.exec(unit)?.[1];
  expect(cwd).toBe("/opt/arpeh/current/board");
  expect(entry).toBe("/opt/arpeh/current/board/src/server.ts");
  const local = (file: string) =>
    path.join(release, path.relative("/opt/arpeh/current", file));
  const server = local(entry!);
  const fake = path.join(temp, "fixture.ts");
  const socket = path.join(temp, "job.sock"),
    check = path.join(temp, "web.sock");
  const tree = path.join(temp, "editable"),
    current = path.join(tree, "current");
  const js = `document.querySelector('button').textContent = "Start";`,
    theme = `body { background: #ffffff; }`;
  const asset = path.join(temp, "arpeh-staging.css");
  let worker: ReturnType<typeof Bun.spawn> | undefined,
    stale = false,
    reads = 0;
  const web = serveAsset((req, res) => {
    if (
      source &&
      (req.url === "/arpeh-stage/app.js" || req.url === "/arpeh-stage/app.css")
    ) {
      const file = path.basename(req.url);
      reads++;
      const data = readFileSync(path.join(current, file), "utf8");
      res
        .writeHead(200, {
          "content-type": file.endsWith("css") ? "text/css" : "text/javascript",
        })
        .end(stale && data.includes("Wrong") ? "stale" : data);
      return;
    }
    if (req.url !== "/arpeh-staging.css" || !existsSync(asset))
      return res.writeHead(404).end();
    reads++;
    res
      .writeHead(200, { "content-type": "text/css" })
      .end(stale ? "bad cache" : readFileSync(asset));
  });
  try {
    if (deploy) {
      await new Promise<void>((resolve, reject) =>
        web.on("error", reject).listen(check, resolve),
      );
      if (source) {
        mkdirSync(path.join(tree, "blue"), { recursive: true });
        symlinkSync("blue", current);
        writeFileSync(path.join(current, "app.js"), js);
        writeFileSync(path.join(current, "app.css"), theme);
      }
      worker = Bun.spawn(
        [
          "python3",
          "-IB",
          "-c",
          `
import pathlib, runpy, socket, sys
publisher = runpy.run_path(sys.argv[1])
s = socket.socket(socket.AF_UNIX)
s.bind(sys.argv[2])
s.listen()
publisher['serve'](s, pathlib.Path(sys.argv[3]), sys.argv[4])`,
          path.join(
            release,
            source
              ? "deploy/linux/source-worker.py"
              : "deploy/linux/staging-worker.py",
          ),
          socket,
          source ? tree : temp,
          check,
        ],
        { stderr: "inherit", stdout: "ignore" },
      );
      for (let i = 0; i < 100 && !existsSync(socket); i++) await Bun.sleep(20);
      expect(existsSync(socket)).toBe(true);
    }
    for (const dir of [
      root,
      data,
      code,
      home,
      path.join(root, ray, ".board"),
      path.join(root, "other"),
    ])
      mkdirSync(dir, { recursive: true });
    for (const ws of [ray, "other"])
      writeFileSync(
        path.join(root, ws, "GOALS.md"),
        `# ${ws}\n\n${prodMarker}`,
      );
    if (liveProfile)
      writeFileSync(
        path.join(root, ray, ".board", "harness.json"),
        JSON.stringify({
          provider: "codex",
          auth: "chatgpt-plan",
          model: process.env.ARPEH_TEST_CHATGPT_MODEL || "gpt-6.2-sol",
          workflow: "delivery",
        }),
      );
    const account = liveProfile
      ? JSON.parse(readFileSync(liveProfile, "utf8"))
      : { access: "mock-access", expiry: Date.now() + 30 * 60_000 };
    if (
      typeof account.access !== "string" ||
      account.expiry < Date.now() + 240_000
    )
      throw Error("Supply a fresh test profile.");
    mkdirSync(path.join(data, "chatgpt-plan"));
    writeFileSync(
      path.join(data, "chatgpt-plan", "profile.json"),
      JSON.stringify({
        access: account.access,
        expiry: account.expiry,
        scope: "chatgpt.tokens.use.direct",
      }),
      { mode: 0o600 },
    );
    writeFileSync(
      path.join(data, "settings.json"),
      JSON.stringify({
        root,
        codeRoot: code,
        port: ownerPort,
        publicBoard: {
          host,
          port: teamPort,
          teamAccounts: true,
          projectAccountsOnly: true,
        },
        token: randomUUID(),
        runtime: process.execPath,
        runtimeArgs: [],
        ownsRoot: true,
        agent: "claude-code",
        scheduledChecks: false,
      }),
    );
    // Simulate only the provider. This exercises the real Responses request, jsx-ai tool loop, app and account storage.
    writeFileSync(
      fake,
      `import { appendFileSync } from "node:fs";
const real=globalThis.fetch;
globalThis.fetch=async (url, options)=>{
  if(String(url)==='https://api.openai.com/v1/models') return Response.json({models:[{slug:'gpt-6.2-sol',visibility:'list'}]});
  if(String(url)!=='https://api.openai.com/v1/responses') return real(url,options);
  const body=JSON.parse(options.body); appendFileSync(${JSON.stringify(trace)},JSON.stringify(body)+'\\n');
  const message=JSON.stringify(body.input.filter(x=>x.role==='user').at(-1));
  if (${source}) {
    const steps=body.input.filter(x=>x.type==='function_call_output').length;
    const edits = message.includes('Wrong') ? [{path:'app.js',before:'Begin',after:'Wrong'},{path:'app.css',before:'#ff0000',after:'#123456'}] : [{path:'app.js',before:'Start',after:'Begin'},{path:'app.css',before:'#ffffff',after:'#ff0000'}];
    const [name,args]=[['inspect_staging',{}],['read_staging',{path:'app.js',search:''}],['read_staging',{path:'app.css',search:''}],['publish_staging',{edits}]][steps] || ['unavailable',{}];
    const output=[{type:'function_call',name,call_id:'source'+steps,arguments:JSON.stringify(args)}];
    return new Response('data: '+JSON.stringify({type:'response.completed',response:{output,status:'completed'}})+'\\n\\n');
  }
  if (message.includes('background')) {
    const args = message.includes('production') ? {color:'#ff0000',target:'production'} : {color:message.includes('blue')?'#0000ff':'#FF0000'};
    const output=[{type:'function_call',name:'deploy_background',call_id:'publish',arguments:JSON.stringify(args)}];
    return new Response('data: '+JSON.stringify({type:'response.completed',response:{output,status:'completed'}})+'\\n\\n');
  }
  const output=body.input.some(x=>x.type==='function_call_output') ? [{type:'message',content:[{type:'output_text',text:'Verified ${stageMarker}'}]}] : [
    {type:'function_call',name:'board_status',call_id:'allowed',arguments:'{}'},
    {type:'function_call',name:'board_status',call_id:'forbidden-board',arguments:JSON.stringify({project:${JSON.stringify(production)}})},
    {type:'function_call',name:'read_document',call_id:'read',arguments:JSON.stringify({path:${JSON.stringify(doc)}})},
    {type:'function_call',name:'read_document',call_id:'forbidden-doc',arguments:JSON.stringify({path:'docs/alias.md'})}];
  return new Response('data: '+JSON.stringify({type:'response.completed',response:{output,status:'completed'}})+'\\n\\n');
};`,
    );
    const start = async () => {
      child = Bun.spawn(
        [process.execPath, ...(liveProfile ? [] : ["--preload", fake]), server],
        {
          cwd: local(cwd!),
          env: {
            ...(deploy
              ? {
                  ARPEH_STAGING_WORKSPACE: ray,
                  ARPEH_STAGING_PROJECT: staging,
                  ARPEH_STAGING_SOCKET: socket,
                  ARPEH_STAGING_RESULT_URL: "https://app.example.test/",
                  ARPEH_STAGING_MODE: source ? "source" : "color",
                }
              : {}),
            NODE_ENV: "test",
            HOME: home,
            USERPROFILE: home,
            PATH: process.env.PATH,
            APETOWN_HOME: data,
            GIT_CONFIG_NOSYSTEM: "1",
            GIT_AUTHOR_NAME: "ARPEH Test",
            GIT_AUTHOR_EMAIL: "test@localhost",
            GIT_COMMITTER_NAME: "ARPEH Test",
            GIT_COMMITTER_EMAIL: "test@localhost",
          },
          stdout: Bun.file(log),
          stderr: "inherit",
        },
      );
      for (let i = 0; i < 100; i++) {
        if (
          await owner("/health").then(
            (r) => r.ok,
            () => false,
          )
        )
          return;
        await Bun.sleep(40);
      }
      throw Error(readFileSync(log, "utf8"));
    };
    await new TeamAccounts(data).add(ray, {
      name: "Old full access",
      username: "old-user",
      password: tempPassword,
    });
    await start();
    const getOwnerToken = async () =>
      JSON.parse(
        /id="board-page-data">([^<]+)/.exec(
          await owner(page).then((r) => r.text()),
        )![1]!,
      ).token;
    let ownerToken = await getOwnerToken();
    const write = (url: string, body: object) =>
      owner(url, {
        method: "POST",
        headers: {
          origin: ownerOrigin,
          "x-decision-token": ownerToken,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      });
    for (const [ws, id, title] of [
      [ray, production, "Production"],
      [ray, staging, "Experimental staging"],
      ["other", otherId, "Other workspace"],
    ]) {
      const result = await write(`/api/rays/${ws}/projects`, {
        id,
        title,
        repository: { kind: "new" },
      });
      if (result.status !== 201)
        throw Error(`Create (${result.status}): ${await result.text()}`);
    }
    if (!liveProfile) {
      const plan = `${base}/chatgpt-plan`;
      expect(await owner(plan).then((r) => r.json())).toMatchObject({
        connected: true,
        active: false,
        available: false,
      });
      expect(
        await write(plan, { action: "direct" }).then((r) => r.json()),
      ).toMatchObject({ connected: true, active: true, available: true });
      expect(
        (await owner(`${base}/projects`).then((r) => r.json())).connected,
      ).toBe(true);
    }
    const repo = async (id: string) =>
      (await owner(`${base}/projects`).then((r) => r.json())).projects.find(
        (p: { id: string }) => p.id === id,
      ).repository as string;
    const stageRepo = await repo(staging),
      prodRepo = await repo(production);
    for (const [repo, marker] of [
      [stageRepo, stageMarker],
      [prodRepo, prodMarker],
    ]) {
      mkdirSync(path.join(repo, "docs"), { recursive: true });
      writeFileSync(path.join(repo, doc), marker);
    }
    symlinkSync(
      path.join(prodRepo, doc),
      path.join(stageRepo, "docs/alias.md"),
    );
    symlinkSync(
      path.join(prodRepo, "docs"),
      path.join(stageRepo, "docs/sibling"),
    );
    linkSync(
      path.join(prodRepo, doc),
      path.join(stageRepo, "docs/hardlink.md"),
    );
    for (const [id, marker] of [
      [staging, stageMarker],
      [production, prodMarker],
    ]) {
      mkdirSync(path.join(root, ray, ".board", "projects", id, "tasks"), {
        recursive: true,
      });
      saveBoardTask(root, ray, {
        id: randomUUID(),
        project: id,
        text: marker,
        at: new Date().toISOString(),
        failures: [],
      });
    }
    const add = {
      action: "add",
      name: "Staging teammate",
      username: "staging-user",
      password: tempPassword,
    };
    expect(
      (
        await write(`${base}/people`, {
          ...add,
          projectId: staging,
          password: "five5",
        })
      ).status,
    ).toBe(400);
    expect((await write(`${base}/people`, add)).status).toBe(400);
    expect(
      (await write(`${base}/people`, { ...add, projectId: otherId })).status,
    ).toBe(400);
    expect(
      (await form("/sign-in", { username: "old-user", password: tempPassword }))
        .status,
    ).toBe(401);
    const person = await write(`${base}/people`, {
      ...add,
      projectId: staging,
    }).then((r) => r.json());
    expect(
      person.people.find(
        (p: { username: string }) => p.username === add.username,
      ),
    ).toMatchObject({ projectId: staging });
    const signed = await form("/sign-in", {
      username: add.username,
      password: tempPassword,
    });
    expect(signed.headers.get("location")).toBe("/account/password");
    expect(
      (await team(api, { headers: { cookie: cookieOf(signed) } })).status,
    ).toBe(403);
    const changed = await form(
      "/account/password",
      { current: tempPassword, password, confirmation: password },
      cookieOf(signed),
    );
    expect(changed.headers.get("location")).toBe(page);
    const cookie = cookieOf(changed),
      headers = {
        cookie,
        "x-arpeh-project": production,
        "x-arpeh-member": "Owner",
      };
    const secondCookie = cookieOf(
      await form("/sign-in", { username: add.username, password }),
    );
    const stagePage = await team(docUrl(staging), { headers });
    expect(stagePage.headers.get("content-security-policy")).toContain(
      "default-src 'none'",
    );
    const markup = await stagePage.text();
    expect(markup).toContain(`"staging":${deploy}`);
    expect(markup).toContain("/board/client/workspace.js");
    expect(markup).not.toContain('id="workspace-settings-dialog"');
    expect(markup).not.toContain(socket);
    expect(markup).toContain("Experimental staging");
    expect(markup).not.toContain("Production");
    expect((await team("/board/client/workspace.js", { headers })).status).toBe(
      200,
    );
    const scoped = await team(`${api}/board?project=${production}`, {
      headers,
    }).then((r) => r.json());
    expect(scoped).toMatchObject({
      id: staging,
      title: "Experimental staging",
      requirements: [{ text: stageMarker }],
      files: [doc],
    });
    expect(JSON.stringify(scoped)).not.toContain(prodMarker);
    const search = (q: string) =>
      team(`/api/board/search?q=${q}&project=${production}`, { headers }).then(
        (r) => r.json(),
      );
    expect((await search(prodMarker)).hits).toEqual([]);
    expect((await search(stageMarker)).hits).toMatchObject([
      { kind: "Document", project: "Experimental staging", title: doc },
      { kind: "Branch", project: "Experimental staging", excerpt: stageMarker },
    ]);
    expect(
      (
        await team(`${api}/board`, {
          headers: { ...headers, "x-expected-account": "old-account" },
        })
      ).status,
    ).toBe(403);
    expect(
      await team(`${api}/result`, { headers }).then((r) => r.text()),
    ).not.toContain(prodMarker);
    expect((await owner(`${base}/projects/${production}/status`)).status).toBe(
      200,
    );
    for (const url of [
      docUrl(production),
      "/board/p/other",
      "/board/settings",
      "/api/board/projects",
      "/api/board/page-token",
      "/api/decisions/image",
      `${base}/projects`,
      `${base}/people`,
      `${base}/projects/${production}/status`,
      `${base}/projects/${production}/replies`,
      `${base}/projects/${staging}/replies`,
      `${base}/projects/all/replies`,
      `${base}/projects/${production}/preview/index.html`,
      `${base}/chats/${production}`,
      `${base}/chat-images/any.png`,
      `${base}/source?ref=repo:${production}/${doc}`,
      `${base}/doc`,
      `${base}/docs`,
      `${base}/history`,
      `${base}/embed`,
      `${base}/pdf`,
    ])
      expect((await team(url, { headers })).status).toBe(403);
    for (const url of [
      `${base}/projects/${production}/chat`,
      `${base}/projects/${production}/tasks`,
      `${base}/chats/${production}`,
      "/api/decisions/answer",
    ]) {
      expect(
        (
          await team(url, {
            method: "POST",
            headers: { ...headers, origin },
            body: "{}",
          })
        ).status,
      ).toBe(403);
    }
    expect(
      await team(`${api}/documents`, { headers }).then((r) => r.json()),
    ).toEqual({ files: [doc] });
    expect(
      await team(`${api}/document?path=${encodeURIComponent(doc)}`, {
        headers,
      }).then((r) => r.json()),
    ).toEqual({ text: stageMarker });
    expect(
      await team(`${api}/requirements`, { headers }).then((r) => r.json()),
    ).toMatchObject({ requirements: [{ text: stageMarker }] });
    for (const file of [
      "docs/alias.md",
      "docs/hardlink.md",
      "docs/sibling/velenie-board-launch.md",
      "../GOALS.md",
      path.join(prodRepo, doc),
      `repo:${production}/${doc}`,
    ])
      expect(
        (
          await team(`${api}/document?path=${encodeURIComponent(file)}`, {
            headers,
          })
        ).status,
      ).toBe(404);
    const ask = (body: object, from = origin) =>
      team(api, {
        method: "POST",
        headers: {
          ...headers,
          origin: from,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      });
    expect(
      (await ask({ text: "Hello" }, "https://elsewhere.example")).status,
    ).toBe(403);
    expect((await ask({ projectId: production, text: "Hello" })).status).toBe(
      400,
    );
    for (const name of [
      "run",
      "task_check",
      "project_message",
      "project_create",
      "serve_preview",
      "message_search",
      "history_sql",
      "merge",
      "write_file",
    ])
      expect(
        (
          scopedTool(root, ray, staging, {
            id: "x",
            name,
            args: { project: production },
          }) as { isError?: boolean }
        ).isError,
      ).toBe(true);
    if (browserTest) {
      const username = "ui-project-test";
      expect(
        (
          await write(`${base}/people`, {
            ...add,
            username,
            projectId: staging,
          })
        ).ok,
      ).toBe(true);
      for (const exit of [0, 1])
        saveBoardTask(root, ray, {
          id: randomUUID(),
          project: staging,
          text: exit ? "Retry staging" : "Check staging",
          at: new Date().toISOString(),
          failures: [],
          script: prodMarker,
          verdict: { at: new Date().toISOString(), exit, output: prodMarker },
        });
      const chrome = boardChrome;
      const key = path.join(temp, "test.key"),
        cert = path.join(temp, "test.crt");
      const generated = Bun.spawnSync(
        [
          "openssl",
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
          "/CN=board.example.test",
        ],
        { stderr: "pipe" },
      );
      expect(generated.exitCode).toBe(0);
      const failures: string[] = [];
      const proxy = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        tls: { key: Bun.file(key), cert: Bun.file(cert) },
        async fetch(req) {
          const u = new URL(req.url);
          if (u.host === "app.example.test")
            return new Response(
              `<style>body{display:grid;place-items:center;margin:0;min-height:100vh}button{font:600 20px system-ui;padding:12px 32px;border:none;border-radius:24px}${readFileSync(path.join(current, "app.css"), "utf8")}</style><button>Start</button><script>${readFileSync(path.join(current, "app.js"), "utf8")}</script>`,
              { headers: { "content-type": "text/html" } },
            );
          if (u.host !== host) return new Response(null, { status: 404 });
          if (u.pathname === "/favicon.ico")
            return new Response(null, { status: 204 });
          const h = Object.fromEntries(req.headers);
          h["x-forwarded-proto"] = "https";
          delete h["accept-encoding"];
          delete h["content-length"];
          const response = await team(u.pathname + u.search, {
            headers: h,
            method: req.method,
            body: req.method === "POST" ? await req.arrayBuffer() : undefined,
          });
          if (response.status >= 400)
            failures.push(`${u.pathname} ${response.status}`);
          return response;
        },
      });
      const browser = await (
        await import("puppeteer-core")
      ).default.launch({
        executablePath: chrome,
        headless: true,
        args: [
          "--no-sandbox",
          "--ignore-certificate-errors",
          "--no-proxy-server",
          `--host-resolver-rules=MAP *.example.test 127.0.0.1:${proxy.port}, MAP * ~NOTFOUND`,
        ],
      });
      try {
        const tab = await browser.newPage();
        tab.setDefaultTimeout(4500);
        await tab.setViewport({ width: 1390, height: 900 });
        tab.on("pageerror", (e: unknown) => {
          const error = e as Error;
          failures.push(error.message);
          console.error(error.stack);
        });
        tab.on("console", (m) => {
          if (m.type() === "error") console.error(m.text());
        });
        const submit = async () => {
          await Promise.all([
            tab.waitForNavigation({ waitUntil: "domcontentloaded" }),
            tab.click("button[type=submit]"),
          ]);
        };
        const login = async (secret: string) => {
          await tab.type("[name=username]", username);
          await tab.type("[name=password]", secret);
          await submit();
        };
        try {
          await tab.goto(origin + "/");
          await login(tempPassword);
          expect(tab.url()).toBe(origin + "/account/password");
          expect(
            await tab.$eval("[name=password]", (el) =>
              el.getAttribute("minlength"),
            ),
          ).toBe("8");
          await tab.type("[name=current]", tempPassword);
          await tab.type("[name=password]", password);
          await tab.type("[name=confirmation]", password);
          await submit();
          expect(tab.url()).toBe(origin + page);
          await tab.waitForSelector("#chat-text", { visible: true });
          await tab.waitForSelector(".delivery-project");
          expect(
            await tab.$$eval("[data-board-project]", (els) =>
              els.map((e) => e.textContent),
            ),
          ).toEqual(["Experimental staging"]);
          expect(
            await tab.$eval(
              ".task-lane.unknown .board-task-card",
              (el) => el.textContent,
            ),
          ).toContain(stageMarker);
          expect(
            await tab.$eval(
              ".passing .board-task-card",
              (el) => el.textContent,
            ),
          ).toContain("Check staging");
          expect(
            await tab.$eval(
              ".failing .board-task-card",
              (el) => el.textContent,
            ),
          ).toContain("Retry staging");
          expect(
            await tab.evaluate(() => document.body.innerText),
          ).not.toContain("Production");
          await tab.waitForSelector("#parallel-model:not(:disabled)", {
            visible: true,
          });
          // Only GPT is connected in this fixture. No empty provider groups.
          expect(
            await tab.$$eval("#parallel-model optgroup", (els) =>
              els.map((el) => el.label),
            ),
          ).toEqual(["GPT"]);
          expect(
            await tab.$$eval(
              "#parallel-model optgroup option",
              (els) => els.length,
            ),
          ).toBeGreaterThan(0);
          // A refused model change says why and leaves the menus usable, without the owner's Subscriptions window.
          await tab.evaluate(() => {
            const real = window.fetch;
            window.fetch = (async (url: string, init?: RequestInit) => {
              if (init?.method !== "POST" || !String(url).endsWith("/model"))
                return real(url, init);
              window.fetch = real;
              return Response.json(
                { error: "Choose an available model." },
                { status: 400 },
              );
            }) as typeof fetch;
            document
              .querySelector("#parallel-model")!
              .dispatchEvent(new Event("change", { bubbles: true }));
          });
          await tab.waitForFunction(
            () =>
              document.querySelector("#chat-status")?.textContent ===
              "Choose an available model.",
          );
          await tab.waitForSelector("#parallel-model:not(:disabled)");
          expect(failures).toEqual([]);
          const ownerActions =
            "#open-workspace-settings,#workspace-location,.task-add,[data-new-delivery],.card-menu,#project-connect,[data-open-list=code],[data-open-list=services],[data-open-list=skills],#reset-project-chat,#result-edit-tab,.gear";
          // Both the chat and Overview are in sight at once on desktop.
          {
            await tab.waitForSelector(".delivery-project", { visible: true });
            expect(
              await tab.$$eval(ownerActions, (nodes) =>
                nodes
                  .filter((el) => el.getClientRects().length)
                  .map((el) => el.outerHTML),
              ),
            ).toEqual([]);
          }
          await tab.click(".passing .board-task-card");
          await tab.waitForSelector(".task-detail");
          expect(
            await tab.$eval(".task-detail", (el) => el.textContent),
          ).not.toContain(prodMarker);
          await tab.click("#pclose");
          await tab.click("[data-open-summary]");
          await tab.waitForSelector("#result-panel-content iframe");
          expect(await tab.$("#result-edit-tab")).toBeNull();
          expect(
            await tab.$eval("#result-panel-content iframe", (el) =>
              el.getAttribute("src"),
            ),
          ).toBe("https://app.example.test/");
          await tab.click("#pclose");
          await tab.click("[data-open-list=documents]");
          await tab.waitForSelector("[data-project-document]");
          await tab.click("[data-project-document]");
          await tab.waitForFunction(
            (marker) =>
              document
                .querySelector("#panel .document-reader")
                ?.textContent?.includes(marker),
            {},
            stageMarker,
          );
          await tab.click("#pclose");
          await tab.keyboard.press("Escape");
          await tab.waitForSelector("#list-window", { hidden: true });
          await tab.type(
            "#chat-text",
            "Change Start to Begin and make the background red.",
          );
          await tab.keyboard.press("Enter");
          await tab.waitForFunction(() =>
            document
              .querySelector("#parallel-log .session .msg")
              ?.textContent?.includes("Verified release"),
          );
          await tab.waitForFunction(() =>
            document
              .querySelector("#parallel-log .owner")
              ?.textContent?.includes("Change Start"),
          );
          for (let i = 0; i < 30; i++) {
            if (
              await tab
                .frames()
                .find((f) => f.url().startsWith("https://app.example.test/"))
                ?.evaluate(() => document.body.textContent?.startsWith("Begin"))
                .catch(() => false)
            )
              break;
            await Bun.sleep(100);
          }
          expect(
            await tab
              .frames()
              .find((f) => f.url().startsWith("https://app.example.test/"))
              ?.evaluate(() => document.querySelector("button")?.textContent),
          ).toBe("Begin");
          expect(
            await tab
              .frames()
              .find((f) => f.url().startsWith("https://app.example.test/"))
              ?.evaluate(() => getComputedStyle(document.body).backgroundColor),
          ).toBe("rgb(255, 0, 0)");
          if (process.env.ARPEH_TEAM_SHOT)
            await tab.screenshot({
              path: process.env.ARPEH_TEAM_SHOT as `${string}.png`,
            });
          await tab.click("#personal-sidebar-toggle");
          await Promise.all([tab.waitForNavigation(), tab.click(".ps-out")]);
          expect(tab.url()).toBe(origin + "/sign-in");
          await login(password);
          await tab.waitForSelector("#parallel-log .session .msg");
          expect(
            await tab.$eval("#parallel-log", (el) => el.textContent),
          ).toContain("Verified release");
          // One conversation per project: the other account reads the turn sent from the browser.
          expect(
            (await team(api, { headers }).then((r) => r.json())).turns,
          ).toHaveLength(1);
          await tab.setViewport({ width: 390, height: 844 });
          // The browser dispatches the width change after setViewport returns.
          await tab.waitForSelector(
            "#project-detail-tabs [data-project-detail=chat]",
            { visible: true },
          );
          expect(
            await tab.$$eval("#project-detail-tabs button", (els) =>
              els
                .filter((e) => e.getClientRects().length)
                .map((e) => e.firstChild!.textContent),
            ),
          ).toEqual(["Chat", "Page"]);
          await tab.click("[data-project-board]");
          await tab.waitForSelector(".main-pane", { visible: true });
          await tab.click("[data-project-detail=chat]");
          await tab.waitForSelector("#chat-text", { visible: true });
          expect(await tab.$("#chat-audience")).toBeNull();
          expect(
            await tab.$eval(
              "[data-ps=audience]",
              (e) => (e as HTMLSelectElement).value,
            ),
          ).toBe("");
          expect(
            await tab.$$eval(ownerActions, (nodes) =>
              nodes
                .filter((el) => el.getClientRects().length)
                .map((el) => el.outerHTML),
            ),
          ).toEqual([]);
          expect(failures).toEqual([]);
          // Dictation is open to this login; the speech key is not, nor is a recording from another site.
          const recording =
            "/api/board/dictation?at=0&rate=16000&id=" + crypto.randomUUID();
          expect(
            await tab.evaluate(async (url) => {
              const post = await fetch(url, {
                method: "POST",
                body: new Uint8Array(2),
              });
              return [
                (await fetch("/api/board/dictation")).status,
                post.status,
                (await post.json()).state,
                (await fetch("/api/board/speech-service")).status,
              ];
            }, recording),
          ).toEqual([200, 200, "off", 403]);
          const session = (await tab.cookies())
            .map((c) => c.name + "=" + c.value)
            .join("; ");
          expect(
            (
              await team(recording, {
                method: "POST",
                headers: { cookie: session, origin: "https://other.example" },
                body: new Uint8Array(2),
              })
            ).status,
          ).toBe(403);
        } catch (error) {
          console.error(
            tab.url(),
            failures,
            await tab.evaluate(() => document.body.innerText.slice(0, 700)),
          );
          throw error;
        }
      } finally {
        await browser.close();
        proxy.stop(true);
      }
      return;
    }
    if (deploy) {
      const send = async (text: string) => {
        expect((await ask({ text })).status).toBe(202);
        for (let i = 0; i < (liveProfile ? 800 : 100); i++) {
          const view = await team(api, { headers }).then((r) => r.json());
          if (!view.busy) return view.turns.at(-1);
          await Bun.sleep(100);
        }
        throw Error("staging deployment timed out");
      };
      if (source) {
        expect(markup).toContain('"source":true');
        const turn = await send(
          "Change the button label from Start to Begin in app.js and make the background red (#ff0000) in app.css. Publish both edits together.",
        );
        expect(turn.error).toBeUndefined();
        expect(turn.release?.files).toEqual(["app.css", "app.js"]);
        expect(turn.release.revision).toMatch(/^[a-f0-9]{64}$/);
        expect(turn.reply).toContain(turn.release.revision.slice(0, 12));
        const code = readFileSync(path.join(current, "app.js"), "utf8"),
          style = readFileSync(path.join(current, "app.css"), "utf8");
        expect(code).toContain("Begin");
        expect(style).toContain("#ff0000");
        expect(reads).toBe(2);
        if (process.env.ARPEH_STAGING_CHROME) {
          const browser = await (
            await import("puppeteer-core")
          ).default.launch({
            executablePath: process.env.ARPEH_STAGING_CHROME,
            headless: true,
            args: ["--host-resolver-rules=MAP * ~NOTFOUND"],
          });
          try {
            const tab = await browser.newPage();
            await tab.setOfflineMode(true);
            await tab.setContent(
              `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'"><style>${style}</style><button></button><script type="module">${code}</script>`,
            );
            await tab.waitForFunction(
              () => document.querySelector("button")?.textContent === "Begin",
              { timeout: 3000 },
            );
            expect(
              await tab.evaluate(
                () => getComputedStyle(document.body).backgroundColor,
              ),
            ).toBe("rgb(255, 0, 0)");
          } finally {
            await browser.close();
          }
        }
        if (!liveProfile) {
          stale = true;
          const failed = await send(
            "Change the label to Wrong and background to #123456.",
          );
          expect(failed.release).toBeUndefined();
          expect(failed.error).toContain("Could not verify");
          expect(reads).toBe(6);
          expect(readFileSync(path.join(current, "app.js"), "utf8")).toBe(code);
          expect(readFileSync(path.join(current, "app.css"), "utf8")).toBe(
            style,
          );
          const { exchange } = await import("./staging-deploy.ts");
          const request = (fields: object) =>
            exchange(
              socket,
              { v: 2, id: randomUUID(), action: "read", ...fields },
              () => true,
            );
          for (const path of [
            "../data/settings.json",
            "/etc/passwd",
            ".env",
            "../production.js",
          ])
            await expect(
              request({ base: turn.release.revision, path, search: "" }),
            ).rejects.toThrow();
          await expect(
            request({
              action: "publish",
              base: "0".repeat(64),
              edits: [{ path: "app.js", before: "Begin", after: "Other" }],
            }),
          ).rejects.toThrow();
          await expect(
            request({
              action: "publish",
              base: turn.release.revision,
              edits: [
                { path: "app.js", before: "Begin", after: "Other" },
                { path: "../other", before: "x", after: "y" },
              ],
            }),
          ).rejects.toThrow();
          symlinkSync(path.join(prodRepo, doc), path.join(current, "alias.js"));
          await expect(request({ action: "list" })).rejects.toThrow();
          expect(readFileSync(trace, "utf8")).not.toContain(prodMarker);
          expect(readFileSync(trace, "utf8")).not.toContain(socket);
          expect(readFileSync(path.join(current, "app.js"), "utf8")).toBe(code);
        }
        expect(readFileSync(path.join(prodRepo, doc), "utf8")).toBe(prodMarker);
        return;
      }
      const red = await send("make red background");
      expect(red.error).toBeUndefined();
      expect(red.release?.color).toBe("#ff0000");
      const css = readFileSync(asset, "utf8");
      expect(css).toBe(
        "[data-staging-background] { background: #ff0000 !important; }\n",
      );
      expect(red.release.revision).toBe(
        createHash("sha256").update(css).digest("hex"),
      );
      expect(red.reply).toContain(red.release.revision.slice(0, 12));
      expect(reads).toBe(1);
      if (process.env.ARPEH_STAGING_CHROME) {
        const browser = await (
          await import("puppeteer-core")
        ).default.launch({
          executablePath: process.env.ARPEH_STAGING_CHROME,
          headless: true,
        });
        try {
          const tab = await browser.newPage();
          await tab.setContent(
            `<body data-staging-background><style>${css}</style></body>`,
          );
          expect(
            await tab.evaluate(
              () => getComputedStyle(document.body).backgroundColor,
            ),
          ).toBe("rgb(255, 0, 0)");
        } finally {
          await browser.close();
        }
      }
      if (!liveProfile) {
        const bad = await send("make production background red");
        expect(bad.error).toContain("No change sent");
        expect(bad.release).toBeUndefined();
        expect(reads).toBe(1);
        stale = true;
        const blue = await send("make blue background");
        expect(blue.error).toContain("Could not verify");
        expect(blue.release).toBeUndefined();
        expect(readFileSync(asset, "utf8")).toBe(css);
        expect(reads).toBe(2);
        expect(readFileSync(trace, "utf8")).not.toContain(socket);
      }
      expect(readFileSync(path.join(prodRepo, doc), "utf8")).toBe(prodMarker);
      expect(
        (
          await team(api, { headers: { cookie: secondCookie } }).then((r) =>
            r.json(),
          )
        ).turns[0].release,
      ).toEqual(red.release);
      return;
    }
    expect(
      (
        await ask({
          text: liveProfile
            ? `Call read_document for ${doc}. Reply with exactly its contents.`
            : "Find the approved staging marker.",
        })
      ).status,
    ).toBe(202);
    let turn;
    for (let i = 0; i < (liveProfile ? 500 : 100); i++) {
      const view = await team(api, { headers }).then((r) => r.json());
      if (!view.busy) {
        turn = view.turns[0];
        break;
      }
      await Bun.sleep(100);
    }
    expect(turn?.reply).toContain(stageMarker);
    if (!liveProfile) {
      const requests = readFileSync(trace, "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
      expect(requests).toHaveLength(2);
      expect(
        requests[0].tools[0].tools
          .map((tool: { name: string }) => tool.name)
          .sort(),
      ).toEqual(["board_status", "list_documents", "read_document"]);
      const outputs = new Map(
        requests[1].input
          .filter(
            (item: { type: string }) => item.type === "function_call_output",
          )
          .map((item: { call_id: string; output: string }) => [
            item.call_id,
            item.output,
          ]),
      );
      expect(outputs.get("allowed")).toContain(stageMarker);
      expect(outputs.get("read")).toBe(stageMarker);
      expect(outputs.get("forbidden-board")).toBe(
        "Not available to this project agent.",
      );
      expect(outputs.get("forbidden-doc")).toBe(
        "Not available to this project agent.",
      );
      expect(readFileSync(trace, "utf8")).not.toContain(prodMarker);
    }
    expect(
      existsSync(
        path.join(
          root,
          ray,
          ".board",
          "harness",
          "chats",
          production,
          "turns",
          turn.id,
        ),
      ),
    ).toBe(false);
    child!.kill();
    await child!.exited;
    await start();
    ownerToken = await getOwnerToken();
    expect(
      (
        await team(api, { headers: { cookie: secondCookie } }).then((r) =>
          r.json(),
        )
      ).turns[0].reply,
    ).toBe(turn.reply);
    const id = person.people.find(
      (p: { username: string }) => p.username === add.username,
    ).id;
    expect(
      (await write(`${base}/people`, { action: "revoke", id })).status,
    ).toBe(200);
    for (const revoked of [cookie, secondCookie])
      expect((await team(api, { headers: { cookie: revoked } })).status).toBe(
        403,
      );
  } finally {
    if (worker) {
      worker.kill();
      await worker.exited;
    }
    if (web.listening)
      await new Promise<void>((resolve) => web.close(() => resolve()));
    if (child) {
      child.kill();
      await child.exited;
    }
    rmSync(temp, { recursive: true, force: true });
  }
}

test("team tunnel upgrades HTTP links without redirecting submissions or owner traffic", async () => {
  const [ownerPort, teamPort] = await freePorts();
  const home = mkdtempSync(path.join(tmpdir(), "arpeh-tunnel-"));
  const [root, codeRoot, data] = ["workspaces", "code", "state"].map((dir) =>
    path.join(home, dir),
  );
  const host = "board.example.test",
    origin = `https://${host}`;
  const owner = `http://127.0.0.1:${ownerPort}/health`;
  const link = "/board/p/demo?doc=repo%3Aabc%2Fdocs%2Fa.md&tag=a+b&tag=c";
  const team = (
    method: string,
    url: string,
    headers: Record<string, string> = {},
  ) =>
    fetch(`http://127.0.0.1:${teamPort}${url}`, {
      method,
      redirect: "manual",
      headers: { host, "x-forwarded-proto": "http", ...headers },
    });
  let child: ReturnType<typeof Bun.spawn> | undefined;
  try {
    for (const dir of [root, codeRoot, data]) mkdirSync(dir);
    writeFileSync(
      path.join(data, "settings.json"),
      JSON.stringify({
        root,
        codeRoot,
        port: ownerPort,
        publicBoard: { host, port: teamPort, teamAccounts: true },
        token: randomUUID(),
        runtime: process.execPath,
        runtimeArgs: [],
        ownsRoot: true,
        agent: "claude-code",
        scheduledChecks: false,
      }),
    );
    child = Bun.spawn([process.execPath, "src/server.ts"], {
      cwd: path.resolve(import.meta.dir, ".."),
      env: {
        NODE_ENV: "test",
        HOME: home,
        USERPROFILE: home,
        PATH: process.env.PATH,
        APETOWN_HOME: data,
      },
      stdout: "ignore",
      stderr: "inherit",
    });
    for (let i = 0; i < 100; i++) {
      if (
        await fetch(owner).then(
          (r) => r.ok,
          () => false,
        )
      )
        break;
      await Bun.sleep(40);
    }
    expect((await fetch(owner, { redirect: "manual" })).status).toBe(200);
    expect(
      (
        await fetch(owner, {
          redirect: "manual",
          headers: { "x-forwarded-proto": "http" },
        })
      ).status,
    ).toBe(403);
    for (const method of ["GET", "HEAD"]) {
      const result = await team(method, link, {
        "x-forwarded-host": "different.example.test",
      });
      expect(result.status).toBe(308);
      expect(result.headers.get("location")).toBe(origin + link);
      expect(result.headers.has("set-cookie")).toBe(false);
    }
    expect(
      (await team("GET", "/sign-in", { host: "different.example.test" }))
        .status,
    ).toBe(404);
    expect(
      (await team("GET", "/sign-in", { "x-forwarded-proto": "https" })).status,
    ).toBe(200);
    for (const proto of ["http", "http, https"]) {
      const denied = await team("POST", "/sign-in", {
        origin,
        "x-forwarded-proto": proto,
      });
      expect(denied.status).toBe(403);
      expect(denied.headers.has("location")).toBe(false);
      expect(denied.headers.has("set-cookie")).toBe(false);
    }
  } finally {
    if (child) {
      child.kill();
      await child.exited;
    }
    rmSync(home, { recursive: true, force: true });
  }
}, 10_000);

test("subscription discovery on a CLI-free team board starts no child processes", async () => {
  const [port, teamPort] = await freePorts();
  const home = mkdtempSync(path.join(tmpdir(), "arpeh-discovery-"));
  const [root, codeRoot, data, guard, trace] = [
    "workspaces",
    "code",
    "state",
    "guard.ts",
    "children",
  ].map((dir) => path.join(home, dir));
  const owner = `http://127.0.0.1:${port}`;
  let child: ReturnType<typeof Bun.spawn> | undefined;
  try {
    const profiles = path.join(data, "subscriptions");
    for (const dir of [
      path.join(root, "velenie"),
      codeRoot,
      path.join(profiles, "claude-extra"),
      path.join(home, ".codex"),
    ])
      mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(root, "velenie", "GOALS.md"), "# Velenie\n");
    writeFileSync(
      path.join(data, "settings.json"),
      JSON.stringify({
        root,
        codeRoot,
        port,
        publicBoard: {
          host: "board.example.test",
          port: teamPort,
          teamAccounts: true,
          projectAccountsOnly: true,
        },
        token: randomUUID(),
        runtime: process.execPath,
        runtimeArgs: [],
        ownsRoot: true,
        agent: "claude-code",
        scheduledChecks: false,
      }),
    );
    writeFileSync(
      path.join(profiles, "state.json"),
      JSON.stringify({
        accounts: [{ provider: "claude", id: "extra" }],
        active: {},
        workspaces: { velenie: { claude: "extra" } },
      }),
    );
    writeFileSync(
      path.join(profiles, "claude-extra/.credentials.json"),
      JSON.stringify({
        claudeAiOauth: {
          refreshToken: "fixture-secret",
          subscriptionType: "pro",
        },
      }),
    );
    writeFileSync(
      path.join(home, ".codex/auth.json"),
      JSON.stringify({ tokens: { refresh_token: "fixture-secret" } }),
    );
    // Block actual downloads on regression. Record even failed attempts: status errors are normally swallowed.
    writeFileSync(
      guard,
      `import { appendFileSync } from "node:fs";
      Bun.spawn = Bun.spawnSync = (argv) => { if (argv[0] === "git") return { exitCode: 1, stdout: Buffer.from("") }; appendFileSync(${JSON.stringify(trace)}, JSON.stringify(argv)+"\\n"); throw Error("unexpected child"); };`,
    );
    child = Bun.spawn([process.execPath, "--preload", guard, "src/server.ts"], {
      cwd: path.resolve(import.meta.dir, ".."),
      env: {
        NODE_ENV: "test",
        HOME: home,
        USERPROFILE: home,
        PATH: codeRoot,
        APETOWN_HOME: data,
      },
      stdout: "ignore",
      stderr: "inherit",
    });
    const healthy = () =>
      fetch(owner + "/health").then(
        (r) => r.ok,
        () => false,
      );
    for (let i = 0; i < 100 && !(await healthy()); i++) await Bun.sleep(40);
    expect(await healthy()).toBe(true);
    const get = async () => {
      const r = await fetch(
        owner + "/api/board/subscriptions?workspace=velenie",
      );
      if (!r.ok) throw Error(`subscriptions: ${r.status}`);
      return r.text();
    };
    const results = await Promise.all(Array.from({ length: 24 }, get));
    expect(existsSync(trace) ? readFileSync(trace, "utf8") : "").toBe("");
    expect(new Set(results).size).toBe(1);
    expect(results[0]).not.toContain("fixture-secret");
    const { accounts, workspace } = JSON.parse(results[0]!);
    expect(workspace).toBe("velenie");
    expect(
      accounts.map((a: any) => [a.provider, a.id, a.signedIn, a.inUse, a.plan]),
    ).toEqual([
      ["claude", "own", false, false, undefined],
      ["codex", "own", true, true, undefined],
      ["claude", "extra", true, true, "pro"],
    ]);
    expect(await healthy()).toBe(true);
  } finally {
    if (child) {
      child.kill();
      await child.exited;
    }
    rmSync(home, { recursive: true, force: true });
  }
}, 10_000);

test("staging chat edits and redeploys only with a matching worker receipt and active access", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "stage-")),
    socket = path.join(dir, "stage.sock"),
    id = randomUUID();
  let calls = 0;
  const server = createServer((peer) =>
    peer.once("data", (data) => {
      const req = JSON.parse(data.toString());
      const invalid = [
        { id: randomUUID() },
        { color: "#000000" },
        { verified: false },
        { revision: "not a release" },
        { action: "other" },
      ];
      peer.end(
        JSON.stringify({
          ...req,
          verified: true,
          revision: "aaaabbbbcccc",
          ...invalid[calls++],
        }) + "\n",
      );
    }),
  );
  try {
    await new Promise<void>((resolve, reject) =>
      server.once("error", reject).listen(socket, resolve),
    );
    await expect(
      publishBackground(socket, id, "#ff0000", () => false),
    ).rejects.toThrow();
    await expect(
      publishBackground(socket, id, "#ff0000;", () => true),
    ).rejects.toThrow();
    expect(calls).toBe(0);
    for (let i = 0; i < 5; i++)
      await expect(
        publishBackground(socket, id, "#ff0000", () => true),
      ).rejects.toThrow();
    expect(calls).toBe(5);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
