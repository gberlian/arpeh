import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  Client,
  StreamableHTTPClientTransport,
  discoverAuthorizationServerMetadata,
  exchangeAuthorization,
  startAuthorization,
} from "@modelcontextprotocol/client";
import { withTeam } from "./shared-chat-fixture.ts";

const APP = "https://lamp.example/arpeh.json";
/** Only the app's own web address is a stand-in; the board, its sign-in and the MCP client are real. */
const FAKE = `
import https from 'node:https';
import { EventEmitter } from 'node:events';
const real = https.request;
https.request = (options, answer) => {
  if (options?.hostname !== 'lamp.example') return real(options, answer);
  const request = new EventEmitter();
  request.end = () => queueMicrotask(() => {
    const response = new EventEmitter();
    response.statusCode = 200;
    response.destroy = () => {};
    answer(response);
    response.emit('data', Buffer.from(JSON.stringify({
      client_id: '${APP}',
      client_name: 'Lamp Talk',
      redirect_uris: ['https://lamp.example/callback', 'http://127.0.0.1/callback'],
      grant_types: ['authorization_code', 'refresh_token'],
      token_endpoint_auth_method: 'none',
    })));
    response.emit('end');
  });
  return request;
};
`;

test("a person signs in, connects an app, reads through it and disconnects it", async () => {
  await withTeam(
    async ({ ann, browser, origin, owner, dir, loginAs }) => {
      const port = JSON.parse(
        readFileSync(path.join(dir, "data", "settings.json"), "utf8"),
      ).publicBoard.port;
      const ask = (token = "") =>
        (async (input: string | URL | Request, init?: RequestInit) => {
          const sent = new Request(input as string, init),
            u = new URL(sent.url),
            headers = new Headers(sent.headers);
          headers.set("host", u.host);
          headers.set("x-forwarded-proto", "https");
          if (token) headers.set("authorization", "Bearer " + token);
          return fetch("http://127.0.0.1:" + port + u.pathname + u.search, {
            method: sent.method,
            headers,
            redirect: "manual",
            body: sent.method === "POST" ? await sent.arrayBuffer() : undefined,
          });
        }) as typeof fetch;
      let landed: URL | undefined;
      const callback = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        fetch(request) {
          const u = new URL(request.url);
          if (u.pathname === "/callback") landed = u;
          return new Response("Connected");
        },
      });
      try {
        expect((await fetch(owner + "/board/p/other")).status).toBe(200);
        const metadata = (await discoverAuthorizationServerMetadata(origin, {
          fetchFn: ask(),
        }))!;
        const begin = (redirectUrl: string) =>
          startAuthorization(origin, {
            metadata,
            clientInformation: { client_id: APP },
            redirectUrl,
            scope: "projects:read",
            state: "state-1",
            resource: new URL(origin + "/mcp"),
          });
        const page = await browser.newPage(),
          errors: string[] = [];
        page.on("pageerror", (error) => errors.push(String(error)));
        page.setDefaultTimeout(20_000);
        const press = (selector: string) =>
          Promise.all([page.waitForNavigation(), page.click(selector)]);
        const shots = process.env.APPS_SHOTS;
        const look = async (name: string) => {
          for (const [size, width, height] of [
            ["wide", 1440, 900],
            ["phone", 390, 844],
          ] as const) {
            await page.setViewport({ width, height });
            expect(
              await page.evaluate(
                "document.documentElement.scrollWidth - innerWidth",
              ),
            ).toBeLessThanOrEqual(0);
            if (!shots) continue;
            mkdirSync(shots, { recursive: true });
            await page.screenshot({
              path: `${shots}/${name}-${size}.png`,
              fullPage: true,
            });
          }
          await page.setViewport({ width: 1440, height: 900 });
        };
        // Not signed in yet: the usual sign-in comes first and leads back to the question.
        loginAs({ ...ann, cookie: "" });
        const web = await begin("https://lamp.example/callback");
        await page.goto(web.authorizationUrl.href);
        expect(new URL(page.url()).pathname).toBe("/sign-in");
        await page.type("[name=username]", "ann");
        await page.type("[name=password]", "strong-fixture-password");
        await press("button[type=submit]");
        expect(await page.$eval("h1", (h) => h.textContent)).toBe(
          "Connect Lamp Talk?",
        );
        await look("approve");

        const back = "http://127.0.0.1:" + callback.port + "/callback",
          flow = await begin(back);
        await page.goto(flow.authorizationUrl.href);
        expect(await page.$eval("main", (m) => m.textContent)).toContain(
          "Any program on this device",
        );
        await look("approve-device");
        await press("button[value=allow]");
        expect(landed?.searchParams.get("state")).toBe("state-1");
        const keys = await exchangeAuthorization(origin, {
          metadata,
          clientInformation: { client_id: APP },
          authorizationCode: landed!.searchParams.get("code")!,
          iss: landed!.searchParams.get("iss")!,
          codeVerifier: flow.codeVerifier,
          redirectUri: back,
          resource: new URL(origin + "/mcp"),
          fetchFn: ask(),
        });
        const app = new Client(
          { name: "lamp", version: "1" },
          { versionNegotiation: { mode: { pin: "2026-07-28" } } },
        );
        await app.connect(
          new StreamableHTTPClientTransport(new URL(origin + "/mcp"), {
            fetch: ask(keys.access_token),
          }),
        );
        const read = await app.callTool({
          name: "list_projects",
          arguments: {},
        });
        expect(JSON.stringify(read)).toContain("Demo");
        expect(JSON.stringify(read)).not.toContain("other");
        const refused = await app.callTool({
          name: "list_projects",
          arguments: { workspace: "other" },
        });
        expect(refused.isError).toBe(true);
        // The key opens nothing else of the board.
        for (const route of [
          "/api/rays/team/feed",
          "/board/p/team",
          "/api/personal",
        ])
          expect(
            (await ask(keys.access_token)(origin + route)).status,
          ).not.toBe(200);

        await page.goto(origin + "/board/p/team");
        await page.waitForSelector("#personal-sidebar-toggle", {
          visible: true,
        });
        await page.click("#personal-sidebar-toggle");
        await page.waitForSelector(
          '#personal-sidebar a[href="/account/apps"]',
          {
            visible: true,
          },
        );
        if (shots)
          await page.screenshot({ path: shots + "/your-space-wide.png" });
        await press('#personal-sidebar a[href="/account/apps"]');
        expect(await page.$eval("main", (m) => m.textContent)).toContain(
          "Lamp Talk",
        );
        await look("apps");
        await press("button[name=disconnect]");
        expect(await page.$eval("main", (m) => m.textContent)).toContain(
          "No app reads your projects.",
        );
        await look("apps-none");
        await expect(
          app.callTool({ name: "list_projects", arguments: {} }),
        ).rejects.toThrow();
        const after = await ask(keys.access_token)(origin + "/mcp", {
          method: "POST",
        });
        expect(after.status).toBe(401);
        expect(errors).toEqual([]);
      } finally {
        callback.stop(true);
      }
    },
    {
      prepare: (dir) => {
        const fake = path.join(dir, "fake-app.ts"),
          other = path.join(dir, "workspaces", "other", ".board");
        writeFileSync(fake, FAKE);
        mkdirSync(other, { recursive: true });
        writeFileSync(path.join(other, "..", "GOALS.md"), "# Other");
        return { BUN_OPTIONS: "--preload=" + fake };
      },
    },
  );
}, 120_000);
