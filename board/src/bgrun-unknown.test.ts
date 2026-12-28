/** bgrun answers unknown when it cannot read the state of a service. The board must never call that stopped, crashed or an
 * outdated link. */
import { expect, test } from "bun:test";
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
  answerRequest,
  type ApprovedControl,
  type ApprovedService,
} from "./approved-services.ts";
import { managePreview } from "./local-bgrun.ts";
import type { RemoteBgrun } from "./remote-bgrun";
import { remoteServiceResponse } from "./remote-services";
import { signature, streamFile, type ServiceState } from "./services.ts";

test("an approved service is reported as unknown and not as done", async () => {
  const shop: ApprovedService = {
    name: "shop",
    group: "museum",
    status: "unknown",
    pid: 7,
    ports: [],
    startedAt: null,
    cwd: "/srv/shop",
  };
  const control: ApprovedControl = {
    list: async () => [shop],
    logs: async () => ({ stdout: "", stderr: "" }),
    restart: async () => shop,
  };
  for (const action of ["status", "restart"] as const)
    expect(
      await answerRequest(
        control,
        { action, name: "shop", expires: 0 },
        () => true,
      ),
    ).toEqual({
      ok: false,
      text: "shop: unknown. bgrun could not read its state.",
    });
});

test("a server service is unknown, not an outdated link", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "arpeh-unknown-"));
  try {
    writeFileSync(
      path.join(dir, "service-bindings.json"),
      JSON.stringify([
        {
          workspace: "demo",
          project: "p",
          host: "server",
          manager: "bgrun",
          transport: "sdk",
          label: "Shop",
          id: "shop",
          user: "alpha",
          name: "web",
          scope: "shared",
        },
      ]),
    );
    const row = {
      name: "web",
      group: "shared",
      status: "unknown",
      pid: 7,
      ports: [],
    };
    const sdk = {
      list: async () => [row],
      get: async () => row,
    } as unknown as RemoteBgrun;
    const answer = await remoteServiceResponse(
      new Request("http://localhost/api/rays/demo/remote-services", {
        headers: { origin: "http://localhost" },
      }),
      true,
      dir,
      () => sdk,
    );
    expect((await answer.json()).services[0]).toMatchObject({
      status: "unknown",
      outdated: false,
      controls: null,
      issue: "Server did not report a state.",
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a preview keeps its last known state and is not called stopped", async () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "arpeh-unknown-"))),
    dir = path.join(root, "demo"),
    name = "preview-fixture";
  mkdirSync(dir);
  try {
    const spec = {
      name,
      command: "bun app.ts",
      cwd: dir,
      env: { PORT: "45678" },
    };
    const st: ServiceState = {
      name,
      pid: process.pid,
      wanted: "up",
      status: "running",
      restarts: 0,
      startedAt: null,
      lastExit: null,
      signature: signature(spec),
      backend: "bgrun",
    };
    const row = {
      name: "demo." + name,
      group: "demo",
      status: "unknown",
      pid: process.pid,
      ports: [],
      startedAt: null,
      stdoutPath: streamFile(dir, name, "stdout"),
      stderrPath: streamFile(dir, name, "stderr"),
    };
    const sdk = {
      get: async () => row,
      stop: async () => row,
      guardStatus: async () => ({ running: true, pid: 1 }),
    } as never;
    expect(await managePreview(sdk, dir, spec, st, "sync")).toMatchObject({
      status: "running",
      pid: process.pid,
      restarts: 0,
    });
    expect(managePreview(sdk, dir, spec, st, "stop")).rejects.toThrow(
      "could not confirm",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
