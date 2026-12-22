/** Owner 22 Dec: Refresh models says when Claude Code or Codex is older than its current release, instead of quietly
 * keeping a list that lacks the newest models. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const parts = (v: string) => v.split(".").map(Number);
export function older(installed: string, latest: string) {
  const a = parts(installed), b = parts(latest);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0);
  return false;
}
async function version(cmd: string[]): Promise<string | null> {
  try {
    const child = Bun.spawn(cmd, { stdout:"pipe", stderr:"ignore", signal:AbortSignal.timeout(5000) });
    const out = await new Response(child.stdout).text();
    await child.exited;
    return out.match(/\d+\.\d+\.\d+/)?.[0] ?? null;
  } catch { return null; }
}
/** The Codex the board runs is its own dependency, not the one on PATH. */
function bundledCodex(): string | null {
  try { return JSON.parse(readFileSync(path.join(path.dirname(require.resolve("@openai/codex/bin/codex.js")), "..", "package.json"), "utf8")).version ?? null; }
  catch { return null; }
}
async function latest(pkg: string): Promise<string | null> {
  try {
    const r = await fetch("https://registry.npmjs.org/" + pkg + "/latest", { signal:AbortSignal.timeout(4000) });
    return r.ok ? (await r.json() as { version?: string }).version ?? null : null;
  } catch { return null; }
}
export async function cliVersionNotes(which: { claude?: boolean; codex?: boolean }): Promise<string[]> {
  const checks: [string, string, Promise<string | null>][] = [];
  if (which.claude) checks.push(["Claude Code", "@anthropic-ai/claude-code", version(["claude", "--version"])]);
  if (which.codex) checks.push(["Codex", "@openai/codex", Promise.resolve(bundledCodex() ?? version(["codex", "--version"]))]);
  const notes = await Promise.all(checks.map(async ([name, pkg, have]) => {
    const [installed, current] = await Promise.all([have, latest(pkg)]);
    if (!installed) return name + " is not installed on the board's machine, so its models cannot be listed.";
    return current && older(installed, current) ? name + " on the board's machine is " + installed + ", older than the current " + current + ", so newer models may be missing until it is updated." : "";
  }));
  return notes.filter(Boolean);
}
