import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { provisionRepository } from "./project-repository.ts";

test("a new project's folder starts with its workspace's name, once", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "arpeh-folder-")), code = path.join(dir, "code");
  try {
    const made = await provisionRepository(path.join(dir, "rays"), "eps-cnc", "p1", "Build in Nusa Dua, move to Lombok", { kind: "new" } as any, { folder: code });
    expect(path.basename(made!)).toBe("eps-cnc-build-in-nusa-dua-move-to-lombok");
    const again = await provisionRepository(path.join(dir, "rays"), "eps-cnc", "p2", "Build in Nusa Dua, move to Lombok", { kind: "new" } as any, { folder: code });
    expect(path.basename(again!)).toBe("eps-cnc-build-in-nusa-dua-move-to-lombok-2");
    const same = await provisionRepository(path.join(dir, "rays"), "arpeh", "p3", "arpeh", { kind: "new" } as any, { folder: code });
    expect(path.basename(same!)).toBe("arpeh");
    console.log("new folders:", [made, again, same].map(d => path.basename(d!)).join(", "));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
