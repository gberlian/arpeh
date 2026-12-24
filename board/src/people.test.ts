import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { memberMay, setTeamAddress, teamAddress } from "./people.ts";
import { injectSidebar } from "./personal-sidebar.ts";

test("a teammate reads logs and switches the chat model, and owner-only actions are refused and hidden", () => {
  const none = new URLSearchParams();
  for (const p of ["/api/rays/museum/chats/c-1", "/api/rays/museum/chats/c-1/model", "/api/rays/museum/chats/c-1/context", "/api/rays/museum/chats/c-1/turns/t-1", "/api/board/page-token"])
    expect([p, memberMay("museum", "POST", p, none)]).toEqual([p, true]);
  expect(memberMay("museum", "GET", "/api/board/shared/services", new URLSearchParams("project=museum"))).toBe(true);
  expect(memberMay("museum", "GET", "/api/board/shared/services", new URLSearchParams("project=garden"))).toBe(false);
  expect(memberMay("museum", "GET", "/api/rays/museum/book", none)).toBe(true);
  expect(memberMay("museum", "GET", "/api/rays/museum/model", none)).toBe(true);
  expect(memberMay("museum", "GET", "/api/rays/garden/model", none)).toBe(false);
  for (const p of ["/api/rays/museum/projects/p1/preview/.apetown%2Findex.html", "/api/rays/museum/projects/p1/summary"]) expect([p, memberMay("museum", "GET", p, none)]).toEqual([p, true]);
  expect(memberMay("museum", "GET", "/api/rays/garden/projects/p1/preview/.apetown%2Findex.html", none)).toBe(false);
  for (const p of ["/api/rays/museum/chats/c-1/reset", "/api/rays/museum/chats/c-1/stop", "/api/rays/museum/projects/p-1/edit", "/api/rays/museum/projects/p-1/tasks", "/api/rays/museum/settings",
    "/api/rays/museum/people", "/api/rays/museum/source", "/api/board/subscriptions", "/api/board/team-address", "/api/rays/garden/chats/c-1/model"])
    expect([p, memberMay("museum", "POST", p, none)]).toEqual([p, false]);
  // The page a teammate gets knows it, and hides the owner's buttons.
  const page = injectSidebar("<html><body></body></html>", { guest: true, name: "Anna", workspace: "museum", username: "anna" });
  expect(page).toContain('"guest":true');
  expect(page).toContain('/account/password');
  expect(page).toContain("html[data-arpeh-guest]:not([data-full-access]) :is(#open-workspace-settings");
  // Full access opens the workspace's own settings and subscriptions, never another workspace's or the board's.
  const own = new URLSearchParams({ workspace: "museum" }), other = new URLSearchParams({ workspace: "garden" });
  for (const method of ["GET", "POST"]) {
    expect(memberMay("museum", method, "/api/board/subscriptions", own, true)).toBe(true);
    expect(memberMay("museum", method, "/api/board/subscriptions", own)).toBe(false);
    for (const query of [other, none]) expect(memberMay("museum", method, "/api/board/subscriptions", query, true)).toBe(false);
    expect(memberMay("museum", method, "/api/rays/museum/settings", none, true)).toBe(true);
    for (const p of ["/api/rays/garden/settings", "/api/rays/garden/people", "/api/board/team-address", "/api/board/model-defaults", "/api/board/folders", "/api/rays/museum/remote-services"])
      expect([method, p, memberMay("museum", method, p, none, true)]).toEqual([method, p, false]);
  }
  expect(memberMay("museum", "DELETE", "/api/rays/museum/settings", none, true)).toBe(false);
});

test("team sign-in address uses HTTPS and is independent from the legacy invite address", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "apetown-team-address-"));
  try {
    expect(teamAddress(dir)).toBeNull();
    expect(setTeamAddress(dir, "team.example.org")).toBe("https://team.example.org");
    expect(teamAddress(dir)).toBe("https://team.example.org");
    expect(() => setTeamAddress(dir, "http://plain.example")).toThrow();
    expect(() => setTeamAddress(dir, "https://team.example.org/sign-in")).toThrow();
    setTeamAddress(dir, "");
    expect(teamAddress(dir)).toBeNull();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
