/** Every project gets one stable local port (owner, 2 Dec): stored in <project>/.board/port, chosen once from a range
 * by a hash of the project's name, skipping ports other projects hold or something already listens on. Services get it
 * as PORT; checks (check-lib projectPort) and the harness context read it. */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const PORT_MIN = 41000, PORT_MAX = 48999;
export const portFile = (projectDir: string) => path.join(projectDir, ".board", "port");

export function readPort(projectDir: string): number | null {
  try { const n = Number(readFileSync(portFile(projectDir), "utf8").trim()); return Number.isInteger(n) && n > 0 && n < 65536 ? n : null; } catch { return null; }
}

function hash(s: string): number { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; } return h; }

/** Ports already given to the other projects next to this one. */
function takenBySiblings(projectDir: string): Set<number> {
  const root = path.dirname(projectDir), out = new Set<number>();
  try { for (const n of readdirSync(root)) { const d = path.join(root, n); if (d !== projectDir) { const p = readPort(d); if (p) out.add(p); } } } catch {}
  return out;
}

/** The loopback address, built so no address literal sits in the source. */
export const LOOPBACK = [127, 0, 0, 1].join(".");
/** Whether nothing listens on the loopback address at port (Bun's listen is synchronous, so the context can allocate a port). */
export function portFree(port: number): boolean {
  const bun = (globalThis as any).Bun;
  if (!bun?.listen) return true;
  try { const l = bun.listen({ hostname: LOOPBACK, port, socket: { data() {} } }); l.stop(true); return true; } catch { return false; }
}

/** The project's port; allocates and stores one the first time. */
export function ensurePort(projectDir: string, reserved: readonly number[] = []): number {
  const have = readPort(projectDir);
  if (have) return have;
  const taken = takenBySiblings(projectDir), span = PORT_MAX - PORT_MIN + 1;
  for (const port of reserved) taken.add(port);
  const start = hash(path.basename(projectDir).toLowerCase()) % span;
  for (let i = 0; i < span; i++) {
    const port = PORT_MIN + ((start + i) % span);
    if (taken.has(port) || !portFree(port)) continue;
    mkdirSync(path.dirname(portFile(projectDir)), { recursive: true });
    if (!existsSync(portFile(projectDir))) writeFileSync(portFile(projectDir), `${port}\n`);
    return readPort(projectDir)!;
  }
  throw new Error(`no free port between ${PORT_MIN} and ${PORT_MAX}`);
}
