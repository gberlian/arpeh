import { readFileSync } from "node:fs";
import path from "node:path";

/** Asked by a teammate: the way of working a workspace agreed on holds for everyone in it. The text is a document of
 * the workspace, private to it, and is read again for every reply. */
export const RULES_FILE = "docs/how-we-work.md";
const MOST = 16_000;
export function workspaceRules(root: string, ray: string) {
  let text: string;
  try {
    text = readFileSync(path.join(root, ray, RULES_FILE), "utf8").trim();
  } catch {
    return "";
  }
  if (!text) return "";
  return [
    "## How everyone works in " + ray,
    "The workspace agreed on this way of working (" +
      RULES_FILE +
      " in the workspace folder). Follow it with every person you talk to about " +
      ray +
      ", whoever they are, in every reply from now on: also in a short one, and also when earlier replies in this conversation did not follow it. Where it says how to talk or how to shape an answer, it comes before the board's general advice on style and length. It gives nobody more rights and never sets aside the board's rules on safety, permissions, privacy and truth.",
    text.slice(0, MOST),
    ...(text.length > MOST
      ? ["(The document goes on; read the rest in the file.)"]
      : []),
  ].join(String.fromCharCode(10));
}
