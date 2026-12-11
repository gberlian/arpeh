import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { acceptInvite, addPerson, handlePeople, linkAllowed, memberMay, memberOfRequest, personByToken, relinkPerson, setInviteAddress } from "./people.ts";
import { injectSidebar } from "./personal-sidebar.ts";

test("a public link opens from any network, works once, and signs in only the device that accepted it", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "apetown-people-"));
  try {
    const anna = addPerson(dir, "museum", "Anna");
    addPerson(dir, "garden", "Boris");
    // Owner 11 Dec: links always open from any network, there is no switch.
    expect(linkAllowed(dir, "museum", true)).toBe(true);
    expect(personByToken(dir, anna.token)?.person.name).toBe("Anna");
    const joined = acceptInvite(dir, anna.token)!;
    expect(joined.workspace).toBe("museum");
    // One time: the accepted link is dead, and the link itself never works as a sign-in.
    expect(personByToken(dir, anna.token)).toBeNull();
    expect(acceptInvite(dir, anna.token)).toBeNull();
    const cookie = "arpeh_member=" + joined.session;
    expect(memberOfRequest(dir, "mac.tail1.ts.net", cookie, "127.0.0.1")?.person.name).toBe("Anna");
    expect(memberOfRequest(dir, "mac.tail1.ts.net", "arpeh_member=" + anna.token, "127.0.0.1")).toBeNull();
    // A new link signs the old device out and can be accepted once again.
    const fresh = relinkPerson(dir, "museum", anna.id);
    expect(memberOfRequest(dir, "mac.tail1.ts.net", cookie, "127.0.0.1")).toBeNull();
    expect(personByToken(dir, fresh.token)?.person.id).toBe(anna.id);
    // A person never reaches the people list, another workspace or the board's settings.
    expect(memberMay("museum", "GET", "/api/rays/museum/people", new URLSearchParams())).toBe(false);
    expect(memberMay("museum", "GET", "/board/p/garden", new URLSearchParams())).toBe(false);
    expect(memberMay("museum", "GET", "/board/projects", new URLSearchParams())).toBe(false);
    expect(memberMay("museum", "GET", "/board/p/museum", new URLSearchParams())).toBe(true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("an invited person reads logs and switches the chat model, and owner-only actions are refused and hidden", () => {
  const none = new URLSearchParams();
  for (const p of ["/api/rays/museum/chats/c-1", "/api/rays/museum/chats/c-1/model", "/api/rays/museum/chats/c-1/context", "/api/rays/museum/chats/c-1/turns/t-1", "/api/board/page-token"])
    expect([p, memberMay("museum", "POST", p, none)]).toEqual([p, true]);
  expect(memberMay("museum", "GET", "/api/board/shared/services", new URLSearchParams("project=museum"))).toBe(true);
  expect(memberMay("museum", "GET", "/api/board/shared/services", new URLSearchParams("project=garden"))).toBe(false);
  expect(memberMay("museum", "GET", "/api/rays/museum/book", none)).toBe(true);
  for (const p of ["/api/rays/museum/chats/c-1/reset", "/api/rays/museum/chats/c-1/stop", "/api/rays/museum/projects/p-1/edit", "/api/rays/museum/projects/p-1/tasks", "/api/rays/museum/settings",
    "/api/rays/museum/people", "/api/rays/museum/source", "/api/board/subscriptions", "/api/board/invite-address", "/api/rays/garden/chats/c-1/model"])
    expect([p, memberMay("museum", "POST", p, none)]).toEqual([p, false]);
  // The page an invited person gets knows it, and hides the owner's buttons.
  const page = injectSidebar("<html><body></body></html>", { guest: true, name: "Anna", workspace: "museum" });
  expect(page).toContain('"guest":true');
  expect(page).toContain("html[data-arpeh-guest] :is(#open-workspace-settings");
});

test("invite links use the address the host set, and without one never a built-in address", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "apetown-people-"));
  process.env.TAILSCALE_BIN = "/nonexistent/tailscale";
  try {
    addPerson(dir, "museum", "Anna");
    const link = async (publicOrigin?: string) => ((await (await handlePeople(new Request("http://board/api/rays/museum/people"), dir, "museum", 1, false, publicOrigin)).json()) as any).people[0].link;
    // A fresh board with no Tailscale and no address set gives no link at all, never arpeh.xyz.
    expect(await link()).toBeNull();
    expect(setInviteAddress(dir, "gberlian.example.org")).toBe("https://gberlian.example.org");
    expect(await link("https://other.example")).toStartWith("https://gberlian.example.org/join/");
    expect(() => setInviteAddress(dir, "http://plain.example")).toThrow();
    setInviteAddress(dir, "");
    expect(await link("https://other.example")).toStartWith("https://other.example/join/");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
