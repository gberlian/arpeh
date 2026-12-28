/** Outside apps a person connected with their own login. Only digests of the tokens are kept, and every use asks again
 * whether that login, its password and its access still stand. */
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { TeamAccounts } from "./team-accounts.ts";

const MINUTE = 60_000;
export const ACCESS_MS = 60 * MINUTE;
const IDLE_MS = 90 * 24 * 60 * MINUTE;
/** A renewal whose answer got lost may be repeated for this long. */
const LEEWAY_MS = MINUTE / 2;
const MOST = 20;

/** renews: the app said it can renew its access, so the person is not asked again every hour. */
export type App = { id: string; name: string; renews: boolean };
type Key = { digest: string; until: number };
type Connection = {
  id: string;
  person: string;
  /** The login's stamp when the person approved. A reset or changed password ends the connection. */
  login: string;
  app: { id: string; name: string };
  resource: string;
  at: number;
  used: number;
  access: Key[];
  /** Names the connection inside every renewal key, so a spent key that comes back is recognised as stolen. */
  family?: string;
  renewal?: Key;
  before?: Key;
};
const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const secret = () => randomBytes(32).toString("base64url");

export class ConnectedApps {
  private readonly dir: string;
  private readonly file: string;
  private readonly accounts: TeamAccounts;
  private readonly clock: () => number;
  constructor(dir: string, accounts: TeamAccounts, clock = Date.now) {
    this.dir = dir;
    this.file = path.join(dir, "connected-apps.json");
    this.accounts = accounts;
    this.clock = clock;
  }
  private read(): Connection[] {
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.file, "utf8"));
      if (!Array.isArray(parsed)) throw Error("Invalid connected apps store");
      return parsed;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }
  /** Connections that ended by themselves leave the file with the next change. */
  private save(all: Connection[]) {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const tmp = this.file + "." + randomBytes(8).toString("hex") + ".tmp";
    writeFileSync(tmp, JSON.stringify(all.filter((c) => this.alive(c))), {
      flag: "wx",
      mode: 0o600,
    });
    renameSync(tmp, this.file);
  }
  private alive(c: Connection) {
    const now = this.clock();
    return (
      this.accounts.stamp(c.person) === c.login &&
      [...c.access, ...(c.renewal ? [c.renewal] : [])].some(
        (key) => key.until > now,
      )
    );
  }
  private issue(c: Connection, renews: boolean) {
    const now = this.clock(),
      access = secret();
    c.access = [
      ...c.access.filter((key) => key.until > now).slice(-4),
      { digest: digest(access), until: now + ACCESS_MS },
    ];
    if (!renews) return { access };
    const family = secret(),
      key = secret();
    c.family = digest(family);
    c.renewal = { digest: digest(key), until: now + IDLE_MS };
    return { access, renewal: family + "." + key };
  }

  connect(person: string, app: App, resource: string) {
    const login = this.accounts.stamp(person);
    if (!login) return null;
    const now = this.clock(),
      all = this.read();
    const made: Connection = {
      id: randomBytes(12).toString("hex"),
      person,
      login,
      app: { id: app.id, name: app.name },
      resource,
      at: now,
      used: now,
      access: [],
    };
    const keys = this.issue(made, app.renews);
    const mine = all
      .filter((c) => c.person === person)
      .sort((a, b) => a.used - b.used);
    const oldest = new Set(mine.slice(0, Math.max(0, mine.length + 1 - MOST)));
    this.save([...all.filter((c) => !oldest.has(c)), made]);
    return { id: made.id, ...keys };
  }
  /** Whose connection this token is, or null when anything about it no longer holds. */
  verify(token: string, resource: string) {
    const now = this.clock(),
      own = digest(token),
      all = this.read();
    const c = all.find((item) =>
      item.access.some((key) => key.digest === own && key.until > now),
    );
    if (!c || c.resource !== resource || !this.alive(c)) return null;
    if (now - c.used > 5 * MINUTE) {
      c.used = now;
      this.save(all);
    }
    return { id: c.id, person: c.person, app: c.app };
  }
  renew(token: string, app: string, resource: string) {
    const now = this.clock(),
      [family = "", key = ""] = token.split("."),
      own = digest(key),
      all = this.read();
    const c = all.find((item) => item.family === digest(family));
    if (!c || c.app.id !== app || c.resource !== resource) return null;
    const good = [c.renewal, c.before].some(
      (item) => item?.digest === own && item.until > now,
    );
    if (!good || !this.alive(c)) {
      this.save(all.filter((item) => item !== c));
      return null;
    }
    const next = secret(),
      access = secret();
    c.before = { digest: c.renewal!.digest, until: now + LEEWAY_MS };
    c.renewal = { digest: digest(next), until: now + IDLE_MS };
    c.access = [
      ...c.access.filter((item) => item.until > now).slice(-4),
      { digest: digest(access), until: now + ACCESS_MS },
    ];
    c.used = now;
    this.save(all);
    return { id: c.id, access, renewal: family + "." + next };
  }
  /** The app gives its access back. */
  giveBack(token: string, app: string) {
    const own = digest(token),
      family = digest(token.split(".")[0]!),
      all = this.read();
    const keep = all.filter(
      (c) =>
        c.app.id !== app ||
        (c.family !== family && !c.access.some((key) => key.digest === own)),
    );
    if (keep.length < all.length) this.save(keep);
  }
  list(person: string) {
    return this.read()
      .filter((c) => c.person === person && this.alive(c))
      .sort((a, b) => b.at - a.at)
      .map(({ id, app, at, used }) => ({ id, app, at, used }));
  }
  disconnect(person: string, id: unknown) {
    const all = this.read(),
      keep = all.filter((c) => c.person !== person || c.id !== id);
    if (keep.length === all.length) return false;
    this.save(keep);
    return true;
  }
}
