/** The skills the board copied into this computer's skills folder, so uninstalling takes back exactly those.
 * A skill that was there before, or that someone changed since, stays. */
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

type Seeded = { folder: string; skills: Record<string, string> };
function read(record: string): Seeded | null {
  try {
    return JSON.parse(readFileSync(record, "utf8")) as Seeded;
  } catch {
    return null;
  }
}
function fingerprint(dir: string): string {
  const hash = createHash("sha256");
  for (const name of (
    readdirSync(dir, { recursive: true }) as string[]
  ).sort()) {
    const file = path.join(dir, name);
    if (statSync(file).isFile()) hash.update(name).update(readFileSync(file));
  }
  return hash.digest("hex");
}
export function noteSeededSkills(
  record: string,
  folder: string,
  names: string[],
) {
  if (!names.length) return;
  const old = read(record);
  const skills = old?.folder === folder ? old.skills : {};
  for (const name of names) skills[name] = fingerprint(path.join(folder, name));
  mkdirSync(path.dirname(record), { recursive: true });
  writeFileSync(
    record,
    JSON.stringify({ folder, skills } satisfies Seeded, null, 2),
  );
}
export function removeSeededSkills(record: string) {
  const seeded = read(record);
  if (!seeded) return;
  for (const [name, mark] of Object.entries(seeded.skills)) {
    const dir = path.join(seeded.folder, name);
    if (existsSync(dir) && fingerprint(dir) === mark)
      rmSync(dir, { recursive: true, force: true });
  }
  // Only empty folders go.
  const parent = path.dirname(seeded.folder);
  try {
    rmdirSync(seeded.folder);
    if (path.basename(parent) === ".claude") rmdirSync(parent);
  } catch {
    /* Something else is in it. */
  }
}
