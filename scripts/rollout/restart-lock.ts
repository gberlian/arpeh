import { Database } from "bun:sqlite";
import path from "node:path";

// A killed updater releases the SQLite write lock automatically.
export async function withRestartLock(dir: string) {
  const db = new Database(path.join(dir, "rollout-lock.sqlite"));
  db.exec("PRAGMA busy_timeout=0");
  for (;;) {
    try {
      db.exec("BEGIN IMMEDIATE");
      break;
    } catch (e) {
      if (!String(e).includes("locked")) {
        db.close();
        throw e;
      }
      await Bun.sleep(500);
    }
  }
  return () => db.close();
}
