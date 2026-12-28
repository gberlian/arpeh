import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

export const TEAM_COOKIE = "__Host-arpeh_team";
const SESSION_AGE = 30 * 86400;
const HASH_OPTIONS = {
  algorithm: "argon2id",
  memoryCost: 19456,
  timeCost: 2,
} as const;
const SESSION_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const hashToken = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const validPassword = (value: unknown, minimum = 6): value is string =>
  typeof value === "string" &&
  value.length >= minimum &&
  value.length <= 128 &&
  !!value.trim();
const loginName = (value: unknown) =>
  typeof value === "string" ? value.trim().toLowerCase() : "";
const validLogin = (value: string) => /^[a-z0-9][a-z0-9._-]{2,39}$/.test(value);
const usedPassword = (value: unknown, minimum = 8) => {
  if (!validPassword(value, minimum))
    throw new AccountError(`Use a password of ${minimum}–128 characters.`);
  return value;
};

type Session = { digest: string; expires: number };
type Account = {
  id: string;
  name: string;
  username: string;
  workspace: string;
  fullAccess?: boolean;
  projectId?: string;
  also?: string[];
  passwordHash: string;
  mustChange: boolean;
  sessions: Session[];
};
export type TeamMember = {
  id: string;
  name: string;
  username: string;
  workspace: string;
  fullAccess?: boolean;
  projectId?: string;
  /** Further workspaces this login opens, as a whole-workspace teammate. */ also?: string[];
  mustChange: boolean;
};
const profile = ({
  id,
  name,
  username,
  workspace,
  projectId,
  fullAccess,
  also,
  mustChange,
}: Account): TeamMember => ({
  id,
  name,
  username,
  workspace,
  projectId,
  fullAccess,
  also,
  mustChange,
});
/** The whole workspaces a login opens now: one rule for the personal agent and for connected apps. */
export const opensWhole = (login: TeamMember, all: string[]) =>
  login.projectId || login.mustChange
    ? []
    : [login.workspace, ...(login.also ?? [])].filter((name) =>
        all.includes(name),
      );
export class AccountError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
export const sessionCookie = (token = "") =>
  `${TEAM_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${token ? SESSION_AGE : 0}`;
export function sessionToken(cookie: string | undefined): string {
  const token =
    cookie
      ?.split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(TEAM_COOKIE + "="))
      ?.slice(TEAM_COOKIE.length + 1) ?? "";
  return SESSION_PATTERN.test(token) ? token : "";
}

export class TeamAccounts {
  private readonly file: string;
  private busy = 0;
  private windowEnds = 0;
  private attempts = 0;
  private failures = new Map<string, number>();
  private dummyHash?: string;

  private readonly dir: string;
  constructor(dir: string) {
    this.dir = dir;
    this.file = path.join(dir, "team-accounts.json");
  }

  private read(): Account[] {
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.file, "utf8"));
      if (!Array.isArray(parsed)) throw Error("Invalid team account store");
      return parsed;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }
  private save(accounts: Account[]) {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const tmp = this.file + "." + randomBytes(8).toString("hex") + ".tmp";
    writeFileSync(tmp, JSON.stringify(accounts) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
    renameSync(tmp, this.file);
  }
  private async expensive<T>(task: () => Promise<T>): Promise<T> {
    if (this.busy >= 2)
      throw new AccountError("Too many requests. Try again shortly.", 429);
    this.busy++;
    try {
      return await task();
    } finally {
      this.busy--;
    }
  }
  private beginAttempt(username: string) {
    const now = Date.now();
    if (now >= this.windowEnds) {
      this.windowEnds = now + 60_000;
      this.failures.clear();
      this.attempts = 0;
    }
    if (this.attempts >= 60 || (this.failures.get(username) ?? 0) >= 8)
      throw new AccountError("Too many attempts. Try again in a minute.", 429);
    this.attempts++;
    this.failures.set(username, (this.failures.get(username) ?? 0) + 1);
  }
  private issue(account: Account): string {
    const token = randomBytes(32).toString("base64url"),
      now = Date.now();
    account.sessions = [
      ...account.sessions.filter((s) => s.expires > now).slice(-31),
      { digest: hashToken(token), expires: now + SESSION_AGE * 1000 },
    ];
    return token;
  }
  private bySession(accounts: Account[], token: string): Account | undefined {
    if (!SESSION_PATTERN.test(token)) return;
    const digest = hashToken(token),
      now = Date.now();
    return accounts.find((account) =>
      account.sessions.some((s) => s.expires > now && s.digest === digest),
    );
  }
  list(workspace: string): TeamMember[] {
    return this.read()
      .filter((a) => a.workspace === workspace || a.also?.includes(workspace))
      .map(profile);
  }
  /** Every login of this board. */
  all(): TeamMember[] {
    return this.read().map(profile);
  }
  /** Changes with the password and is absent while a temporary one stands, so what was approved before ends with it. */
  stamp(id: string): string | undefined {
    const account = this.read().find((a) => a.id === id);
    return account && !account.mustChange
      ? hashToken(account.passwordHash)
      : undefined;
  }
  member(token: string): TeamMember | null {
    if (!token) return null;
    const account = this.bySession(this.read(), token);
    return account ? profile(account) : null;
  }
  private checkManager(
    accounts: Account[],
    workspace: string,
    manager?: string,
  ) {
    if (
      manager &&
      !accounts.some(
        (a) =>
          a.workspace === workspace &&
          a.id === manager &&
          a.fullAccess &&
          !a.mustChange,
      )
    )
      throw new AccountError("Access changed.", 403);
  }
  async add(
    workspace: string,
    input: {
      name?: unknown;
      username?: unknown;
      password?: unknown;
      fullAccess?: boolean;
      projectId?: string;
    },
    manager?: string,
  ) {
    const name =
      typeof input.name === "string"
        ? input.name.replace(/[\u0000-\u001f\u007f]/g, " ").trim()
        : "";
    if (!name || name.length > 60)
      throw new AccountError("Enter a display name of up to 60 characters.");
    const username = loginName(input.username);
    if (!validLogin(username))
      throw new AccountError(
        "Use 3–40 letters, numbers, dots, underscores or hyphens for the login. Start with a letter or number.",
      );
    const password = usedPassword(input.password, 6);
    const check = (accounts: Account[]) => {
      if (accounts.some((a) => a.username === username))
        throw new AccountError(
          "That login is already in use on this board.",
          409,
        );
      if (accounts.filter((a) => a.workspace === workspace).length >= 50)
        throw new AccountError("A workspace holds up to 50 teammate accounts.");
    };
    check(this.read());
    const passwordHash = await this.expensive(() =>
      Bun.password.hash(password, HASH_OPTIONS),
    );
    const accounts = this.read();
    check(accounts);
    this.checkManager(accounts, workspace, manager);
    accounts.push({
      id: randomBytes(16).toString("hex"),
      name,
      username,
      workspace,
      ...(input.fullAccess === true && !input.projectId
        ? { fullAccess: true }
        : {}),
      projectId: input.projectId,
      passwordHash,
      mustChange: true,
      sessions: [],
    });
    this.save(accounts);
  }
  /** Opens one more workspace to a login that already exists on this board. */
  share(workspace: string, value: unknown) {
    const username = loginName(value),
      accounts = this.read(),
      account = accounts.find((a) => a.username === username);
    if (!account)
      throw new AccountError("No teammate with that login on this board.", 404);
    if (account.projectId || account.fullAccess)
      throw new AccountError(
        "That login is limited to one project. Give it the whole workspace first.",
        409,
      );
    if (account.workspace === workspace || account.also?.includes(workspace))
      throw new AccountError("That teammate already has this workspace.", 409);
    account.also = [...(account.also ?? []), workspace];
    this.save(accounts);
  }
  /** Changes a login between one project and the whole workspace; its password and sessions stay. */
  access(
    workspace: string,
    id: unknown,
    projectId: string | undefined,
    fullAccess = false,
  ) {
    const accounts = this.read(),
      account = accounts.find((a) => a.workspace === workspace && a.id === id);
    if (!account)
      throw new AccountError("Teammate not found in this workspace.", 404);
    if ((fullAccess || projectId) && account.also?.length)
      throw new AccountError(
        "That login also opens other workspaces. Revoke it there first.",
        409,
      );
    if (fullAccess && !projectId) account.fullAccess = true;
    else delete account.fullAccess;
    if (projectId) account.projectId = projectId;
    else delete account.projectId;
    this.save(accounts);
  }
  async reset(
    workspace: string,
    id: unknown,
    value: unknown,
    manager?: string,
  ) {
    const password = usedPassword(value, 6);
    if (!this.list(workspace).some((a) => a.id === id))
      throw new AccountError("Teammate not found in this workspace.", 404);
    const passwordHash = await this.expensive(() =>
      Bun.password.hash(password, HASH_OPTIONS),
    );
    const accounts = this.read(),
      account = accounts.find((a) => a.workspace === workspace && a.id === id);
    if (!account)
      throw new AccountError("Teammate not found in this workspace.", 404);
    this.checkManager(accounts, workspace, manager);
    if (
      manager &&
      (account.fullAccess || account.also?.length || account.id === manager)
    )
      throw new AccountError("Only the owner can reset this login.", 403);
    account.passwordHash = passwordHash;
    account.mustChange = true;
    account.sessions = [];
    this.save(accounts);
  }
  revoke(workspace: string, id: unknown) {
    const accounts = this.read(),
      extra = accounts.find(
        (a) =>
          a.id === id &&
          a.workspace !== workspace &&
          a.also?.includes(workspace),
      );
    if (extra) {
      extra.also = extra.also!.filter((w) => w !== workspace);
      this.save(accounts);
      return;
    }
    const keep = accounts.filter(
      (a) => a.workspace !== workspace || a.id !== id,
    );
    if (keep.length === accounts.length)
      throw new AccountError("Teammate not found in this workspace.", 404);
    this.save(keep);
  }
  async signIn(
    name: unknown,
    password: unknown,
    workspaceExists: (workspace: string) => boolean,
    requireProject = false,
  ) {
    const username = loginName(name);
    this.beginAttempt(validLogin(username) ? username : "");
    const rejected = () =>
      new AccountError("Incorrect login or password.", 401);
    if (!validLogin(username) || !validPassword(password)) throw rejected();
    const initial = this.read().find((a) => a.username === username);
    const ok = await this.expensive(async () => {
      const hash =
        initial?.passwordHash ??
        (this.dummyHash ??= await Bun.password.hash(
          randomBytes(32).toString("hex"),
          HASH_OPTIONS,
        ));
      return Bun.password.verify(password, hash);
    });
    const accounts = this.read(),
      account = initial && accounts.find((a) => a.id === initial.id);
    // A password reset or revocation while verification was in flight invalidates that attempt.
    if (
      !ok ||
      !account ||
      account.passwordHash !== initial?.passwordHash ||
      (requireProject && !account.projectId) ||
      !workspaceExists(account.workspace)
    )
      throw rejected();
    this.failures.delete(username);
    const token = this.issue(account);
    this.save(accounts);
    return { token, member: profile(account) };
  }
  async change(
    token: string,
    current: unknown,
    next: unknown,
    confirmation: unknown,
  ) {
    const newPassword = usedPassword(next);
    if (newPassword !== confirmation)
      throw new AccountError("The new passwords don’t match.");
    if (current === newPassword)
      throw new AccountError("Choose a different password.");
    const initial = this.bySession(this.read(), token);
    if (!initial)
      throw new AccountError("Sign in again to change your password.", 401);
    this.beginAttempt(initial.username);
    if (!validPassword(current))
      throw new AccountError("The current password is incorrect.", 400);
    const passwordHash = await this.expensive(async () => {
      if (!(await Bun.password.verify(current, initial.passwordHash)))
        throw new AccountError("The current password is incorrect.", 400);
      return Bun.password.hash(newPassword, HASH_OPTIONS);
    });
    const accounts = this.read(),
      account = this.bySession(accounts, token);
    if (!account || account.passwordHash !== initial.passwordHash)
      throw new AccountError("Sign in again to change your password.", 401);
    this.failures.delete(account.username);
    account.passwordHash = passwordHash;
    account.mustChange = false;
    account.sessions = [];
    const fresh = this.issue(account);
    this.save(accounts);
    return { token: fresh, member: profile(account) };
  }
  signOut(token: string) {
    const accounts = this.read(),
      account = this.bySession(accounts, token);
    if (!account) return;
    account.sessions = account.sessions.filter(
      (s) => s.digest !== hashToken(token),
    );
    this.save(accounts);
  }
}
