import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { applySubscriptionEnv, listSubscriptions, removeSubscription, subscriptionInUse, useSubscription, workspaceOfFolder } from "./subscriptions.ts";

const dir = mkdtempSync(path.join(tmpdir(), "apetown-subscriptions-"));
const before = { home: process.env.APETOWN_HOME, userHome: process.env.HOME };
process.env.APETOWN_HOME = dir;
process.env.HOME = dir;
afterAll(() => {
  if (before.home === undefined) delete process.env.APETOWN_HOME; else process.env.APETOWN_HOME = before.home;
  process.env.HOME = before.userHome;
  rmSync(dir, { recursive: true, force: true });
});
const token = (claims: object) => "x." + Buffer.from(JSON.stringify(claims)).toString("base64url") + ".y";

test("a second ChatGPT subscription is listed, switched to, and removed", async () => {
  const root = path.join(dir, "subscriptions"), second = path.join(root, "codex-b2");
  mkdirSync(second, { recursive: true });
  writeFileSync(path.join(second, "auth.json"), JSON.stringify({ tokens: { refresh_token: "r", id_token: token({ email: "second@example.com", "https://api.openai.com/auth": { chatgpt_plan_type: "pro" } }) } }));
  writeFileSync(path.join(root, "state.json"), JSON.stringify({ accounts: [{ id: "b2", provider: "codex", addedAt: "2026-12-10T00:00:00Z" }], active: {} }));
  const codex = async () => (await listSubscriptions()).accounts.filter(a => a.provider === "codex");
  expect((await codex()).map(a => [a.id, a.label, a.plan, a.signedIn, a.active])).toEqual([["own", "This computer's sign-in", undefined, false, true], ["b2", "second@example.com", "pro", true, false]]);

  useSubscription("codex", "b2");
  const env: Record<string, string | undefined> = {};
  expect(applySubscriptionEnv(env).CODEX_HOME).toBe(second);
  expect(env.CLAUDE_CONFIG_DIR).toBeUndefined();
  expect((await codex()).find(a => a.active)?.id).toBe("b2");

  useSubscription("codex", "own");
  expect(applySubscriptionEnv(env).CODEX_HOME).toBeUndefined();
  expect(() => useSubscription("codex", "missing")).toThrow("Subscription not found.");
  expect(() => removeSubscription("codex", "own")).toThrow("own sign-in stays");

  useSubscription("codex", "b2");
  removeSubscription("codex", "b2");
  expect(JSON.parse(readFileSync(path.join(root, "state.json"), "utf8"))).toEqual({ accounts: [], active: {} });
  expect((await codex()).map(a => [a.id, a.active])).toEqual([["own", true]]);
});

test("a workspace uses the subscription it picked, and the board default when it has not picked one", async () => {
  const root = path.join(dir, "subscriptions"), third = path.join(root, "codex-c3");
  mkdirSync(third, { recursive: true });
  writeFileSync(path.join(third, "auth.json"), JSON.stringify({ tokens: { refresh_token: "r", id_token: token({ email: "third@example.com" }) } }));
  writeFileSync(path.join(root, "state.json"), JSON.stringify({ accounts: [{ id: "c3", provider: "codex", addedAt: "2026-12-10T00:00:00Z" }], active: {} }));
  const home = (workspace?: string) => { const env: Record<string, string | undefined> = {}; return applySubscriptionEnv(env, workspace).CODEX_HOME; };

  useSubscription("codex", "c3", "alpha");
  expect(home("alpha")).toBe(third);
  expect(home("beta")).toBeUndefined();
  expect(home()).toBeUndefined();
  expect(subscriptionInUse("codex", "alpha")).toBe("c3");
  const listed = await listSubscriptions("alpha") as any;
  expect(listed.workspace).toBe("alpha");
  expect(listed.choice).toEqual({ claude: null, codex: "c3" });
  expect(listed.accounts.filter((a: any) => a.provider === "codex").map((a: any) => [a.id, a.active, a.inUse])).toEqual([["own", true, false], ["c3", false, true]]);
  expect(((await listSubscriptions()) as any).choice).toBeUndefined();

  useSubscription("codex", "c3");
  useSubscription("codex", "own", "alpha");
  expect(home("alpha")).toBeUndefined();
  expect(home("beta")).toBe(third);

  useSubscription("codex", "", "alpha");
  expect(home("alpha")).toBe(third);
  expect(JSON.parse(readFileSync(path.join(root, "state.json"), "utf8")).workspaces).toBeUndefined();
  expect(workspaceOfFolder("/x/Workspaces/alpha/.board/harness/chats/1/checkout")).toBe("alpha");
  expect(workspaceOfFolder("/x/Projects/repo")).toBeUndefined();
});
