import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import puppeteer from "puppeteer-core";
import { injectTheme, readThemes } from "./themes.ts";
import { projectPage } from "./projects-page.ts";
import { injectSidebar } from "./personal-sidebar.ts";
import { buildBoardClients } from "./client-entry.ts";
import type { RemoteBgrun, RegisteredProcess } from "./remote-bgrun";
import { remoteServiceResponse, serviceBindings } from "./remote-services.ts";
import { forwardedPort } from "./services-tab.ts";
import { publishedServices } from "./published-services.ts";
import { withTeam } from "./shared-chat-fixture.ts";

// Render the checkout client against the running board's read-only shell. The test bridge and both
// log sources are ephemeral; the optional live smoke test reads the owner's two bindings without mutations.
let origin = "http://127.0.0.1:" + (process.env.APETOWN_BOARD_PORT || "5197");
const smoke = process.env.SERVICE_SMOKE_DIR;
const chrome =
  process.env.HARNESS_CHROME ||
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
async function onThrowaway(run: (project: string) => Promise<void>) {
  const before = origin;
  try {
    await withTeam(async ({ owner, project }) => {
      origin = owner;
      await run(project);
    });
  } finally {
    origin = before;
  }
}
async function check(
  ray: string,
  project: string,
  dir: string,
  fixture: boolean,
  managed = false,
) {
  const name = "preview-catchup-f1bc3357cb07578d";
  const local = {
    name,
    label: "catchup",
    directory: `/chats/${project}/checkout`,
    address: "http://127.0.0.1:42745/",
    pid: 111,
    status: "running",
    managed: true,
    separateLogs: true,
  };
  const forward = {
    ...local,
    name: "preview-live-app-link",
    label: "live-app-link",
    address: "http://127.0.0.1:41208/",
    pid: 112,
    forward: 42745,
  };
  const other = {
    ...forward,
    name: "preview-other",
    label: "other-app",
    address: "http://127.0.0.1:41209/",
    pid: 113,
    forward: 3010,
  };
  const publicApp = {
    project,
    site: "demo.arpeh.xyz",
    url: "https://demo.arpeh.xyz/",
    status: "running",
    http: 200,
    issue: null,
    commit: "c4def7d" + "0".repeat(33),
    publishedAt: "2026-12-22T09:18:41Z",
    version: "current",
    behindBy: null,
    checkedAt: new Date().toISOString(),
  };
  let reads = 0,
    disconnected = false,
    localLogs = 0;
  const calls: string[] = [];
  let group = "runtime";
  const proc: RegisteredProcess = {
    name,
    group,
    pid: 333,
    status: "running",
    ports: [42745],
  };
  function change(s: string, action: string) {
    expect(s).toBe(name);
    calls.push(action);
    proc.status = action === "stop" ? "stopped" : "running";
    proc.pid = action === "stop" ? null : 444;
    return { ...proc };
  }
  const sdk: RemoteBgrun = {
    async list() {
      if (disconnected) throw Error("private");
      return [
        { ...proc, group },
        { ...proc, name: "not-authorized" },
      ];
    },
    async get(n) {
      return n === name ? { ...proc, group } : null;
    },
    async logs(n) {
      expect(n).toBe(name);
      return { stdout: "SDK output\nToken=private", stderr: "SDK errors" };
    },
    async history() {
      return [{ at: "2026-12-22", event: "guard_restart", pid: 333 }];
    },
    async stop(n) {
      return change(n, "stop");
    },
    async restart(n) {
      return change(n, proc.status === "stopped" ? "start" : "restart");
    },
  };
  const bridge = fixture
    ? Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        fetch(req) {
          const u = new URL(req.url);
          if (disconnected) return new Response("", { status: 503 });
          if (u.pathname === "/api/board/shared/services")
            return Response.json({
              projects: [
                {
                  ray: "runtime",
                  services: [{ ...local, directory: "/server", pid: 222 }],
                },
              ],
            });
          if (u.pathname === "/api/rays/runtime/services/" + name + "/logs")
            return Response.json({
              output: `Server ${u.searchParams.get("stream")} ${++reads}\nAPI_KEY=private`,
            });
          return new Response("", { status: 404 });
        },
      })
    : null;
  if (bridge) {
    writeFileSync(
      path.join(dir, "remote-boards.json"),
      JSON.stringify([{ name: "server", url: bridge.url.origin }]),
    );
    writeFileSync(
      path.join(dir, "service-bindings.json"),
      JSON.stringify([
        ...(managed
          ? [
              {
                workspace: ray,
                project,
                id: "ssh",
                label: "SDK app",
                host: "server",
                scope: "runtime",
                manager: "bgrun",
                transport: "sdk",
                user: "apps",
                name,
              },
            ]
          : []),
        {
          workspace: ray,
          project,
          id: "live",
          label: "catchup",
          host: "server",
          scope: "runtime",
          manager: "arpeh",
          name,
          site: "https://example.org",
        },
      ]),
    );
  }
  const assets = await buildBoardClients();
  const browser = await puppeteer.launch({
    executablePath: chrome,
    headless: true,
    args: ["--no-sandbox"],
  });
  try {
    const page = await browser.newPage();
    const html = injectSidebar(
      injectTheme(projectPage(ray, "test"), readThemes(dir), true, false, ray),
      { guest: false, name: "Tester", workspace: null },
    );
    page.setDefaultTimeout(fixture ? 8500 : 20000);
    await page.setViewport({ width: 1920, height: 880 });
    const errors: string[] = [];
    page.on("dialog", (d) => void d.accept());
    // A project's own Result page runs in a frame; its errors are not the board's.
    page.on("pageerror", (e) => {
      if (!String((e as Error).stack).includes("/preview/.apetown/"))
        errors.push(String(e).slice(0, 120));
    });
    await page.setRequestInterception(true);
    page.on("request", async (r) => {
      try {
        const u = new URL(r.url());
        if (
          u.origin !== origin ||
          (r.method() !== "GET" &&
            !(
              managed &&
              r.method() === "POST" &&
              u.pathname.startsWith(`/api/rays/${ray}/remote-services/ssh/`)
            ))
        )
          return await r.abort();
        const p = u.pathname;
        if (p === "/board/p/" + ray)
          return await r.respond({ contentType: "text/html", body: html });
        const bundle = assets.get(p);
        if (bundle)
          return await r.respond({
            contentType: "text/javascript",
            body: await bundle.text(),
          });
        if (p === "/api/board/shared/services") {
          const data = fixture
            ? {
                projects: [{ ray, services: [local, forward, other] }],
                published: [publicApp],
              }
            : await fetch(u).then((r) => r.json());
          if (!fixture)
            data.published = await publishedServices(
              process.env.PUBLISHED_SMOKE_ROOT || "/nowhere",
              ray,
            );
          if (!fixture)
            for (const g of data.projects)
              for (const s of g.services) s.forward = forwardedPort(s.command);
          return await r.respond({
            contentType: "application/json",
            body: JSON.stringify({ ...data, localHost: "Mac" }),
          });
        }
        if (p.startsWith(`/api/rays/${ray}/remote-services`)) {
          const res = await remoteServiceResponse(
            new Request(u, { method: r.method(), headers: r.headers() }),
            true,
            dir,
            managed ? () => sdk : undefined,
          );
          return await r.respond({
            status: res.status,
            contentType: "application/json",
            body: await res.text(),
          });
        }
        if (p.includes("/services/") && p.endsWith("/logs")) {
          localLogs++;
          if (fixture)
            return await r.respond({
              contentType: "application/json",
              body: JSON.stringify({ output: "Mac output" }),
            });
        }
        await r.continue();
      } catch {
        await r.abort().catch(() => {});
      }
    });
    const row = (host: string) =>
      '#project-details .host-service[data-host="' + host + '"]';
    const log = "[data-service-log]";
    const wait = (s: string, part: string) =>
      page.waitForFunction(
        (sel, text) => document.querySelector(sel)?.textContent?.includes(text),
        {},
        s,
        part,
      );
    await page.goto(`${origin}/board/p/${ray}?project=${project}`, {
      waitUntil: "domcontentloaded",
    });
    await page.locator(".page-tools:not([open]) > summary").click();
    await page.waitForSelector("[data-open-list=services]", {
      visible: true,
    });
    await page.click("[data-open-list=services]");
    if (!fixture && ray === "gamedev") {
      await wait(row("public"), "Live").catch(async (error) => {
        console.log(await page.$eval("#project-details", (x) => x.textContent));
        throw error;
      });
      await wait(row("local"), "Local Mac preview · for development");
      const live = await page.$$eval("#project-details .host-service", (xs) =>
        xs.map((x) => x.textContent!),
      );
      console.log(ray, live);
      expect(live[0]).toMatch(/^scrapjaw.arpeh.xyz.*Public · live/);
      expect(live[0]).toContain("HTTP 200");
      if (process.env.SERVICE_SHOT)
        await page.screenshot({
          path: `${process.env.SERVICE_SHOT}/gamedev.png`,
        });
      expect(errors).toEqual([]);
      return;
    }
    await wait(row("server"), "Server · live");
    if (fixture) await wait(row("local"), "Mac preview");
    if (!fixture && ray === "infra") {
      const target = row("server");
      await wait(target, "Manage");
      expect(await page.$eval(target, (x) => x.textContent)).toContain(
        "claude-relay",
      );
      if (process.env.SERVICE_SHOT)
        await (await page.waitForSelector("#project-details"))!.screenshot({
          path: `${process.env.SERVICE_SHOT}/infra.png`,
        });
      await page.click(target + " button");
      await page.click("[data-log-stream=history]");
      await wait(log, "PID");
      expect(
        await page.$eval(".service-detail", (x) => x.textContent),
      ).toContain("arpeh/nevacloud-dec11/claude-relay");
      if (process.env.SERVICE_SHOT)
        await (await page.waitForSelector(".service-detail"))!.screenshot({
          path: `${process.env.SERVICE_SHOT}/events.png`,
        });
      expect(errors).toEqual([]);
      return;
    }
    if (managed) {
      const url = origin + `/api/rays/${ray}/remote-services`;
      const api = (
        route: string,
        owner: boolean,
        method = "GET",
        headers = {},
      ) =>
        remoteServiceResponse(
          new Request(url + route, { method, headers }),
          owner,
          dir,
          () => sdk,
        );
      const headers = { origin, "x-arpeh-service": "apps/runtime/" + name };
      for (const route of [
        "",
        "/ssh/logs?stream=stdout",
        "/ssh/stop",
        "/ssh/restart",
        "/ssh/start",
      ]) {
        expect(
          (
            await api(
              route,
              false,
              route && !route.includes("logs") ? "POST" : "GET",
              headers,
            )
          ).status,
        ).toBe(403);
      }
      expect(
        (
          await api("/ssh/stop", true, "POST", {
            ...headers,
            origin: "https://elsewhere.org",
          })
        ).status,
      ).toBe(403);
      expect((await api("/ssh/stop", true, "POST", {})).status).toBe(403);
      expect((await api("/ssh/stop", true, "POST", { origin })).status).toBe(
        409,
      );
      expect((await api("/live/stop", true, "POST", headers)).status).toBe(405);
      expect(
        (await api("/not-authorized/start", true, "POST", headers)).status,
      ).toBe(404);
      expect(await (await api("", true)).text()).not.toContain(
        "not-authorized",
      );
      const target = row("server");
      await wait(target, "PID 333");
      expect(
        await page.$$eval(target + " button", (buttons) =>
          buttons.map((b) => b.textContent),
        ),
      ).toEqual(["Manage", "Logs"]);
      // A status check that ends while the button is held must not lose the click.
      await page.waitForSelector("[data-services-refresh]:enabled");
      const held = (await (await page.$(target + " button"))!.boundingBox())!;
      await page.mouse.move(held.x + held.width / 2, held.y + held.height / 2);
      await page.mouse.down();
      const checked = page.waitForResponse((r) =>
        r.url().endsWith("/remote-services"),
      );
      await page.$eval("[data-services-refresh]", (b) =>
        (b as HTMLElement).click(),
      );
      await checked;
      await Bun.sleep(400);
      await page.mouse.up();
      await wait(log, "SDK output");
      expect(await page.$eval(log, (x) => x.textContent)).not.toContain(
        "private",
      );
      await page.click("[data-log-stream=stderr]");
      await wait(log, "SDK errors");
      await page.click("[data-log-stream=history]");
      await wait(log, "guard_restart");
      const click = async (action: string, word: string) => {
        const selector = `[data-remote-action=${action}]`;
        await page.waitForSelector(selector + ":enabled", { visible: true });
        await page.click(selector);
        await wait("#svc-out", word);
      };
      await click("restart", "Restarted");
      await click("stop", "Stopped");
      await click("start", "Running");
      expect(calls).toEqual(["restart", "stop", "start"]);
      expect(localLogs).toBe(0);
      if (process.env.SERVICE_SHOT)
        await (await page.waitForSelector(".service-detail"))!.screenshot({
          path: `${process.env.SERVICE_SHOT}/controls.png`,
        });
      group = "wrong";
      expect((await api("/ssh/stop", true, "POST", headers)).status).toBe(409);
      expect((await api("/ssh/logs?stream=stdout", true)).status).toBe(409);
      expect(calls).toHaveLength(3);
      await page.keyboard.press("Escape");
      const refresh = async () => {
        await page.waitForSelector("[data-services-refresh]:enabled");
        await page.click("[data-services-refresh]");
      };
      await refresh();
      await wait(target, "Outdated link");
      expect(await page.$eval(target, (x) => !!x.querySelector("button"))).toBe(
        false,
      );
      if (process.env.SERVICE_SHOT)
        await (await page.waitForSelector("#project-details"))!.screenshot({
          path: `${process.env.SERVICE_SHOT}/outdated.png`,
        });
      disconnected = true;
      await refresh();
      await wait(target, "Unknown");
      await wait(target, "SSH");
      expect(await page.$eval(target, (x) => x.textContent)).not.toContain(
        "Outdated",
      );
      expect(errors).toEqual([]);
      return;
    }
    if (fixture) {
      await wait(row("local"), "PID 111");
      await wait(row("server"), "PID 222");
      for (const host of ["server", "local"]) await wait(row(host), "42745");
      expect(
        await page.$$eval("#project-details .host-service", (xs) => xs.length),
      ).toBe(4);
      // The forward to this app is the server row's private link; one to an app without a row says where it leads.
      expect(
        await page.$$eval(row("server") + " a", (xs) =>
          xs
            .filter((x) => x.textContent === "Private link")
            .map((x) => x.getAttribute("href")),
        ),
      ).toEqual(["http://127.0.0.1:41208/"]);
      const rows = await page.$$eval("#project-details .host-service", (xs) =>
        xs.map((x) => x.textContent!),
      );
      // The public version leads; the local one is named as a development preview below it.
      expect(rows[0]).toMatch(
        /^demo.arpeh.xyz.*Public · live.*HTTP 200 · Version c4def7d.*Live$/,
      );
      expect(
        await page.$eval(row("public") + " a", (a) => a.getAttribute("href")),
      ).toBe("https://demo.arpeh.xyz/");
      expect(
        rows.findIndex((x) =>
          x.includes("Local Mac preview · for development"),
        ),
      ).toBeGreaterThan(rows.findIndex((x) => x.includes("Server · live")));
      expect(rows.some((x) => x.includes("live-app-link"))).toBe(false);
      expect(rows.find((x) => x.includes("other-app"))).toMatch(
        /Private link to server.*Server port 3010.*Connected/,
      );
      expect(rows.filter((x) => x.includes("Mac preview"))).toHaveLength(1);
      await page.click(row("local") + " button");
      await wait(log, "Mac output");
      await wait(".service-detail h2", "Mac preview");
      await page.keyboard.press("Escape");
    } else {
      console.log(
        ray,
        await page.$$eval("#project-details .host-service", (xs) =>
          xs.map((x) => x.textContent),
        ),
      );
      expect(await page.$eval(row("server"), (x) => x.textContent)).toContain(
        "Running",
      );
      if (ray === "youtube2")
        expect(
          await page.$$eval(
            "#project-details .host-service[data-host=local]",
            (xs) => xs.length,
          ),
        ).toBe(0);
      if (ray === "youtube2")
        expect(
          await page.$eval(row("server") + " a", (a) => a.getAttribute("href")),
        ).toBe("https://youtube2.xyz");
      const readOnly =
        serviceBindings(ray, project, dir)[0]!.manager === "legacy";
      expect(
        await page.$eval(row("server"), (x) => !x.querySelector("button")),
      ).toBe(readOnly);
      await wait(row("server"), readOnly ? "Read only" : "Manage");
      if (process.env.SERVICE_SHOT)
        await (await page.waitForSelector("#project-details"))!.screenshot({
          path: `${process.env.SERVICE_SHOT}/${ray}.png`,
        });
    }
    if (!fixture) {
      expect(errors).toEqual([]);
      return;
    }
    const count = localLogs;
    await page.click(row("server") + " button");
    await wait(".service-detail h2", "Server · live");
    expect(await page.$("#svc-restart")).toBeNull();
    for (const stream of ["stdout", "stderr"]) {
      await page.click(`[data-log-stream=${stream}]`);
      await wait(log, "Server " + stream);
      expect(await page.$eval(log, (x) => x.textContent)).not.toContain(
        "private",
      );
    }
    const before = reads;
    await page.click("[data-log-refresh]");
    await wait(log, `Server stderr ${before + 1}`);
    disconnected = true;
    await page.click("[data-log-refresh]");
    await wait(log, "Server logs unavailable");
    await wait("[data-service-state]", "Unknown");
    await page.keyboard.press("Escape");
    await page.click("[data-services-refresh]");
    await wait(row("server"), "Unknown");
    await wait(row("local"), "Running");
    expect(localLogs).toBe(count);
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
    bridge?.stop(true);
  }
}

test("Mac preview and live server have separate logs even at one name and port", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "services-ui-"));
  try {
    await onThrowaway((project) => check("team", project, dir, true));
    console.log(
      "Same name and port: Mac PID 111, server PID 222. Logs and refresh stay on the selected host. Bridge down → Unknown, never Mac logs.",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 60000);
if (process.env.SDK_SMOKE_DIR)
  test("live SDK reads without mutations", async () => {
    await check(
      "infra",
      "e5f6fe5e-f87b-4b91-b4a5-f4c01c195a19",
      process.env.SDK_SMOKE_DIR!,
      false,
    );
  }, 45000);
if (process.env.PUBLISHED_SMOKE_ROOT)
  test("live published app reads", async () => {
    await check(
      "gamedev",
      "297c36d9-78ea-4ad0-9d69-643867fd665a",
      "/nowhere",
      false,
    );
  }, 45000);
if (smoke)
  test("live service reads", async () => {
    await check(
      "youtube2",
      "029f19af-40e5-4469-8362-350da6a86fc8",
      smoke,
      false,
    );
    await check(
      "vpn-service-1",
      "50c5dee6-4f39-4d89-a404-bd1666bcc781",
      smoke,
      false,
    );
  }, 45000);

test("owner controls only linked remote bgrun services", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "services-sdk-ui-"));
  try {
    await onThrowaway((project) => check("team", project, dir, true, true));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 60000);
