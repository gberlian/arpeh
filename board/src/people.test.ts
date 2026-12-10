import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { acceptInvite, addPerson, linkAllowed, memberMay, memberOfRequest, personByToken, relinkPerson } from "./people.ts";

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
