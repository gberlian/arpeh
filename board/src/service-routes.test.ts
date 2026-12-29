import { test, expect } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { remoteServiceResponse } from "./remote-services";
import { connectBgrun, type ConnectBgrun } from "./remote-bgrun";

test("a move only changes the matching registration; status, history and commands use that host, never stale controls", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "host-link-")),
    old = process.env.HOME;
  try {
    process.env.HOME = dir;
    const config = path.join(dir, ".config", "arpeh");
    mkdirSync(config, { recursive: true });
    const link = {
      host: "server",
      workspace: "shop",
      project: "stock",
      id: "one",
      user: "apps",
      name: "web",
      scope: "shared",
      manager: "bgrun",
      transport: "sdk",
      label: "One",
    };
    writeFileSync(
      path.join(dir, "service-bindings.json"),
      JSON.stringify([link, { ...link, id: "two", label: "Two" }]),
    );
    const move = {
      installation: dir,
      workspace: "shop",
      project: "stock",
      binding: "two",
      user: "apps",
      name: "web",
      group: "shared",
      destinationGroup: "shop",
      ssh: "admin@second",
    };
    const save = (...rows: object[]) =>
      writeFileSync(
        path.join(config, "service-routes.json"),
        JSON.stringify(rows),
      );
    const calls: string[] = [];
    const connect: ConnectBgrun = (_, user, host = "first") => {
      expect(user).toBe("apps");
      if (host === "offline") throw Error();
      const pid = host === "first" ? 1 : 2;
      const proc = {
        status: "running" as const,
        group: host === "first" ? "shared" : "shop",
        name: "web",
        pid,
        ports: [],
      };
      return {
        list: async () => {
          calls.push("list " + pid);
          return [proc];
        },
        get: async () => proc,
        history: async () => [{ at: "today", event: "start", pid }],
        logs: async () => ({ stdout: "pid " + pid, stderr: "" }),
        restart: async () => {
          calls.push("restart " + pid);
          return proc;
        },
        stop: async () => {
          throw Error();
        },
      };
    };
    const request = (url = "", key?: string) =>
      remoteServiceResponse(
        new Request("http://localhost/api/rays/shop/remote-services" + url, {
          method: key ? "POST" : "GET",
          headers: {
            origin: "http://localhost",
            ...(key ? { "x-arpeh-service": key } : {}),
          },
        }),
        true,
        dir,
        connect,
      );
    const list = async () => (await (await request()).json()).services;
    const before = (await list())[1].controls;
    expect(calls.splice(0)).toEqual(["list 1"]);
    save({ ...move, destinationGroup: undefined });
    expect((await list())[1]).toMatchObject({ outdated: true, controls: null });
    expect(calls.splice(0)).toEqual(["list 1", "list 2"]);
    save(move);
    const rows = await list();
    expect(JSON.stringify(rows)).not.toContain("admin@second");
    expect(rows.map((r: { pid: number }) => r.pid)).toEqual([1, 2]);
    expect(calls.splice(0)).toEqual(["list 1", "list 2"]);
    expect(
      (await (await request("/two/logs?stream=history")).json()).output,
    ).toContain("PID 2");
    expect(
      (await (await request("/two/logs?stream=stdout")).json()).output,
    ).toBe("pid 2");
    expect((await request("/two/restart", before)).status).toBe(409);
    expect((await request("/two/restart", rows[1].controls)).status).toBe(200);
    expect(calls.splice(0)).toEqual(["restart 2"]);
    save({ ...move, ssh: "offline" });
    expect((await list())[1]).toMatchObject({
      status: "unknown",
      outdated: false,
      controls: null,
    });
    expect((await request("/two/restart", rows[1].controls)).status).toBe(409);
    for (const change of [
      { ssh: "-bad" },
      { group: "other" },
      { destinationGroup: "other" },
      { name: "different" },
    ]) {
      save({ ...move, ...change });
      expect((await request()).status).toBe(503);
    }
    save(move, move);
    expect((await request()).status).toBe(503);
    await expect(connectBgrun(dir, "apps", "-bad")).rejects.toThrow(
      "Invalid server",
    );
  } finally {
    if (old === undefined) delete process.env.HOME;
    else process.env.HOME = old;
    rmSync(dir, { recursive: true, force: true });
  }
});
