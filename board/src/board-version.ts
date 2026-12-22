/** The code this process started with, against the code on disk now: merged work reaches the owner only after a restart. */
import { statSync } from 'node:fs';

function commit() {
  const result = Bun.spawnSync(['git', '-C', import.meta.dir, 'rev-parse', 'HEAD'], { stdout:'pipe', stderr:'ignore' });
  return result.exitCode === 0 ? result.stdout.toString().trim() : undefined;
}
const started = { at:Date.now(), commit:commit() };

/** True when the board's code on disk differs from the code this process runs. */
export function boardUpdatePending() {
  const now = commit();
  return !!started.commit && !!now && now !== started.commit &&
    Bun.spawnSync(['git', '-C', import.meta.dir, 'diff', '--quiet', started.commit, now, '--', '.'], { stdout:'ignore', stderr:'ignore' }).exitCode === 1;
}
export function changedSinceStart(file: string) {
  try { return statSync(file).mtimeMs > started.at; } catch { return false; }
}
