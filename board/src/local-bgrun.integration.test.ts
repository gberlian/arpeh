import { test, expect } from "bun:test";
import {
  mkdtempSync,
  mkdirSync,
  realpathSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { ServiceManager, readState, portOwner, serviceLogs } from "./services";
import { serviceControl } from "./harness/service-tools";
import { previewSdk } from "./local-bgrun";
import { handleServicesApi } from "./services-api";
import { ensurePort, LOOPBACK } from "./project-port";
import { deliveryProjectFolder, projectPreviewFile } from "./delivery-projects";

const wait = async (fn: () => Promise<boolean>) => {
  for (let i = 0; i < 60; i++) {
    if (await fn()) return;
    await Bun.sleep(150);
  }
  throw Error("Timed out waiting for preview");
};
test("running preview transfers without downtime and stays stopped after the board restarts", async () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "arpeh-handoff-"))),
    ray = "sandbox",
    dir = path.join(root, ray);
  const project = deliveryProjectFolder(root, ray, crypto.randomUUID()),
    file = projectPreviewFile(project, "fixture");
  mkdirSync(path.dirname(file), { recursive: true });
  const home = path.join(root, "private"),
    b = await previewSdk(home),
    name = "preview-fixture",
    id = ray + "." + name;
  const port = ensurePort(dir),
    url = `http://${LOOPBACK}:${port}/`;
  writeFileSync(
    path.join(dir, "app.ts"),
    `console.log('out',process.env.PORT);console.error('err',process.env.PORT);Bun.serve({hostname:'${LOOPBACK}',port:Number(process.env.PORT),fetch:()=>new Response(String(process.pid))});`,
  );
  const spec = {
    name,
    command: "bun app.ts",
    cwd: dir,
    env: { PORT: String(port) },
  };
  writeFileSync(file, JSON.stringify(spec));
  const open = () =>
    new ServiceManager(root, { previewHome: home, serializedServices: true });
  let m = open();
  const state = () => readState(dir, name)!;
  const alive = () =>
    fetch(url, { signal: AbortSignal.timeout(700) })
      .then((r) => r.text())
      .then(Number)
      .catch(() => 0);
  const post = async (action: string, pid: number, owner = true) =>
    (await handleServicesApi(
      new Request(
        `http://localhost/api/rays/${ray}/services/${name}/${action}`,
        { method: "POST", headers: { "x-arpeh-preview-pid": String(pid) } },
      ),
      root,
      m,
      () => true,
      owner,
    ))!;
  try {
    await m.sync(ray);
    await wait(async () => !!(await alive()));
    const pid = state().pid!,
      listener = await alive();
    expect(listener).toBe((await portOwner(port))!);
    expect((await post("adopt", pid, false)).status).toBe(403);
    expect((await post("adopt", pid + 1)).status).toBe(400);
    expect(state().backend).toBeUndefined();
    expect(await b.get(id)).toBeNull();
    const move = async (action: string) => {
      const r = await post(action, pid);
      if (!r.ok) throw Error(await r.text());
      expect((await r.json()).pid).toBe(pid);
      expect(await alive()).toBe(listener);
    };
    await move("adopt");
    expect(await b.get(id)).toMatchObject({
      pid,
      guarded: true,
      adopted: true,
      group: ray,
    });
    await move("release");
    expect(await b.get(id)).toBeNull();
    expect(state().backend).toBeUndefined();
    await m.sync(ray);
    await move("adopt");
    m.close();
    m = open();
    await m.sync(ray);
    expect(await alive()).toBe(listener);
    expect(state().backend).toBe("bgrun");
    const restart = await m.restart(ray, name);
    expect(restart.pid).not.toBe(pid);
    await wait(async () => !!(await alive()));
    expect(await alive()).not.toBe(listener);
    for (const stream of ["stdout", "stderr"] as const)
      expect(
        serviceLogs(dir, name, stream).filter((line) =>
          line.includes(String(port)),
        ).length,
      ).toBe(2);
    const crash = await alive();
    process.kill(crash, "SIGKILL");
    await wait(async () => {
      await m.sync(ray);
      const p = await alive();
      return !!p && p !== crash && state().pid !== restart.pid;
    });
    expect(state().pid).toBe((await b.get(id))!.pid);
    expect((await post("release", pid)).status).toBe(400);
    const stop = serviceControl(root, ray, name, "stop");
    await m.sync(ray);
    expect(await stop).toContain("stopped");
    m.close();
    m = open();
    await m.sync(ray);
    await Bun.sleep(2600);
    expect(await alive()).toBe(0);
    expect(state().wanted).toBe("down");
    await m.startService(ray, name);
    await wait(async () => !!(await alive()));
    rmSync(file);
    await m.sync(ray);
    expect(await b.get(id)).toBeNull();
    expect(await alive()).toBe(0);
  } finally {
    m.close(true);
    if (await b.get(id)) {
      await b.stop(id);
      await b.release(id);
    }
    // Its guard would otherwise outlive the test.
    const part = (file: string) =>
      import(
        new URL("./src/" + file, import.meta.resolve("bgrun/package.json")).href
      );
    const { stopGuard } = await part("guard-service.ts"),
      runtime = await part("runtime-context.ts");
    await runtime.withBgrunRuntime(
      runtime.resolveBgrunRuntime({ home, db: "bgrun.sqlite" }),
      () => stopGuard(),
    );
    rmSync(root, { recursive: true, force: true });
  }
}, 35000);
