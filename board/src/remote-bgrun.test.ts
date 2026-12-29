import { test, expect } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { remoteServiceResponse } from "./remote-services";
import { askRemote, connectBgrun, type RemoteBgrun } from "./remote-bgrun";

// Two isolated SDK homes stand in for two Linux accounts. Real registrations,
// processes, saved restart options, logs and history; no running board or SSH key.
test("same-name registrations in different accounts never share state or commands", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "arpeh-account-"));
  const { createBgrun } = await import(
    new URL("./src/sdk.ts", import.meta.resolve("bgrun/package.json")).href
  );
  const clients = new Map<string, RemoteBgrun>();
  const bind = (user: string, id = user, name = "web") => ({
    workspace: "demo",
    project: "p",
    host: "server",
    manager: "bgrun",
    transport: "sdk",
    label: id,
    id,
    user,
    name,
    scope: "shared",
  });
  const save = (bindings: ReturnType<typeof bind>[]) =>
    writeFileSync(
      path.join(dir, "service-bindings.json"),
      JSON.stringify(bindings),
    );
  const calls: string[] = [];
  const ask = async (route = "", key?: string) =>
    remoteServiceResponse(
      new Request("http://localhost/api/rays/demo/remote-services" + route, {
        method: key ? "POST" : "GET",
        headers: {
          origin: "http://localhost",
          ...(key ? { "x-arpeh-service": key } : {}),
        },
      }),
      true,
      dir,
      (_, user) => {
        calls.push(user);
        const client = clients.get(user);
        if (!client) throw Error("disconnected");
        return client;
      },
    );
  try {
    for (const user of ["alpha", "beta"]) {
      const cwd = path.join(dir, user);
      mkdirSync(cwd);
      writeFileSync(
        path.join(cwd, "worker.ts"),
        `console.log('online',process.env.LABEL); setInterval(()=>{},1000);`,
      );
      const b = createBgrun({ home: path.join(cwd, ".bgr") });
      clients.set(user, b);
      await b.start({
        name: "web",
        command: "bun worker.ts",
        cwd,
        group: "shared",
        env: { LABEL: user },
        detached: true,
      });
    }
    save([
      bind("alpha"),
      bind("beta"),
      bind("alpha", "missing", "missing"),
      bind("offline"),
    ]);
    const rows = (await (await ask()).json()).services;
    expect(calls.sort()).toEqual(["alpha", "beta", "offline"]);
    expect(rows.map((r: { status: string }) => r.status)).toEqual([
      "running",
      "running",
      "unknown",
      "unknown",
    ]);
    expect(rows[2].outdated).toBe(true);
    expect(rows[3].outdated).toBe(false);
    const key = rows[0].controls;
    expect((await ask("/beta/stop", key)).status).toBe(409);
    expect((await ask("/alpha/stop", key)).status).toBe(200);
    expect((await ask("/alpha/stop", key)).status).toBe(409);
    expect((await ask("/alpha/start", key)).status).toBe(200);
    expect((await ask("/alpha/restart", key)).status).toBe(200);
    const logs = (await (await ask("/alpha/logs?stream=stdout")).json()).output;
    expect(logs.match(/online alpha/g)?.length).toBe(3);
    expect(logs).not.toContain("beta");
    const history = (await (await ask("/alpha/logs?stream=history")).json())
      .output;
    expect(history).toContain("restart");
    expect(history).not.toContain("worker.ts");
    expect((await clients.get("beta")!.get("web"))?.pid).toBe(rows[1].pid);
    save([bind("beta", "alpha")]);
    expect((await ask("/alpha/stop", key)).status).toBe(409);
    for (const user of ["", "-root", "wrong account", "a/b"]) {
      save([bind(user, "app")]);
      expect((await ask()).status).toBe(503);
      await expect(connectBgrun(dir, user)).rejects.toThrow(
        "Invalid service account",
      );
    }
  } finally {
    for (const b of clients.values()) await b.stop("web").catch(() => {});
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);

test("a server that does not answer is given up and its connection ended", async () => {
  const started = Date.now();
  await expect(
    askRemote(
      [process.execPath, "-e", "setInterval(()=>{},1000)"],
      "list",
      [],
      700,
    ),
  ).rejects.toThrow("did not answer");
  expect(Date.now() - started).toBeLessThan(8000);
  const reply =
    'const q=JSON.parse(await Bun.stdin.text());console.log("Welcome");console.log("@bgrun-rpc "+JSON.stringify({ok:q.method!=="stop",value:q.args,error:"refused"}))';
  expect(
    await askRemote([process.execPath, "-e", reply], "logs", [
      "web",
      { lines: 5 },
    ]),
  ).toEqual(["web", { lines: 5 }]);
  await expect(
    askRemote([process.execPath, "-e", reply], "stop", []),
  ).rejects.toThrow("refused");
}, 20000);
