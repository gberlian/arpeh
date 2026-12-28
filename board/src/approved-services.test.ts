import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  askBoard,
  passOnRequests,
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
