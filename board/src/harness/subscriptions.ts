/**
 * Owner 10 Dec: Claude and ChatGPT subscriptions are signed in from the board's settings (no terminal), several are kept
 * side by side, and one per provider is in use. Each added subscription is its own profile folder (CLAUDE_CONFIG_DIR or
 * CODEX_HOME) under the board's data folder; "own" is the sign-in this computer already has. Sign-in runs the provider's
 * own command (fetched with bun x when it is not installed) and hands its sign-in page address to the board page.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { home, installDir } from "../config.ts";
import { payingWorkspace } from "./personal-login.ts";
import {
  claudeProgram,
  claudeProgramReady,
  keepClaudeProgram,
} from "./claude-program.ts";
import {
  customProviders,
  customUrl,
  isCustomId,
  readCustomUrls,
  saveCustomUrls,
  visibleCustomUrls,
} from "./custom-urls.ts";

export type SubscriptionProvider = "claude" | "codex";
/** pending: its first sign-in has not finished yet. */
type Saved = {
  workspace?: string;
  id: string;
  provider: SubscriptionProvider;
  addedAt: string;
  pending?: boolean;
};
type Choice = Partial<Record<SubscriptionProvider, string>>;
/** active is the board default; workspaces holds each workspace's own choice (owner 10 Dec: each workspace picks its own). */
type State = {
  accounts: Saved[];
  active: Choice;
  workspaces?: Record<string, Choice>;
};
type Status = { signedIn: boolean; email?: string; plan?: string };
export const OWN = "own";
const PROVIDERS: SubscriptionProvider[] = ["claude", "codex"];
const ENV = { claude: "CLAUDE_CONFIG_DIR", codex: "CODEX_HOME" } as const;
const PACKAGE = {
  claude: "@anthropic-ai/claude-code",
  codex: "@openai/codex",
} as const;
const CREDENTIALS = "JSX_AI_CLAUDE_CREDENTIALS";
const root = () => path.join(installDir(), "subscriptions");
const stateFile = () => path.join(root(), "state.json");
const accountDir = (account: Pick<Saved, "id" | "provider">) =>
  path.join(root(), account.provider + "-" + account.id);
const isProvider = (value: unknown): value is SubscriptionProvider =>
  value === "claude" || value === "codex";
const inside = (value: string | undefined) =>
  !!value && path.resolve(value).startsWith(root() + path.sep);

function readState(): State {
  try {
    const saved = JSON.parse(readFileSync(stateFile(), "utf8"));
    return {
      accounts: Array.isArray(saved.accounts)
        ? saved.accounts.filter(
            (a: Saved) => isProvider(a?.provider) && typeof a.id === "string",
          )
        : [],
      active: saved.active ?? {},
      ...(saved.workspaces && typeof saved.workspaces === "object"
        ? { workspaces: saved.workspaces }
        : {}),
    };
  } catch {
    return { accounts: [], active: {} };
  }
}
function saveState(state: State) {
  mkdirSync(root(), { recursive: true, mode: 0o700 });
  const tmp = stateFile() + "." + randomUUID();
  writeFileSync(tmp, JSON.stringify(state, null, 2) + "\n", { mode: 0o600 });
  renameSync(tmp, stateFile());
}
// Relay contract: absence (not a falsey value) is the only board-owned marker.
const visible = (a: Saved, workspace?: string) =>
  !Object.hasOwn(a, "workspace") ||
  (!!workspace && a.workspace === payingWorkspace(workspace));
export function workspaceAccount(
  asked: string,
  provider: unknown,
  id: unknown,
) {
  const workspace = payingWorkspace(asked);
  return isCustomId(id)
    ? customUrl(id)?.workspace === workspace
    : readState().accounts.some(
        (a) =>
          a.workspace === workspace && a.provider === provider && a.id === id,
      );
}
const known = (
  state: State,
  provider: SubscriptionProvider,
  id: string,
  workspace?: string,
) =>
  id === OWN ||
  visibleCustomUrls(workspace).some((row) => row.id === id) ||
  state.accounts.some(
    (a) => a.id === id && a.provider === provider && visible(a, workspace),
  );
/** The board default. */
function activeId(state: State, provider: SubscriptionProvider) {
  const id = state.active[provider];
  return id && known(state, provider, id) ? id : OWN;
}
/** The workspace's own choice, or null when it follows the board default. */
function chosenId(
  state: State,
  provider: SubscriptionProvider,
  asked?: string,
) {
  const workspace = payingWorkspace(asked);
  const id = workspace ? state.workspaces?.[workspace]?.[provider] : undefined;
  return id && known(state, provider, id, workspace) ? id : null;
}
const usedId = (
  state: State,
  provider: SubscriptionProvider,
  workspace?: string,
) => chosenId(state, provider, workspace) ?? activeId(state, provider);
/** The subscription a workspace's agents use: its own choice, else the board default. */
export const subscriptionInUse = (
  provider: SubscriptionProvider,
  workspace?: string,
) => usedId(readState(), provider, workspace);
/** The workspace a folder belongs to (an agent's checkout lives under <workspace>/.board/). */
export function workspaceOfFolder(folder?: string) {
  return folder
    ? /[\\/]([a-z0-9][a-z0-9-]{0,63})[\\/]\.board(?:[\\/]|$)/.exec(
        path.resolve(folder),
      )?.[1]
    : undefined;
}
function activeDir(provider: SubscriptionProvider, workspace?: string) {
  const state = readState(),
    id = usedId(state, provider, workspace);
  return id === OWN ? undefined : accountDir({ id, provider });
}

/** The provider's command: the installed one, else fetched on demand. */
export function subscriptionCli(provider: SubscriptionProvider): string[] {
  const found = provider === "claude" ? claudeProgram() : Bun.which(provider);
  if (found) return [found];
  // The board's own packages include Codex, so a server without the command downloads nothing.
  const bundled = path.resolve(
    import.meta.dir,
    "../../node_modules/@openai/codex/bin/codex.js",
  );
  return provider === "codex" && existsSync(bundled)
    ? [process.execPath, bundled]
    : [process.execPath, "x", PACKAGE[provider]];
}

function setProfile(
  env: Record<string, string | undefined>,
  provider: SubscriptionProvider,
  dir: string | undefined,
) {
  if (dir) env[ENV[provider]] = dir;
  else if (inside(env[ENV[provider]])) delete env[ENV[provider]];
  if (provider !== "claude") return;
  const file = dir && path.join(dir, ".credentials.json");
  // A custom URL has no sign-in folder: naming the missing file keeps a call from using this computer's own login.
  if (
    file &&
    (existsSync(file) || path.basename(dir!).startsWith("claude-url-"))
  )
    env[CREDENTIALS] = file;
  else if (inside(env[CREDENTIALS])) delete env[CREDENTIALS];
}
/** Points Claude and Codex at the subscriptions in use. Call before each model call: a switch applies to the next one. */
export function applySubscriptionEnv<
  T extends Record<string, string | undefined>,
>(env: T = process.env as T, workspace?: string): T {
  for (const provider of PROVIDERS)
    setProfile(env, provider, activeDir(provider, workspace));
  return env;
}
function envFor(provider: SubscriptionProvider, dir: string | undefined) {
  const env: Record<string, string | undefined> = { ...process.env };
  setProfile(env, provider, dir);
  return env;
}

const statusCache = new Map<string, { at: number; status: Status }>();
// Passive discovery must not run `bun x`: even one download can exhaust a small board.
// Linux stores OAuth in the profile; read it in-process even when a CLI is present.
function claudeProfileStatus(dir: string | undefined): Status {
  const configured = process.env.CLAUDE_CONFIG_DIR;
  const profile =
    dir ??
    (configured && !inside(configured)
      ? configured
      : path.join(home(), ".claude"));
  try {
    const oauth = JSON.parse(
      readFileSync(path.join(profile, ".credentials.json"), "utf8"),
    ).claudeAiOauth;
    if (
      !oauth?.refreshToken &&
      !(
        oauth?.accessToken &&
        (!oauth.expiresAt || oauth.expiresAt > Date.now())
      )
    )
      return { signedIn: false };
    const status: Status = { signedIn: true };
    if (typeof oauth.subscriptionType === "string")
      status.plan = oauth.subscriptionType;
    try {
      const config =
        dir || profile === configured
          ? path.join(profile, ".claude.json")
          : path.join(home(), ".claude.json");
      const email = JSON.parse(readFileSync(config, "utf8")).oauthAccount
        ?.emailAddress;
      if (typeof email === "string") status.email = email;
    } catch {
      /* A profile can have credentials without account metadata. */
    }
    return status;
  } catch {
    return { signedIn: false };
  }
}
/** Nothing when the command did not answer: that is not the same as signed out. */
async function claudeStatus(
  dir: string | undefined,
): Promise<Status | undefined> {
  // An installed CLI can also resolve credentials held in the macOS Keychain.
  const cli = process.platform === "linux" ? null : claudeProgram();
  if (!cli) return claudeProfileStatus(dir);
  try {
    const child = Bun.spawn([cli, "auth", "status"], {
      env: envFor("claude", dir),
      stdin: "ignore",
      stdout: "pipe",
      stderr: "ignore",
      signal: AbortSignal.timeout(12_000),
    });
    const out = await new Response(child.stdout).text();
    await child.exited;
    const info = JSON.parse(out.slice(out.indexOf("{")));
    return {
      signedIn: !!info.loggedIn,
      email: typeof info.email === "string" ? info.email : undefined,
      plan:
        typeof info.planTier === "string"
          ? info.planTier
          : typeof info.subscriptionType === "string"
            ? info.subscriptionType
            : undefined,
    };
  } catch {
    return undefined;
  }
}
function codexStatus(dir: string | undefined): Status {
  try {
    const own =
      process.env.CODEX_HOME && !inside(process.env.CODEX_HOME)
        ? process.env.CODEX_HOME
        : path.join(home(), ".codex");
    const auth = JSON.parse(
      readFileSync(path.join(dir ?? own, "auth.json"), "utf8"),
    );
    let claims: any = {};
    try {
      claims = JSON.parse(
        Buffer.from(
          String(auth.tokens?.id_token).split(".")[1] ?? "",
          "base64url",
        ).toString("utf8"),
      );
    } catch {}
    const plan = claims["https://api.openai.com/auth"]?.chatgpt_plan_type;
    return {
      signedIn: !!auth.tokens?.refresh_token || !!auth.tokens?.access_token,
      email: typeof claims.email === "string" ? claims.email : undefined,
      plan: typeof plan === "string" ? plan : undefined,
    };
  } catch {
    return { signedIn: false };
  }
}
async function statusOf(
  provider: SubscriptionProvider,
  id: string,
): Promise<Status> {
  const key = [root(), home(), provider, id].join(":"),
    held = statusCache.get(key);
  if (held && Date.now() - held.at < 30_000) return held.status;
  const dir = id === OWN ? undefined : accountDir({ id, provider });
  const read =
    provider === "claude" ? await claudeStatus(dir) : codexStatus(dir);
  // A check that timed out keeps the last answer and is repeated in 3 s, so its models do not leave the menu.
  const status = read ?? held?.status ?? { signedIn: false };
  statusCache.set(key, { at: read ? Date.now() : Date.now() - 27_000, status });
  return status;
}

export async function listSubscriptions(workspace?: string) {
  const state = readState();
  const rows = [
    ...PROVIDERS.map((provider) => ({ id: OWN, provider })),
    ...state.accounts.filter((a) => visible(a, workspace)),
  ];
  const accounts = await Promise.all(
    rows.map(async (row) => {
      const own = row.id === OWN,
        status = await statusOf(row.provider, row.id);
      return {
        id: row.id,
        provider: row.provider,
        ...("workspace" in row ? { workspace: row.workspace } : {}),
        own,
        ...status,
        active: activeId(state, row.provider) === row.id,
        inUse: usedId(state, row.provider, workspace) === row.id,
        label:
          status.email ||
          (own ? "This computer's sign-in" : "New subscription"),
      };
    }),
  );
  // The key never leaves this machine: the page gets the name, the address and what it serves.
  const customUrls = visibleCustomUrls(workspace).map((row) => ({
    id: row.id,
    ...(row.workspace ? { workspace: row.workspace } : {}),
    label: row.name,
    url: row.url,
    providers: customProviders(row),
    models: row.models.length,
    activeFor: PROVIDERS.filter((p) => activeId(state, p) === row.id),
    usedFor: PROVIDERS.filter((p) => usedId(state, p, workspace) === row.id),
  }));
  return {
    accounts,
    customUrls,
    signIn: PROVIDERS,
    ...(workspace
      ? {
          workspace,
          choice: Object.fromEntries(
            PROVIDERS.map((p) => [p, chosenId(state, p, workspace)]),
          ),
        }
      : {}),
  };
}

/** Sets the board default, or with a workspace that workspace's own choice (an empty id: back to the board default). */
export function useSubscription(
  provider: unknown,
  id: unknown,
  workspace?: string,
) {
  const state = readState();
  if (isCustomId(id)) {
    const row = visibleCustomUrls(workspace).find((item) => item.id === id);
    if (!row) throw Error("Subscription not found.");
    const target = workspace
      ? ((state.workspaces ??= {})[workspace] ??= {})
      : state.active;
    for (const served of customProviders(row)) target[served] = id;
    saveState(state);
    return;
  }
  // A custom URL chosen for both providers ends for both; one chosen for the other provider alone stays (owner 25 Dec).
  const pinned = workspace ? state.workspaces?.[workspace] : undefined;
  if (pinned && isProvider(provider))
    for (const other of PROVIDERS)
      if (
        other !== provider &&
        isCustomId(pinned[other]) &&
        pinned[other] === pinned[provider]
      )
        delete pinned[other];
  if (workspace && isProvider(provider) && (id === "" || id == null)) {
    const own = state.workspaces?.[workspace];
    if (own) {
      delete own[provider];
      if (!Object.keys(own).length) delete state.workspaces![workspace];
      if (!Object.keys(state.workspaces!).length) delete state.workspaces;
    }
    saveState(state);
    return;
  }
  if (
    !isProvider(provider) ||
    typeof id !== "string" ||
    !known(state, provider, id, workspace)
  )
    throw Error("Subscription not found.");
  if (workspace) ((state.workspaces ??= {})[workspace] ??= {})[provider] = id;
  else state.active[provider] = id;
  saveState(state);
}
export function removeSubscription(
  provider: unknown,
  id: unknown,
  workspace?: string,
) {
  if (workspace && !workspaceAccount(workspace, provider, id))
    throw Error("Subscription not found.");
  const state = readState();
  if (isCustomId(id)) {
    if (!customUrl(id)) throw Error("Subscription not found.");
    saveCustomUrls(readCustomUrls().filter((row) => row.id !== id));
    for (const choice of [
      state.active,
      ...Object.values(state.workspaces ?? {}),
    ])
      for (const served of PROVIDERS)
        if (choice[served] === id) delete choice[served];
    saveState(state);
    return;
  }
  const account =
    isProvider(provider) &&
    state.accounts.find((a) => a.id === id && a.provider === provider);
  if (!account)
    throw Error(
      id === OWN
        ? "This computer's own sign-in stays; sign out of it in its own app."
        : "Subscription not found.",
    );
  for (const attempt of attempts.values())
    if (!attempt.done && attempt.account === account.id)
      stopAttempt(attempt, "Removed.");
  state.accounts = state.accounts.filter((a) => a !== account);
  for (const choice of [state.active, ...Object.values(state.workspaces ?? {})])
    if (choice[account.provider] === account.id)
      delete choice[account.provider];
  saveState(state);
  if (inside(accountDir(account)))
    rmSync(accountDir(account), { recursive: true, force: true });
  statusCache.delete([root(), home(), account.provider, account.id].join(":"));
}

/** A renamed workspace takes its subscriptions and its choice along. A deleted one keeps them under its folder name in the
 * deleted folder: they never become the owner's, and a new workspace with the old name does not get them. */
export function moveWorkspaceSubscriptions(from: string, to: string) {
  const state = readState(),
    urls = readCustomUrls();
  if (
    state.workspaces?.[from] ||
    state.accounts.some((a) => a.workspace === from)
  ) {
    for (const account of state.accounts)
      if (account.workspace === from) account.workspace = to;
    if (state.workspaces?.[from]) {
      state.workspaces[to] = state.workspaces[from];
      delete state.workspaces[from];
    }
    saveState(state);
  }
  if (urls.some((row) => row.workspace === from))
    saveCustomUrls(
      urls.map((row) =>
        row.workspace === from ? { ...row, workspace: to } : row,
      ),
    );
}

export type SignInScope = {
  workspace: string;
  actor: string;
  valid: () => boolean;
};
type Attempt = {
  scope?: SignInScope;
  id: string;
  at: string;
  provider: SubscriptionProvider;
  account: string;
  fresh: boolean;
  url?: string;
  output: string;
  done?: { ok: boolean; detail: string };
  child: ReturnType<typeof Bun.spawn>;
  timer: ReturnType<typeof setTimeout>;
};
const attempts = new Map<string, Attempt>();
/** Tests shorten it. */
const SIGN_IN_MS = Number(process.env.ARPEH_SIGN_IN_MS) || 600_000;
/** Owner 24 Dec: sign-ins still open, listed with the running turns, so an update waits for them (10 minutes at most). */
export const openSignIns = () =>
  [...attempts.values()]
    .filter((a) => !a.done)
    .map((a) => ({
      ray: a.scope?.workspace ?? "board",
      chat: "sign-in",
      turn: "sign-in",
      at: a.at,
    }));
function finishedSignIn(id: string) {
  const state = readState(),
    account = state.accounts.find((a) => a.id === id);
  if (account?.pending) {
    delete account.pending;
    saveState(state);
  }
}
/** Keeps the Claude program current on a board where someone has signed in to Claude. */
export const keepClaudeCurrent = () =>
  keepClaudeProgram(
    () =>
      readState().accounts.some((a) => a.provider === "claude") ||
      existsSync(path.join(home(), ".claude.json")),
  );
/** A board that stopped during a first sign-in leaves an empty subscription behind; the next start removes it. */
export async function clearInterruptedSignIns() {
  for (const { provider, id, workspace } of readState().accounts.filter(
    (a) => a.pending,
  ))
    if ((await statusOf(provider, id)).signedIn) finishedSignIn(id);
    else removeSubscription(provider, id, workspace);
}
function findAttempt(id: unknown, scope?: SignInScope) {
  const current = typeof id === "string" ? attempts.get(id) : undefined;
  return current?.scope?.actor === scope?.actor &&
    current?.scope?.workspace === scope?.workspace
    ? current
    : undefined;
}
function stopAttempt(attempt: Attempt, detail: string) {
  attempt.done ??= { ok: false, detail };
  try {
    attempt.child.kill();
  } catch {}
}

/** Starts the provider's sign-in for a new subscription (no account) or an existing one, and returns its page address.
 * `local` says the board page is open on the computer that runs the board, where the provider's command opens the
 * browser itself and the page returns to it; elsewhere the owner opens the address and pastes the code it shows. */
export async function startSubscriptionSignIn(
  provider: unknown,
  account: unknown,
  local: boolean,
  scope?: SignInScope,
) {
  if (!isProvider(provider)) throw Error("Choose Claude or ChatGPT.");
  // ChatGPT's normal sign-in page returns to the computer that runs the board; anywhere else a one-time code is used.
  const device = provider === "codex" && (!!scope || !local);
  if (provider === "claude") await claudeProgramReady();
  if (
    scope &&
    (!scope.workspace ||
      !scope.valid() ||
      (account && !workspaceAccount(scope.workspace, provider, account)))
  )
    throw Error("Subscription not found.");
  const state = readState();
  let id: string,
    fresh = false;
  if (account === undefined || account === null || account === "") {
    id = randomUUID();
    fresh = true;
    state.accounts.push({
      id,
      provider,
      ...(scope ? { workspace: scope.workspace } : {}),
      addedAt: new Date().toISOString(),
      pending: true,
    });
    saveState(state);
  } else if (
    account === OWN ||
    state.accounts.some((a) => a.id === account && a.provider === provider)
  )
    id = String(account);
  else throw Error("Subscription not found.");
  for (const other of attempts.values())
    if (
      !other.done &&
      other.provider === provider &&
      other.scope?.workspace === scope?.workspace &&
      other.scope?.actor === scope?.actor
    )
      stopAttempt(other, "Replaced by a newer sign-in.");
  const dir = id === OWN ? undefined : accountDir({ id, provider });
  if (dir) mkdirSync(dir, { recursive: true, mode: 0o700 });
  const env = envFor(provider, dir);
  if (!local && process.platform !== "win32")
    env.BROWSER = Bun.which("true") ?? "true";
  if (scope) {
    // Never inherit host API keys, tokens or a previous CLI profile into a teammate's login.
    for (const key of Object.keys(env))
      if (
        /^(ANTHROPIC_|CLAUDE_CODE_|OPENAI_|CODEX_|JSX_AI_|HARNESS_|APETOWN_)/.test(
          key,
        )
      )
        delete env[key];
    setProfile(env, provider, dir);
  }
  const args = device
    ? ["login", "--device-auth", "-c", 'cli_auth_credentials_store="file"']
    : provider === "claude"
      ? ["auth", "login"]
      : ["login"];
  const launch = () =>
    Bun.spawn([...subscriptionCli(provider), ...args], {
      env,
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
    });
  let child: ReturnType<typeof launch>;
  try {
    child = launch();
  } catch {
    if (fresh) removeSubscription(provider, id, scope?.workspace);
    throw Error("Could not open the provider's sign-in page.");
  }
  const attempt: Attempt = {
    scope,
    id: randomUUID(),
    at: new Date().toISOString(),
    provider,
    account: id,
    fresh,
    output: "",
    child,
    timer: setTimeout(
      () =>
        stopAttempt(
          attempt,
          device
            ? "The code expired before the sign-in was finished."
            : "The sign-in was not finished within 10 minutes.",
        ),
      SIGN_IN_MS,
    ),
  };
  attempts.set(attempt.id, attempt);
  const pump = async (stream: ReadableStream<Uint8Array>) => {
    const decoder = new TextDecoder();
    for await (const chunk of stream) {
      attempt.output = (
        attempt.output + decoder.decode(chunk, { stream: true })
      )
        .replace(/\x1b\[[0-9;]*m/g, "")
        .slice(-8000);
      attempt.url ??= /https:\/\/[^\s"'<>]+(?=\s)/.exec(attempt.output)?.[0];
    }
  };
  void pump(child.stdout as ReadableStream<Uint8Array>).catch(() => {});
  void pump(child.stderr as ReadableStream<Uint8Array>).catch(() => {});
  void child.exited.then(async (code) => {
    clearTimeout(attempt.timer);
    statusCache.delete([root(), home(), provider, id].join(":"));
    const status = attempt.done
      ? { signedIn: false }
      : await statusOf(provider, id);
    if (
      !attempt.done &&
      code === 0 &&
      status.signedIn &&
      (!scope ||
        (scope.valid() && workspaceAccount(scope.workspace, provider, id)))
    ) {
      finishedSignIn(id);
      attempt.done = {
        ok: true,
        detail:
          "Signed in" +
          (status.email ? " as " + status.email : "") +
          (scope
            ? ". The board uses it automatically for the models it has."
            : ". Agents use this subscription from their next reply."),
      };
      if (!scope)
        try {
          useSubscription(provider, id);
        } catch {
          attempt.done = {
            ok: false,
            detail: "The subscription is no longer available.",
          };
        }
    } else
      attempt.done ??= {
        ok: false,
        detail: "The sign-in did not finish. Start it again.",
      };
    if (!attempt.done.ok && fresh)
      try {
        removeSubscription(provider, id, scope?.workspace);
      } catch {}
    setTimeout(() => attempts.delete(attempt.id), 600_000);
  });
  // The command prints the address within a second; fetching it first (not installed) takes longer.
  const deviceCode = () =>
    attempt.output.match(/\b[A-Z0-9]{4}-[A-Z0-9]{4,5}\b/)?.[0];
  for (
    let waited = 0;
    (!attempt.url || (device && !deviceCode())) &&
    !attempt.done &&
    waited < 90_000;
    waited += 150
  )
    await Bun.sleep(150);
  if (!attempt.url || (device && !deviceCode()) || (scope && !scope.valid())) {
    stopAttempt(attempt, "The sign-in page did not open.");
    throw Error(
      "Could not start the " +
        (provider === "claude" ? "Claude" : "ChatGPT") +
        " sign-in. Try again.",
    );
  }
  return {
    attempt: attempt.id,
    account: id,
    provider,
    url: attempt.url,
    opensHere: local,
    ...(device
      ? {
          deviceCode: deviceCode(),
          leftMs: SIGN_IN_MS - (Date.now() - Date.parse(attempt.at)),
        }
      : {}),
    takesCode: provider === "claude",
  };
}
export function subscriptionSignInState(id: unknown, scope?: SignInScope) {
  const attempt = findAttempt(id, scope);
  if (!attempt)
    return {
      done: true,
      ok: false,
      detail:
        "This sign-in is no longer open: the board restarted or its time ran out. Start it again.",
    };
  return {
    done: !!attempt.done,
    ok: !!attempt.done?.ok,
    detail: attempt.done?.detail ?? "",
    url: attempt.url,
    provider: attempt.provider,
  };
}
/** The code the provider's page shows when it cannot return to this computer by itself. */
export function submitSubscriptionCode(
  id: unknown,
  code: unknown,
  scope?: SignInScope,
) {
  const attempt = findAttempt(id, scope);
  if (!attempt || attempt.done || attempt.provider !== "claude")
    throw Error("This sign-in is no longer open. Start it again.");
  if (typeof code !== "string" || !code.trim() || code.length > 4000)
    throw Error("Paste the code the sign-in page shows.");
  const stdin = attempt.child.stdin as {
    write(text: string): unknown;
    flush?(): unknown;
  };
  stdin.write(code.trim() + "\n");
  stdin.flush?.();
}
export function cancelSubscriptionSignIn(id: unknown, scope?: SignInScope) {
  const attempt = findAttempt(id, scope);
  if (attempt && !attempt.done) stopAttempt(attempt, "Cancelled.");
}

/** Owner 18 Dec: whether a saved subscription (or this computer's own sign-in) has this id. */
export const subscriptionKnown = (
  provider: SubscriptionProvider,
  id: string,
  workspace?: string,
) => known(readState(), provider, id, workspace);
/** The profile folder of one saved subscription; undefined for this computer's own sign-in. */
export const subscriptionHome = (provider: SubscriptionProvider, id: string) =>
  id === OWN ? undefined : accountDir({ id, provider });
/** The environment that points a provider's command at one subscription. */
export function subscriptionEnv(
  provider: SubscriptionProvider,
  id: string,
  env: Record<string, string | undefined> = { ...process.env },
) {
  setProfile(env, provider, subscriptionHome(provider, id));
  return env;
}
/** Whether this computer's own Codex sign-in exists. */
export const codexSignedIn = () => codexStatus(undefined).signedIn;
