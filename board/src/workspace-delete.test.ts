import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { deleteWorkspace } from "./workspace-delete.ts";

test("Delete workspace moves its folder aside and takes it off the list", () => {
  const root = mkdtempSync(path.join(tmpdir(), "ws-delete-"));
  mkdirSync(path.join(root, "gone", "docs"), { recursive: true });
  writeFileSync(path.join(root, "gone", "docs", "note.md"), "kept");
  writeFileSync(path.join(root, "rays.txt"), "keep\ngone\n");
  const result = deleteWorkspace(root, "gone");
  expect(existsSync(path.join(root, "gone"))).toBe(false);
  expect(readFileSync(path.join(result.movedTo, "docs", "note.md"), "utf8")).toBe("kept");
  expect(readdirSync(path.join(root, ".deleted-workspaces")).length).toBe(1);
  expect(readFileSync(path.join(root, "rays.txt"), "utf8")).toBe("keep\n");
  console.log("moved to .deleted-workspaces, list now: keep");
});
