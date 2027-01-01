import { readFileSync, statSync } from "node:fs";
import { measureSync } from "measure-fn";
import { privateResultPath } from "./delivery-projects.ts";

/** This index belongs to the workspace Result. Never write derived parts back to a task. */
export function projectParts(root: string, ray: string, project: string) {
  const file = privateResultPath(root, ray, project, ".apetown/parts.json");
  const parts = new Map<string, string>();
  if (!file) return parts;
  measureSync("Read project branch groups", () => {
    if (statSync(file).size > 1024 * 1024) return;
    const data: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (!data || typeof data !== "object" || Array.isArray(data)) return;
    for (const [key, ids] of Object.entries(data)) {
      const part = key.trim();
      if (!part || !Array.isArray(ids)) continue;
      for (const id of ids)
        if (typeof id === "string" && !parts.has(id)) parts.set(id, part);
    }
    return parts.size;
  });
  return parts;
}
