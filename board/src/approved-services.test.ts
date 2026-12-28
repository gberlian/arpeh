import { handleServicesApi } from "./services-api.ts";
import { projectServices } from "./services-tab.ts";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  askBoard,
  passOnRequests,
  serviceCommand,
  setApprovedControl,
  type ApprovedControl,
  type ApprovedService,
} from "./approved-services.ts";

let workspace: string,
  restarted: string[],
  loop: ReturnType<typeof setInterval>;
const service = (name: string, group: string): ApprovedService => ({
  name,
  group,
  status: "running",
  pid: 7,
  ports: [],
  startedAt: "2026-12-28T00:00:00.000Z",
  cwd: "/srv/" + name,
});
const services = [service("shop", "museum"), service("mail", "other")];
const control: ApprovedControl = {
  list: async () => services,
  logs: async (name) => ({ stdout: name + " is open", stderr: "" }),
  restart: async (name) => {
    restarted.push(name);
    return services.find((s) => s.name === name)!;
  },
};
const board = () => {
  loop = setInterval(
    () => void passOnRequests(workspace, control, (s) => s.group === "museum"),
    20,
  );
};
beforeEach(() => {
  workspace = mkdtempSync(path.join(tmpdir(), "arpeh-approved-"));
  restarted = [];
});
afterEach(() => {
  clearInterval(loop);
  setApprovedControl();
  rmSync(workspace, { recursive: true, force: true });
});
const left = () =>
  readdirSync(path.join(workspace, ".board/scratch/service-requests"));

test("a request reaches bgrun once and its answer comes back", async () => {
  board();
  expect(await askBoard(workspace, "restart", "shop")).toStartWith(
    "shop: running",
  );
  expect(await askBoard(workspace, "logs", "shop")).toBe("shop is open");
  expect(restarted).toEqual(["shop"]);
  expect(left()).toEqual([]);
});

test("another workspace's service is refused", async () => {
  board();
  expect(askBoard(workspace, "restart", "mail")).rejects.toThrow(
    "No approved service mail in this workspace.",
  );
  await Bun.sleep(300);
  expect(restarted).toEqual([]);
});

test("a request nobody took is withdrawn, not carried out later", async () => {
  let reason = "";
  await askBoard(workspace, "restart", "shop", { takeMs: 100 }).catch(
    (error) => (reason = error.message),
  );
  expect(reason).toContain("Nothing was done");
  board();
  await Bun.sleep(100);
  expect(restarted).toEqual([]);
  expect(left()).toEqual([]);
});

test("a script asks through the command its reply was given", async () => {
  expect(serviceCommand(workspace)).toEqual({});
  setApprovedControl(control);
  board();
  const run = async (words: string) => {
    const p = Bun.spawn(["bash", "-c", "$ARPEH_SERVICE " + words], {
      env: { ...process.env, ...serviceCommand(workspace) },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [out, err] = await Promise.all([
      new Response(p.stdout).text(),
      new Response(p.stderr).text(),
    ]);
    return [await p.exited, (out + err).trim()];
  };
  expect(await run("restart shop")).toEqual([
    0,
    "shop: running, started 2026-12-28T00:00:00.000Z",
  ]);
  expect((await run("restart mail"))[0]).toBe(1);
  expect((await run("stop shop"))[0]).toBe(2);
  expect(restarted).toEqual(["shop"]);
}, 30_000);

test("the Services page shows, reads and restarts its approved services", async () => {
  setApprovedControl(control);
  mkdirSync(path.join(workspace, "museum"));
  const ask = async (route: string, method = "GET") => {
    const r = (await handleServicesApi(
      new Request("http://x/api/rays/museum/services/" + route, { method }),
      workspace,
      {} as never,
      () => true,
    ))!;
    return [r.status, await r.json()] as [number, Record<string, string>];
  };
  expect((await ask("shop/restart", "POST"))[0]).toBe(200);
  expect((await ask("mail/restart", "POST"))[0]).toBe(400);
  expect(restarted).toEqual(["shop"]);
  projectServices(workspace, "museum");
  await Bun.sleep(100);
  expect(
    projectServices(workspace, "museum").map((s) => [s.name, s.approved]),
  ).toEqual([["shop", true]]);
  expect((await ask("shop/logs?stream=stdout"))[1].output).toBe("shop is open");
});
