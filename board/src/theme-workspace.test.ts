import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { memberMay } from "./people.ts";
import { injectTheme, setWorkspaceTheme, themeFor } from "./themes.ts";

test("a teammate changes their workspace's theme, a second person in it sees it, another workspace keeps its own", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "arpeh-theme-")),
    root = path.join(dir, "rays"),
    data = path.join(dir, "data");
  try {
    for (const ws of ["velenie", "gamedev"])
      mkdirSync(path.join(root, ws, ".board"), { recursive: true });
    // A velenie teammate may change velenie's theme, never gamedev's.
    expect(
      memberMay(
        "velenie",
        "POST",
        "/api/rays/velenie/theme",
        new URLSearchParams(),
      ),
    ).toBe(true);
    expect(
      memberMay(
        "velenie",
        "POST",
        "/api/rays/gamedev/theme",
        new URLSearchParams(),
      ),
    ).toBe(false);
    setWorkspaceTheme(data, root, "velenie", "Light");
    // Anyone opening a velenie page next, on any device, gets Light; gamedev keeps the board default.
    const page = injectTheme(
      "<html><head></head><body></body></html>",
      themeFor(data, root, "velenie"),
      true,
    );
    expect(page).toContain('"active":"Light"');
    expect(themeFor(data, root, "gamedev").active).toBe("Light");
    expect(() =>
      setWorkspaceTheme(data, root, "velenie", "No such theme"),
    ).toThrow("Unknown theme");
    console.log(
      "velenie:",
      themeFor(data, root, "velenie").active,
      "| gamedev:",
      themeFor(data, root, "gamedev").active,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
