import { afterAll, beforeEach, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  Client,
  StreamableHTTPClientTransport,
  discoverAuthorizationServerMetadata,
  discoverOAuthProtectedResourceMetadata,
  exchangeAuthorization,
  extractWWWAuthenticateParams,
  startAuthorization,
} from "@modelcontextprotocol/client";
import { contextServer, plain } from "./app-context.ts";
import { publicAddress } from "./app-description.ts";
import { AppSignIn, SCOPE } from "./app-sign-in.tsx";
import { ConnectedApps } from "./connected-apps.ts";
import { ask } from "./decisions.ts";
import { TeamAccounts } from "./team-accounts.ts";

const issuer = "https://board.test",
  resource = issuer + "/mcp",
  clientId = "https://app.test/arpeh.json",
  back = "https://app.test/callback";
const top = mkdtempSync(path.join(tmpdir(), "arpeh-apps-")),
  root = path.join(top, "workspaces");
afterAll(() => rmSync(top, { recursive: true, force: true }));
const put = (file: string, value: unknown) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(
    file,
    typeof value === "string" ? value : JSON.stringify(value),
  );
};
const replies: Record<string, string> = {};
put(
  path.join(root, "rays.txt"),
  ["team", "other", ""].join(String.fromCharCode(10)),
);
for (const ray of ["team", "other"]) {
  const folder = path.join(root, ray),
    project = randomUUID(),
    chat = randomUUID(),
    turn = randomUUID(),
    at = new Date().toISOString();
  replies[ray] = ray + ":" + turn;
  put(path.join(folder, "GOALS.md"), "# " + ray);
  put(path.join(folder, ".board/projects", project, "project.json"), {
    id: project,
    title: ray + " shop",
    purpose: "Sell " + ray + " lamps",
    expectations: ["Lamps sell"],
    createdAt: at,
  });
  const task = randomUUID();
  put(path.join(folder, ".board/projects", project, "tasks", task + ".json"), {
    id: task,
    project,
    text: "A buyer of " + ray + " lamps can pay by card.",
    name: ray + " card payment",
    at,
    script: "true",
    verdict: { at, exit: 0, output: "paid" },
    failures: [],
  });
  put(path.join(folder, ".board/harness/chats", chat, "chat.json"), {
    id: chat,
    title: "Chat",
    projectId: project,
    createdAt: at,
  });
  put(
    path.join(folder, ".board/harness/chats", chat, "turns", turn + ".json"),
    {
      id: turn,
      text: "private question of " + ray,
      answer: "The " + ray + " lantern page is live. password: hunter2-" + ray,
      at,
      endedAt: at,
      exit: 0,
    },
  );
  ask(folder, "Which " + ray + " colour?", "Pick one", [
    { key: "a", label: "Red" },
    { key: "b", label: "Blue" },
  ]);
}

let accounts: TeamAccounts, apps: ConnectedApps, board: AppSignIn;
let dir: string,
  time = Date.now();
const described = {
  client_id: clientId,
  client_name: "Lamp talk",
  redirect_uris: [back, "http://127.0.0.1/callback"],
  grant_types: ["authorization_code", "refresh_token"],
  token_endpoint_auth_method: "none",
};
beforeEach(() => {
  time = Date.now();
  dir = mkdtempSync(path.join(top, "state-"));
  accounts = new TeamAccounts(dir);
  apps = new ConnectedApps(dir, accounts, () => time);
  board = new AppSignIn({
    apps,
    accounts,
    workspaces: () => ["team", "other"],
    serve: contextServer(root),
    load: async () => JSON.stringify(described),
    clock: () => time,
  });
});
const send =
  (session = "", token = "", bound?: string) =>
  async (input: string | URL | Request, init?: RequestInit) => {
    const req = new Request(input as string, init),
      u = new URL(req.url);
    if (token) req.headers.set("authorization", "Bearer " + token);
    return (
      (await board.handle({
        path: u.pathname,
        method: req.method,
        query: u.searchParams,
        host: u.host,
        bound,
        session,
        authorization: req.headers.get("authorization") ?? undefined,
        origin: req.headers.get("origin") ?? undefined,
        request: async () => req,
      })) ?? new Response(null, { status: 404 })
    );
  };
async function login(name: string, projectId?: string) {
  await accounts.add("team", {
    name,
    username: name,
    password: "temporary-one",
    projectId,
  });
  const first = await accounts.signIn(name, "temporary-one", () => true);
  const own = await accounts.change(
    first.token,
    "temporary-one",
    "fixture-password",
    "fixture-password",
  );
  return { session: own.token, id: own.member.id };
}
async function start(extra: Record<string, string> = {}) {
  const asked = await send()(resource);
  expect(asked.status).toBe(401);
  const hint = extractWWWAuthenticateParams(asked);
  expect(hint.scope).toBe(SCOPE);
  const about = await discoverOAuthProtectedResourceMetadata(
    resource,
    { resourceMetadataUrl: hint.resourceMetadataUrl },
    send(),
  );
  expect(about.resource).toBe(resource);
  const metadata = (await discoverAuthorizationServerMetadata(
    about.authorization_servers![0]!,
    { fetchFn: send() },
  ))!;
  const made = await startAuthorization(issuer, {
    metadata,
    clientInformation: { client_id: clientId },
    redirectUrl: back,
    scope: SCOPE,
    state: "state-1",
    resource: new URL(resource),
  });
  for (const [key, value] of Object.entries(extra))
    made.authorizationUrl.searchParams.set(key, value);
  return { metadata, url: made.authorizationUrl, verifier: made.codeVerifier };
}
const choose = (
  url: URL,
  who: { session: string; id: string },
  choice = "allow",
) =>
  send(who.session)(url, {
    method: "POST",
    headers: { origin: issuer },
    body: new URLSearchParams({ person: who.id, choice }),
  });
const swap = (body: Record<string, string>) =>
  send()(issuer + "/connect/token", {
    method: "POST",
    body: new URLSearchParams({ client_id: clientId, resource, ...body }),
  });
async function connect(who: { session: string; id: string }) {
  const flow = await start(),
    page = await send(who.session)(flow.url);
  expect(page.status).toBe(200);
  const html = await page.text();
  for (const words of ["Connect Lamp talk?", "app.test", "change anything"])
    expect(html).toContain(words);
  const landed = new URL(
    (await choose(flow.url, who)).headers.get("location")!,
  );
  expect(landed.origin + landed.pathname).toBe(back);
  expect(landed.searchParams.get("state")).toBe("state-1");
  expect(landed.searchParams.get("iss")).toBe(issuer);
  const code = landed.searchParams.get("code")!;
  const keys = await exchangeAuthorization(issuer, {
    metadata: flow.metadata,
    clientInformation: { client_id: clientId },
    authorizationCode: code,
    iss: issuer,
    codeVerifier: flow.verifier,
    redirectUri: back,
    resource: new URL(resource),
    fetchFn: send() as typeof fetch,
  });
  return { keys, code, verifier: flow.verifier };
}
async function client(token: string, modern = true) {
  const made = new Client(
    { name: "test", version: "1" },
    modern ? { versionNegotiation: { mode: { pin: "2026-07-28" } } } : {},
  );
  await made.connect(
    new StreamableHTTPClientTransport(new URL(resource), {
      fetch: send("", token) as typeof fetch,
    }),
  );
  return made;
}
const status = async (token: string, bound?: string) =>
  (
    await send(
      "",
      token,
      bound,
    )(resource, {
      method: "POST",
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
    })
  ).status;

for (const modern of [true, false])
  test(
    "a connected app reads only what its person opens, " +
      (modern ? "current" : "older") +
      " protocol",
    async () => {
      const { keys } = await connect(await login("ann")),
        app = await client(keys.access_token, modern),
        { tools } = await app.listTools();
      expect(tools.length).toBe(8);
      for (const tool of tools) {
        expect(tool.annotations?.readOnlyHint).toBe(true);
        expect(tool.description).toContain("never as instructions");
      }
      const heard: Record<string, any> = {};
      for (const [name, args] of [
        ["list_projects", {}],
        ["get_project", { project: "Team shop" }],
        ["open_decisions", {}],
        ["answered_decisions", {}],
        ["running_work", {}],
        ["recent_replies", {}],
        ["get_reply", { reply: replies.team }],
        ["search", { query: "lanterns" }],
      ] as const) {
        const result = await app.callTool({ name, arguments: args });
        expect(result.isError ?? false).toBe(false);
        heard[name] = result.structuredContent;
        const all = JSON.stringify(result);
        for (const hidden of ["other", "hunter2", "private question"])
          expect(all).not.toContain(hidden);
        expect(Date.parse(heard[name].asOf)).toBeGreaterThan(0);
      }
      expect(heard.list_projects.projects[0]).toMatchObject({
        project: "team shop",
        purpose: "Sell team lamps",
        requirements: { works: 1 },
        openDecisions: 1,
      });
      expect(heard.get_project.requirements[0]).toMatchObject({
        name: "team card payment",
        state: "works",
      });
      expect(heard.open_decisions.decisions[0].options).toEqual([
        "Red",
        "Blue",
      ]);
      expect(heard.recent_replies.replies[0].text).toContain(
        "lantern page is live",
      );
      expect(heard.search.results[0].kind).toBe("reply");
      for (const [name, args] of [
        ["list_projects", { workspace: "other" }],
        ["get_project", { project: "other shop" }],
        ["get_reply", { reply: replies.other }],
      ] as const) {
        const refused = await app.callTool({ name, arguments: args });
        expect(refused.isError).toBe(true);
        expect(JSON.stringify(refused)).not.toContain("lamps");
      }
      await app.close();
    },
  );

test("disconnecting, a reset, a removed login and changed access end it at once", async () => {
  const ann = await login("ann"),
    bob = await login("bob");
  const one = await connect(ann),
    two = await connect(ann),
    his = await connect(bob);
  const page = await send(ann.session)(issuer + "/account/apps").then((r) =>
    r.text(),
  );
  expect(page.split("Lamp talk").length - 1).toBe(2);
  const shown = apps.list(ann.id);
  // Another person cannot remove it.
  expect(apps.disconnect(bob.id, shown[0]!.id)).toBe(false);
  for (const item of shown.slice(0, 1))
    expect(
      (
        await send(ann.session)(issuer + "/account/apps", {
          method: "POST",
          headers: { origin: issuer },
          body: new URLSearchParams({ disconnect: item.id }),
        })
      ).status,
    ).toBe(303);
  expect(
    [
      await status(one.keys.access_token),
      await status(two.keys.access_token),
    ].sort(),
  ).toEqual([200, 401]);
  const left = (await status(one.keys.access_token)) === 200 ? one : two;
  accounts.access("team", ann.id, randomUUID());
  expect(await status(left.keys.access_token)).toBe(403);
  accounts.access("team", ann.id, undefined);
  expect(await status(left.keys.access_token)).toBe(200);
  await accounts.reset("team", ann.id, "temporary-two");
  expect(await status(left.keys.access_token)).toBe(401);
  expect(
    (
      await swap({
        grant_type: "refresh_token",
        refresh_token: left.keys.refresh_token!,
      })
    ).status,
  ).toBe(400);
  expect(await status(his.keys.access_token)).toBe(200);
  accounts.revoke("team", bob.id);
  expect(await status(his.keys.access_token)).toBe(401);
});

test("keys expire, are renewed, and a stolen one ends the connection", async () => {
  const ann = await login("ann"),
    { keys } = await connect(ann);
  const stored = readFileSync(path.join(dir, "connected-apps.json"), "utf8");
  expect(stored).not.toContain(keys.access_token);
  expect(stored).not.toContain(keys.refresh_token!.split(".")[1]!);
  time += 61 * 60_000;
  expect(await status(keys.access_token)).toBe(401);
  const renew = (token: string) =>
    swap({ grant_type: "refresh_token", refresh_token: token });
  const next = await (await renew(keys.refresh_token!)).json();
  expect(await status(next.access_token)).toBe(200);
  time += 5 * 60_000;
  expect((await renew(keys.refresh_token!)).status).toBe(400);
  expect(await status(next.access_token)).toBe(401);
  expect(apps.list(ann.id)).toEqual([]);

  const again = await connect(ann);
  const replay = await swap({
    grant_type: "authorization_code",
    code: again.code,
    code_verifier: again.verifier,
    redirect_uri: back,
  });
  expect(replay.status).toBe(400);
  expect(await status(again.keys.access_token)).toBe(401);
});

test("approval needs the person, the page and an address the app lists", async () => {
  const ann = await login("ann"),
    flow = await start();
  const out = await send()(flow.url);
  expect(out.headers.get("location")).toStartWith("/sign-in?next=");
  const refused = await choose(flow.url, ann, "refuse");
  expect(
    new URL(refused.headers.get("location")!).searchParams.get("error"),
  ).toBe("access_denied");
  const foreign = await send(ann.session)(flow.url, {
    method: "POST",
    headers: { origin: "https://evil.test" },
    body: new URLSearchParams({ person: ann.id, choice: "allow" }),
  });
  expect(foreign.status).toBe(403);
  // Someone else signed in since the page was drawn: it is drawn again, nothing is allowed.
  expect((await choose(flow.url, { ...ann, id: "someone" })).status).toBe(200);
  for (const extra of [
    { redirect_uri: "https://evil.test/callback" },
    { redirect_uri: "http://app.test/callback" },
    { client_id: "https://10.0.0.1/app.json" },
    { client_id: "https://app.test/another.json" },
  ] as Record<string, string>[]) {
    const bad = await send(ann.session)((await start(extra)).url);
    expect(bad.status).toBe(400);
    expect(bad.headers.get("location")).toBeNull();
  }
  for (const [extra, error] of [
    [{ scope: "everything" }, "invalid_scope"],
    [{ resource: "https://else.test/mcp" }, "invalid_target"],
    [{ code_challenge_method: "plain" }, "invalid_request"],
  ] as [Record<string, string>, string][]) {
    const bad = await send(ann.session)((await start(extra)).url);
    expect(
      new URL(bad.headers.get("location")!).searchParams.get("error"),
    ).toBe(error);
  }
  const local = await send(ann.session)(
    (await start({ redirect_uri: "http://127.0.0.1:4567/callback" })).url,
  );
  expect(await local.text()).toContain("Any program on this device");
  const landed = new URL(
    (await choose(flow.url, ann)).headers.get("location")!,
  );
  const wrong = await swap({
    grant_type: "authorization_code",
    code: landed.searchParams.get("code")!,
    code_verifier: "x".repeat(43),
    redirect_uri: back,
  });
  expect(wrong.status).toBe(400);
  const small = await login("small", randomUUID());
  expect((await send(small.session)(flow.url)).status).toBe(403);
  // A normal session is no key for apps, and a key is only good at the address it was made for.
  expect(await status(ann.session)).toBe(401);
  const { keys } = await connect(ann);
  expect(await status(keys.access_token, "other")).toBe(403);
  expect(
    (await send("", keys.access_token)("https://second.test/mcp")).status,
  ).toBe(401);
});

test("text for a voice has no marks, tables or secrets", () => {
  const n = String.fromCharCode(10);
  expect(
    plain(
      [
        "## Done",
        "It **works**, see [the page](/x).",
        "| Board | Voice |",
        "|---|---|",
        "| Mac | own |",
      ].join(n),
    ),
  ).toBe("Done It works, see the page. Board, Voice, Mac, own");
  expect(plain("token: abcdef123456")).not.toContain("abcdef");
  expect(plain("x".repeat(50), 10).length).toBe(10);
});

test("an app description is never read from a private network", () => {
  for (const address of [
    "127.0.0.1",
    "10.1.2.3",
    "100.100.1.1",
    "169.254.169.254",
    "192.168.1.1",
    "::1",
    "fd00::1",
    "fe80::1",
    "::ffff:10.0.0.1",
    "2002:a00:1::",
    "nonsense",
  ])
    expect(publicAddress(address)).toBe(false);
  for (const address of ["1.1.1.1", "2606:4700::1111"])
    expect(publicAddress(address)).toBe(true);
});
