import { expect, test } from "bun:test";
import { BgrunBackend, pickBackend, type BgrunLike, type BgrunProc } from "./service-backend";

function fake() {
  const procs = new Map<string, BgrunProc>(), calls: any[] = []; let pid = 100;
  const b: BgrunLike = {
    async start(o) { calls.push(o); const p = { name: o.name, status: "running" as const, pid: ++pid, ports: o.env?.PORT ? [Number(o.env.PORT)] : [] }; procs.set(o.name, p); return p; },
    async restart(n) { const p = { ...procs.get(n)!, pid: ++pid }; procs.set(n, p); return p; },
    async stop(n) { const p = { ...procs.get(n)!, status: "stopped" as const, pid: null }; procs.set(n, p); return p; },
    async list() { return [...procs.values()]; },
    async logs() { return { stdout: "a\nb\n", stderr: "e\n" }; },
  };
  return { b, calls };
}

test("services run through the bgrun backend with ownership by project", async () => {
  const { b, calls } = fake(), be = new BgrunBackend(b);
  const r = await be.start("p1", { name: "web", command: "bun x" }, { cwd: "/tmp", port: 4100, stdout: "/o", stderr: "/e" });
  expect(r).toEqual({ name: "web", running: true, pid: 101, port: 4100 });
  expect(calls[0]).toMatchObject({name:"p1.web",group:"p1",detached:true,env:{PORT:"4100"}});
  await be.start("p2", { name: "web", command: "bun y" }, { cwd: "/tmp", port: null, stdout: "/o", stderr: "/e" });
  expect((await be.list("p1")).map(x => x.name)).toEqual(["web"]);
  expect((await be.restart("p1", "web")).pid).toBe(103);
  expect((await be.stop("p1", "web")).running).toBe(false);
  expect(await be.logs("p1", "web", "stdout")).toEqual(["a", "b"]);
});

test("a service stays on the current manager unless chosen for bgrun", () => {
  const m: any = { kind: "manager" }, g: any = { kind: "bgrun" };
  expect(pickBackend({}, "p", "s", { manager: m, bgrun: g })).toBe(m);
  expect(pickBackend({ "p/s": "bgrun" }, "p", "s", { manager: m, bgrun: g })).toBe(g);
  expect(pickBackend({ "p/s": "bgrun" }, "p", "s", { manager: m })).toBe(m);
});
