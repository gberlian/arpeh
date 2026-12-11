import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { atomicWrite } from "./harness/tasks.ts";
import { DeliveryError } from "./delivery-projects.ts";

/** Owner 11 Dec: a note added or imported on the board is a document: a Markdown file under the workspace's
 * docs/notes, so it is in the Documents list with the Book, PDF and History tabs. Returns its path in the workspace. */
export function saveNoteDocument(workspace: string, titleIn: unknown, textIn: unknown) {
  const title = typeof titleIn === "string" ? titleIn.trim().slice(0, 160) : "", text = typeof textIn === "string" ? textIn : "";
  if (!title || !text.trim()) throw new DeliveryError("Enter a title and the note's text.");
  if (text.length > 200_000 || text.includes("\0")) throw new DeliveryError("A note holds up to 200,000 characters.");
  const slug = title.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "note";
  const dir = path.join(workspace, "docs", "notes");
  mkdirSync(dir, { recursive: true });
  let name = slug + ".md";
  for (let n = 2; existsSync(path.join(dir, name)); n++) name = slug + "-" + n + ".md";
  const body = /^#\s/.test(text.trimStart()) ? text.trimStart() : "# " + title + "\n\n" + text;
  atomicWrite(path.join(dir, name), body.endsWith("\n") ? body : body + "\n");
  return { path: "docs/notes/" + name };
}
