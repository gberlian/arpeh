import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { addPerson, linkAllowed, memberMay, personByToken, publicLinks, setPublicLinks } from "./people.ts";

test("a public link opens from the internet only for a workspace whose owner switched public links on", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "apetown-people-"));
  try {
    const anna = addPerson(dir, "museum", "Anna");
    addPerson(dir, "garden", "Boris");
    expect(personByToken(dir, anna.token)?.workspace).toBe("museum");
    // Off by default: only the owner's Tailscale network.
    expect(publicLinks(dir, "museum")).toBe(false);
    expect(linkAllowed(dir, "museum", true)).toBe(false);
    expect(linkAllowed(dir, "museum", false)).toBe(true);
    expect(setPublicLinks(dir, "museum", true)).toBe(1);
    expect(linkAllowed(dir, "museum", true)).toBe(true);
    expect(linkAllowed(dir, "garden", true)).toBe(false);
    // A person, public or not, never reaches the people list, another workspace or the board's settings.
    expect(memberMay("museum", "GET", "/api/rays/museum/people", new URLSearchParams())).toBe(false);
    expect(memberMay("museum", "GET", "/board/p/garden", new URLSearchParams())).toBe(false);
    expect(memberMay("museum", "GET", "/board/projects", new URLSearchParams())).toBe(false);
    expect(memberMay("museum", "GET", "/board/p/museum", new URLSearchParams())).toBe(true);
    expect(setPublicLinks(dir, "museum", false)).toBe(0);
    expect(linkAllowed(dir, "museum", true)).toBe(false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
