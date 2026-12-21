import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { TeamAccounts } from "./team-accounts.ts";
import { teamAccess } from "./team-routes.ts";

test("a host tied to one workspace signs in only that workspace's teammates and shows no other workspace", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "arpeh-team-host-"));
  try {
    const accounts = new TeamAccounts(dir);
    await accounts.add("velenie", { name: "Igor", username: "igor", password: "Ab3m7Z" });
    await accounts.add("gamedev", { name: "Oleg", username: "oleg", password: "Ab3m7Z" });
    const at = (workspace: string | undefined, p: string, method = "GET", token = "", body?: Record<string, string>) => teamAccess({ workspace, path: p, method, enabled: true, sameOrigin: true, token, accounts,
      request: async () => new Request("https://velenie.example.test" + p, { method, headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body).toString() }),
      workspaceExists: name => ["velenie", "gamedev"].includes(name) });
    const signIn = (workspace: string, username: string) => at(workspace, "/sign-in", "POST", "", { username, password: "Ab3m7Z" });
    const igor = (await signIn("velenie", "igor")).response!;
    expect(igor.status).toBe(303);
    const token = /arpeh_team=([^;]+)/.exec(igor.headers.get("set-cookie")!)![1]!;
    expect((await signIn("velenie", "oleg")).response!.status).not.toBe(303);
    // Past the temporary password, Igor's session opens velenie on its own host and nothing on gamedev's.
    const fresh = (await accounts.change(token, "Ab3m7Z", "a proper new password", "a proper new password")).token;
    expect((await at("velenie", "/board/p/velenie", "GET", fresh)).member?.workspace).toBe("velenie");
    const elsewhere = await at("gamedev", "/board/p/gamedev", "GET", fresh);
    expect(elsewhere.member).toBeNull();
    expect(elsewhere.response!.headers.get("location")).toBe("/sign-in");
    // The page data lists one workspace, so no switcher is drawn.
    const me = await (await at("velenie", "/api/board/me", "GET", fresh)).response!.json();
    expect(me.workspaces).toEqual(["velenie"]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
