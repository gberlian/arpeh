/** Exercise bgrun's real descendant cleanup. Merely closing one ServiceManager and opening another misses it. */
import { retireLegacyBoard } from "../../scripts/rollout/preview-handoff.ts";
import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  deliveryProjectFolder,
  projectPreviewFile,
} from "./delivery-projects.ts";
import { LOOPBACK } from "./project-port.ts";
import {
  endService,
  readState,
  serviceAlive,
  serviceLogs,
} from "./services.ts";

test.skipIf(process.platform !== "darwin")(
  "the first upgrade refuses a mismatched listener before sending any token or shutdown",
  async () => {
    const requests: string[] = [];
    const app = Bun.serve({
      hostname: LOOPBACK,
      port: 0,
      fetch(r) {
        requests.push(
          r.method +
            " " +
            new URL(r.url).pathname +
            (r.headers.has("authorization") ? " with token" : ""),
        );
        return Response.json({ ok: true });
      },
    });
    try {
      await expect(
        retireLegacyBoard(
          { port: app.port!, token: randomUUID() },
          process.ppid,
        ),
      ).rejects.toThrow("owns this port");
      expect(requests).toEqual(["GET /health"]);
    } finally {
      app.stop(true);
    }
  },
);

const freePort = () => {
  const listener = Bun.listen({
    hostname: LOOPBACK,
    port: 0,
    socket: { data() {} },
  });
  const port = listener.port;
  listener.stop(true);
  return port;
};
async function until(label: string, check: () => Promise<boolean>) {
  for (let i = 0; i < 150; i++) {
    if (await check()) return;
    await Bun.sleep(100);
  }
  throw Error("Not ready: " + label);
}

test.skipIf(process.platform !== "darwin")(
  "Mac previews keep their PIDs, in-memory edits and HTTP addresses during a real bgrun board restart",
  async () => {
    const dir = realpathSync(
        mkdtempSync(path.join(tmpdir(), "preview-restart-")),
      ),
      home = path.join(dir, "private"),
      root = path.join(dir, "workspaces"),
      ray = "garden",
      workspace = path.join(root, ray),
      data = path.join(dir, "data"),
      port = freePort(),
      token = randomUUID();
    for (const folder of [home, workspace, data, path.join(dir, "code")])
      mkdirSync(folder, { recursive: true });
    const { createBgrun } = await import("bgrun");
    const b = createBgrun({ home, db: path.join(home, "board.sqlite") });
    const project = deliveryProjectFolder(root, ray, randomUUID());
    const base = `http://${LOOPBACK}:${port}`;
    const fetchText = async (url: string) => {
      try {
        const r = await fetch(url, {
          signal: AbortSignal.timeout(1500),
          keepalive: false,
        });
        return r.ok ? await r.text() : "";
      } catch {
        return "";
      }
    };
    const previews = ["one", "two", "three"].map((key, i) => {
      const name = "preview-" + key,
        port = freePort(),
        file = projectPreviewFile(project, key);
      mkdirSync(path.dirname(file), { recursive: true });
      // After exec the shell is gone. Without exec the listener and shell have different process numbers.
      writeFileSync(
        file,
        JSON.stringify({
          name,
          command:
            (i === 0 ? "exec " : "") + '"' + process.execPath + '" app.ts',
          cwd: workspace,
          env: { PORT: String(port) },
        }),
      );
      return {
        name,
        url: `http://${LOOPBACK}:${port}/`,
        state: () => readState(workspace, name),
      };
    });
    writeFileSync(path.join(workspace, "GOALS.md"), "# Garden");
    writeFileSync(
      path.join(workspace, "app.ts"),
      `let draft=''; Bun.serve({hostname:'${LOOPBACK}',port:Number(process.env.PORT),async fetch(r){if(r.method==='POST')draft=await r.text();if(r.url.endsWith('/log'))console.log('after restart '+draft);return new Response(process.pid+':'+draft)}})`,
    );
    writeFileSync(
      path.join(data, "settings.json"),
      JSON.stringify({
        root,
        codeRoot: path.join(dir, "code"),
        port,
        sharePort: freePort(),
        token,
        runtime: process.execPath,
        runtimeArgs: [],
        ownsRoot: true,
        agent: "claude-code",
        scheduledChecks: false,
      }),
    );
    const name = "test-board";
    const boardUp = async () => !!(await fetchText(base + "/health"));
    let sampling = true,
      monitor: Promise<void> | undefined;
    try {
      const first = await b.start({
        name,
        argv: [process.execPath, path.join(import.meta.dir, "server.ts")],
        cwd: dir,
        config: "",
        env: { HOME: dir, NODE_ENV: "test", APETOWN_HOME: data },
        detached: true,
      });
      await until("board", boardUp);
      const before = await Promise.all(
        previews.map(async (p) => {
          await until(p.name, async () => !!(await fetchText(p.url)));
          const draft = randomUUID();
          const body = await (
            await fetch(p.url, { method: "POST", body: draft })
          ).text();
          expect(body).toEndWith(":" + draft);
          const st = p.state()!;
          expect(st.pid).toBeGreaterThan(1);
          expect(st.birth).toBeTruthy();
          return { body, st, draft };
        }),
      );
      const lost = new Set<string>();
      let samples = 0;
      const sample = async () => {
        await Promise.all(
          previews.map(async (p, i) => {
            if ((await fetchText(p.url)) !== before[i]!.body) lost.add(p.name);
          }),
        );
        samples++;
      };
      monitor = (async () => {
        while (sampling) {
          await sample();
          await Bun.sleep(60);
        }
      })();
      await retireLegacyBoard({ port, token }, first.pid!);
      expect((await b.get(name))!.pid).toBe(first.pid);
      const second = await b.restart(name);
      expect(second.pid).not.toBe(first.pid);
      await until("restarted board", boardUp);
      await until("reconnected services", async () => {
        const raw = await fetchText(base + "/api/rays/" + ray + "/services");
        if (!raw) return false;
        const rows = JSON.parse(raw).services as {
          name: string;
          pid: number;
          listening: boolean;
        }[];
        return (
          rows.length === previews.length && rows.every((s) => s.listening)
        );
      });
      await sample();
      sampling = false;
      await monitor;
      console.log(
        "board",
        first.pid,
        "→",
        second.pid,
        "previews",
        before.map((x) => x.st.pid),
        "→",
        previews.map((x) => x.state()?.pid),
        "HTTP rounds",
        samples,
        "interruptions",
        Array.from(lost),
      );
      expect(samples).toBeGreaterThan(1);
      expect([...lost]).toEqual([]);
      for (const [i, p] of previews.entries()) {
        const old = before[i]!;
        expect(p.state()).toEqual(old.st);
        expect(serviceAlive(old.st)).toBeTrue();
        expect(await fetchText(p.url + "log")).toBe(old.body);
        await until("continued logging", async () =>
          serviceLogs(workspace, p.name, "stdout").some((l) =>
            l.includes("after restart " + old.draft),
          ),
        );
      }
    } finally {
      sampling = false;
      await monitor;
      if (await b.get(name)) await b.remove(name);
      for (const p of previews) endService(p.state());
      await until("preview cleanup", async () =>
        previews.every((p) => !serviceAlive(p.state())),
      );
      rmSync(dir, { recursive: true, force: true });
    }
  },
  60000,
);
