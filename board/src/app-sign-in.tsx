/** @jsxImportSource tradjs/client */
/** How an outside app is connected to one person's login: OAuth 2.1 as MCP 2026-07-28 asks for it. The app never sees
 * the password, gets its own short-lived read-only key, and is asked about again at every request. */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { renderToString } from "tradjs/server";
import {
  AppError,
  describeApp,
  returnAddress,
  type Described,
  type Load,
} from "./app-description.ts";
import { ACCESS_MS, type ConnectedApps } from "./connected-apps.ts";
import {
  opensWhole,
  sessionCookie,
  type TeamAccounts,
  type TeamMember,
} from "./team-accounts.ts";
import { CHANGE_PASSWORD, CONNECTED, SIGN_IN, style } from "./team-pages.tsx";

export const SCOPE = "projects:read";
const MCP = "/mcp",
  CONNECT = "/connect",
  TOKEN = "/connect/token",
  REVOKE = "/connect/revoke",
  RESOURCE_INFO = "/.well-known/oauth-protected-resource",
  ISSUER_INFO = "/.well-known/oauth-authorization-server";
const CODE_MS = 60_000,
  REMEMBER_MS = 10 * 60_000,
  PER_MINUTE = 120;

export type Reader = {
  connection: string;
  person: string;
  workspaces: string[];
  origin: string;
};
export type Ask = {
  path: string;
  method: string;
  query: URLSearchParams;
  host: string;
  /** The one workspace this host name is tied to. */
  bound?: string;
  session: string;
  authorization?: string;
  origin?: string;
  request: () => Promise<Request>;
};
type Code = {
  person: string;
  login: string;
  app: Described;
  returns: string;
  challenge: string;
  resource: string;
  until: number;
  forget: number;
  made?: string;
};
const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const json = (body: object, status = 200, headers = {}) =>
  Response.json(body, { status, headers });
const go = (location: string, cookie?: string) =>
  new Response(null, {
    status: 303,
    headers: { location, ...(cookie ? { "set-cookie": cookie } : {}) },
  });
const EXTRA =
  "dl{display:grid;grid-template-columns:auto 1fr;gap:6px 14px;margin:0 0 16px}dt{color:#a9b0ba}dd{margin:0;overflow-wrap:anywhere}h2{margin:0 0 6px;font-size:1em}ul{margin:0 0 16px;padding-left:20px}li{margin:0 0 4px}h1{overflow-wrap:anywhere}button[value=refuse],button[value=switch],button[name=disconnect]{background:transparent;color:inherit;border:1px solid #4b5561}section{padding:14px 0;border-top:1px solid #2a2f37}section h2{overflow-wrap:anywhere}[role=note]{padding:10px 12px;border:1px solid #8a6d2f;border-radius:8px;color:#e8d3a0}a{color:#7bdbab}";
function page(title: string, body: any, status = 200, formTo = "") {
  const html = (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{title} · ARPEH</title>
        <style>{style + EXTRA}</style>
      </head>
      <body>
        <main>
          <b>ARPEH</b>
          <h1>{title}</h1>
          {body}
        </main>
      </body>
    </html>
  );
  return new Response("<!doctype html>" + renderToString(html), {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "referrer-policy": "same-origin",
      "x-robots-tag": "noindex",
      // The browser also applies form-action to the way back to the app.
      "content-security-policy":
        "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' " +
        formTo +
        "; frame-ancestors 'none'; base-uri 'none'",
    },
  });
}
const problem = (text: string, status = 400) =>
  page("This app cannot be connected", <p role="alert">{text}</p>, status);
const when = (at: number) =>
  new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(at) + " UTC";

export class AppSignIn {
  private readonly codes = new Map<string, Code>();
  private readonly asked = new Map<string, { from: number; count: number }>();
  private readonly o: {
    apps: ConnectedApps;
    accounts: TeamAccounts;
    workspaces: () => string[];
    serve: (request: Request, reader: Reader) => Promise<Response>;
    load?: Load;
    clock?: () => number;
  };
  constructor(o: AppSignIn["o"]) {
    this.o = o;
  }
  private now() {
    return (this.o.clock ?? Date.now)();
  }
  /** What the login opens at this address at this moment. */
  private open(member: TeamMember | undefined | null, bound?: string) {
    const all = member ? opensWhole(member, this.o.workspaces()) : [];
    return bound
      ? all.filter((name) => name === bound && name === member!.workspace)
      : all;
  }

  /** Null when the address is none of these. */
  async handle(ask: Ask): Promise<Response | null> {
    const safe = ask.method === "GET" || ask.method === "HEAD",
      issuer = "https://" + ask.host,
      resource = issuer + MCP;
    if (ask.path === RESOURCE_INFO || ask.path === RESOURCE_INFO + MCP)
      return safe
        ? json({
            resource,
            resource_name: "Arpeh",
            authorization_servers: [issuer],
            scopes_supported: [SCOPE],
            bearer_methods_supported: ["header"],
          })
        : json({ error: "Not allowed" }, 405);
    if (ask.path === ISSUER_INFO)
      return safe
        ? json({
            issuer,
            authorization_endpoint: issuer + CONNECT,
            token_endpoint: issuer + TOKEN,
            revocation_endpoint: issuer + REVOKE,
            response_types_supported: ["code"],
            response_modes_supported: ["query"],
            grant_types_supported: ["authorization_code", "refresh_token"],
            code_challenge_methods_supported: ["S256"],
            token_endpoint_auth_methods_supported: ["none"],
            revocation_endpoint_auth_methods_supported: ["none"],
            scopes_supported: [SCOPE],
            client_id_metadata_document_supported: true,
            authorization_response_iss_parameter_supported: true,
          })
        : json({ error: "Not allowed" }, 405);
    if (ask.path === MCP) return this.read(ask, issuer, resource);
    if (ask.path === TOKEN || ask.path === REVOKE) {
      if (ask.method !== "POST") return json({ error: "Not allowed" }, 405);
      const sent = await this.form(ask);
      if (!sent) return json({ error: "invalid_request" }, 400);
      if (ask.path === TOKEN) return this.token(sent, resource);
      this.o.apps.giveBack(
        sent.get("token") ?? "",
        sent.get("client_id") ?? "",
      );
      return new Response(null, { status: 200 });
    }
    if (ask.path === CONNECT) return this.connect(ask, issuer, resource);
    if (ask.path === CONNECTED) return this.connected(ask, issuer);
    return null;
  }
  private async form(ask: Ask) {
    const request = await ask.request();
    if (
      !/^application\/x-www-form-urlencoded(?:;|$)/i.test(
        request.headers.get("content-type") ?? "",
      )
    )
      return null;
    const sent = new URLSearchParams(await request.text());
    return new Set(sent.keys()).size === [...sent.keys()].length ? sent : null;
  }

  private async read(ask: Ask, issuer: string, resource: string) {
    const token = /^Bearer ([\w-]{20,200})$/i.exec(
        ask.authorization ?? "",
      )?.[1],
      known = token ? this.o.apps.verify(token, resource) : null;
    if (!known)
      return json({ error: token ? "invalid_token" : "unauthorized" }, 401, {
        "www-authenticate":
          "Bearer " +
          (ask.authorization ? 'error="invalid_token", ' : "") +
          'resource_metadata="' +
          issuer +
          RESOURCE_INFO +
          MCP +
          '", scope="' +
          SCOPE +
          '"',
      });
    if (ask.origin && ask.origin !== issuer)
      return json({ error: "Forbidden" }, 403);
    const workspaces = this.open(
      this.o.accounts.all().find((item) => item.id === known.person),
      ask.bound,
    );
    if (!workspaces.length)
      return json({ error: "This login opens no whole workspace now." }, 403);
    const now = this.now(),
      count = this.asked.get(known.id);
    if (!count || now - count.from >= 60_000)
      this.asked.set(known.id, { from: now, count: 1 });
    else if (++count.count > PER_MINUTE)
      return json({ error: "Too many requests." }, 429, {
        "retry-after": "60",
      });
    if (this.asked.size > 500)
      for (const [id, item] of this.asked)
        if (now - item.from >= 60_000) this.asked.delete(id);
    return this.o.serve(await ask.request(), {
      connection: known.id,
      person: known.person,
      workspaces,
      origin: issuer,
    });
  }

  private async connect(ask: Ask, issuer: string, resource: string) {
    const post = ask.method === "POST",
      q = ask.query,
      again = "?next=" + encodeURIComponent(CONNECT + "?" + q);
    if (!post && ask.method !== "GET")
      return json({ error: "Not allowed" }, 405);
    if (post && ask.origin !== issuer) return json({ error: "Forbidden" }, 403);
    const member = this.o.accounts.member(ask.session);
    if (!member || (ask.bound && member.workspace !== ask.bound))
      return go(SIGN_IN + again);
    if (member.mustChange) return go(CHANGE_PASSWORD + again);
    if (new Set(q.keys()).size !== [...q.keys()].length)
      return problem("The request of this app is not valid.");
    let app: Described;
    try {
      app = await describeApp(q.get("client_id") ?? "", this.o.load);
    } catch (error) {
      if (error instanceof AppError) return problem(error.message);
      throw error;
    }
    const back = returnAddress(app, q.get("redirect_uri") ?? "");
    if (!back)
      return problem(
        "It asked to return to an address that " + app.host + " does not list.",
      );
    const answer = (values: Record<string, string>) => {
      const to = new URL(back.url);
      const state = q.get("state");
      for (const [key, value] of Object.entries({
        ...values,
        ...(state ? { state } : {}),
        iss: issuer,
      }))
        to.searchParams.set(key, value);
      return go(to.href);
    };
    const challenge = q.get("code_challenge") ?? "";
    if (q.get("response_type") !== "code")
      return answer({ error: "unsupported_response_type" });
    if (
      q.get("code_challenge_method") !== "S256" ||
      !/^[\w-]{43}$/.test(challenge)
    )
      return answer({ error: "invalid_request" });
    if (q.get("resource") !== resource)
      return answer({ error: "invalid_target" });
    if ((q.get("scope") ?? SCOPE).trim() !== SCOPE)
      return answer({ error: "invalid_scope" });
    const workspaces = this.open(member, ask.bound);
    if (post) {
      const sent = await this.form(ask),
        choice = sent?.get("choice");
      if (choice === "switch") {
        this.o.accounts.signOut(ask.session);
        return go(SIGN_IN + again, sessionCookie());
      }
      if (choice === "refuse") return answer({ error: "access_denied" });
      const login = this.o.accounts.stamp(member.id);
      // Another login may have signed in since the page was drawn.
      if (
        choice === "allow" &&
        sent!.get("person") === member.id &&
        login &&
        workspaces.length
      ) {
        const now = this.now(),
          code = randomBytes(32).toString("base64url");
        for (const [key, item] of this.codes)
          if (item.forget <= now) this.codes.delete(key);
        this.codes.set(digest(code), {
          person: member.id,
          login,
          app,
          returns: back.url.href,
          challenge,
          resource,
          until: now + CODE_MS,
          forget: now + REMEMBER_MS,
        });
        return answer({ code });
      }
    }
    if (!workspaces.length)
      return problem(
        "Your login opens one project only. An app can be connected to a login that opens a whole workspace.",
        403,
      );
    return page(
      "Connect " + app.name + "?",
      <>
        <dl>
          <dt>App</dt>
          <dd>{app.host}</dd>
          <dt>Returns to</dt>
          <dd>{back.local ? "this device" : back.url.hostname}</dd>
          <dt>Your login</dt>
          <dd>{member.username}</dd>
          <dt>{workspaces.length > 1 ? "Workspaces" : "Workspace"}</dt>
          <dd>{workspaces.join(", ")}</dd>
        </dl>
        {back.local ? (
          <p role="note">
            Any program on this device can use this name. Allow it only if you
            started the connection yourself just now.
          </p>
        ) : null}
        <h2>It can read</h2>
        <ul>
          <li>projects, their purpose and requirements</li>
          <li>decisions, open and answered</li>
          <li>agents’ replies and what they are working on</li>
        </ul>
        <h2>It cannot</h2>
        <ul>
          <li>change anything</li>
          <li>read your personal agent, settings, keys or subscriptions</li>
        </ul>
        <form action={CONNECT + "?" + q} method="post">
          <input type="hidden" name="person" value={member.id} />
          <button type="submit" name="choice" value="allow">
            Allow
          </button>
          <button type="submit" name="choice" value="refuse">
            Don’t allow
          </button>
          <button type="submit" name="choice" value="switch">
            Use another login
          </button>
          <small>You can disconnect it in Your space, Connected apps.</small>
        </form>
      </>,
      200,
      back.url.origin,
    );
  }

  private token(sent: URLSearchParams, resource: string) {
    const { apps, accounts } = this.o,
      app = sent.get("client_id") ?? "",
      refused = (error: string) => json({ error }, 400);
    if ((sent.get("resource") ?? resource) !== resource)
      return refused("invalid_target");
    const answer = (keys: { access: string; renewal?: string }) =>
      json(
        {
          access_token: keys.access,
          token_type: "Bearer",
          expires_in: ACCESS_MS / 1000,
          scope: SCOPE,
          ...(keys.renewal ? { refresh_token: keys.renewal } : {}),
        },
        200,
        { pragma: "no-cache" },
      );
    if (sent.get("grant_type") === "refresh_token") {
      const next = apps.renew(sent.get("refresh_token") ?? "", app, resource);
      return next ? answer(next) : refused("invalid_grant");
    }
    if (sent.get("grant_type") !== "authorization_code")
      return refused("unsupported_grant_type");
    const code = this.codes.get(digest(sent.get("code") ?? ""));
    if (!code || code.app.id !== app) return refused("invalid_grant");
    // A code that comes back a second time was seen by somebody else.
    if (code.made !== undefined) {
      if (code.made) apps.disconnect(code.person, code.made);
      return refused("invalid_grant");
    }
    code.made = "";
    const proof = createHash("sha256")
      .update(sent.get("code_verifier") ?? "")
      .digest("base64url");
    if (
      code.until <= this.now() ||
      code.returns !== sent.get("redirect_uri") ||
      code.resource !== resource ||
      !timingSafeEqual(Buffer.from(proof), Buffer.from(code.challenge)) ||
      accounts.stamp(code.person) !== code.login
    )
      return refused("invalid_grant");
    const made = apps.connect(code.person, code.app, resource);
    if (!made) return refused("invalid_grant");
    code.made = made.id;
    return answer(made);
  }

  private async connected(ask: Ask, issuer: string) {
    const member = this.o.accounts.member(ask.session);
    if (!member || (ask.bound && member.workspace !== ask.bound))
      return go(SIGN_IN + "?next=" + encodeURIComponent(CONNECTED));
    if (member.mustChange) return go(CHANGE_PASSWORD);
    if (ask.method === "POST") {
      if (ask.origin !== issuer) return json({ error: "Forbidden" }, 403);
      this.o.apps.disconnect(
        member.id,
        (await this.form(ask))?.get("disconnect"),
      );
      return go(CONNECTED);
    }
    if (ask.method !== "GET") return json({ error: "Not allowed" }, 405);
    const all = this.o.apps.list(member.id);
    return page(
      "Connected apps",
      <>
        {all.length ? (
          <form action={CONNECTED} method="post">
            {all.map((item) => (
              <section>
                <h2>{item.app.name}</h2>
                <p>
                  {new URL(item.app.id).hostname}
                  <br />
                  Reads your projects since {when(item.at)}
                  <br />
                  Last used {when(item.used)}
                </p>
                <button type="submit" name="disconnect" value={item.id}>
                  Disconnect
                </button>
              </section>
            ))}
          </form>
        ) : (
          <p>No app reads your projects.</p>
        )}
        <p>
          <a href={"/board/p/" + member.workspace}>Back to workspace</a>
        </p>
      </>,
    );
  }
}
