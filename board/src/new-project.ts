import { isReplyLanguage } from "./harness/reply-language.ts";
import * as fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { chatGPTPlanProfile } from "./harness/chatgpt-plan.ts";
import { RELAY, type HarnessConfig } from "./harness/provider.ts";
import { newWorkspaceModel } from "./harness/model-defaults.ts";
export type Connection = { ok: boolean; model: string; detail: string };
export type NewProjectDeps = {
  testConnection: (cfg: HarnessConfig) => Promise<Connection>;
};
export function validProjectName(name: unknown): name is string {
  return (
    typeof name === "string" &&
    /^[a-z0-9][a-z0-9-]{0,63}$/.test(name) &&
    !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/.test(name)
  );
}
function registry(root: string): string {
  try {
    return fs.readFileSync(path.join(root, "rays.txt"), "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw e;
  }
}
export function validateProject(root: string, body: unknown) {
  const b = body as Record<string, unknown> | null;
  if (!b || !validProjectName(b.name))
    throw new Error("Name: lowercase letters, digits and dashes (up to 64).");
  const name = b.name;
  if (
    fs.readdirSync(root).some((x) => x.toLowerCase() === name) ||
    registry(root)
      .split(/\r?\n/)
      .some((x) => x.trim().toLowerCase() === name)
  )
    throw new Error("Project already exists.");
  // Owner 1 Dec: a project starts from the owner's vision in their own words (as long as they like) and why it
  // matters. An older client may still send a one-line mission.
  const text = (v: unknown) =>
    typeof v === "string" ? v.replace(/\r\n?/g, "\n").trim() : "";
  const vision = text(b.vision) || text(b.mission),
    purpose = text(b.purpose);
  if (!vision || vision.length > 8000 || /[\x00-\x09\x0b-\x1f]/.test(vision))
    throw new Error("Describe what you want to build (up to 8000 characters).");
  if (purpose.length > 4000 || /[\x00-\x09\x0b-\x1f]/.test(purpose))
    throw new Error("The purpose is too long (up to 4000 characters).");
  if (b.provider !== "claude" && b.provider !== "codex")
    throw new Error("Choose Claude or ChatGPT.");
  const auth = b.auth ?? "oauth";
  if (
    auth !== "oauth" &&
    !(b.provider === "codex" && auth === "chatgpt-plan") &&
    !(b.provider === "claude" && (b.auth === "relay" || b.auth === "apikey"))
  )
    throw new Error("Choose a supported sign-in method.");
  const replyLanguage = b.replyLanguage;
  if (replyLanguage !== undefined && !isReplyLanguage(replyLanguage))
    throw new Error("Choose a supported reply language.");
  // Owner 22 Dec: a new workspace starts on the board's default model and thinking level for its provider (Settings).
  const start = newWorkspaceModel(b.provider);
  const cfg: HarnessConfig = {
    provider: b.provider,
    auth: auth as HarnessConfig["auth"],
    model: start.model,
    ...(start.effort ? { effort: start.effort } : {}),
    ...(isReplyLanguage(replyLanguage) ? { replyLanguage } : {}),
  };
  return { name, mission: vision, purpose, cfg };
}
async function dependencies(): Promise<NewProjectDeps> {
  const { testConnection } = await import("./harness/provider.ts");
  return { testConnection };
}
export async function testNewProject(
  root: string,
  body: unknown,
  deps?: NewProjectDeps,
) {
  const { cfg } = validateProject(root, body);
  return (deps ?? (await dependencies())).testConnection(cfg);
}
/** One line for a GOALS.md header: whitespace collapsed, long text cut at a sentence end (the full text is in README.md). */
function oneLine(text: string, max = 400) {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max),
    end = Math.max(
      cut.lastIndexOf(". "),
      cut.lastIndexOf("! "),
      cut.lastIndexOf("? "),
    );
  return (
    (end > 80 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, "") + "…") +
    " (full text in README.md)"
  );
}
function emptyBoard(name: string, mission: string, purpose: string) {
  return `# ${name}\n\n**Ultimate Vision:** ${oneLine(mission)}\n**Ultimate Purpose:** ${purpose ? oneLine(purpose) : ""}\n**Roles:** Developer, reviewer.\n**Week of ${new Date().toISOString().slice(0, 10)}:** done: none; crossed off: none; carried over: none.\n`;
}
function git(dir: string, ...args: string[]) {
  execFileSync("git", args, {
    cwd: dir,
    stdio: "pipe",
    timeout: 15000,
    windowsHide: true,
  });
}
function globalGit(key: string): string {
  try {
    return String(
      execFileSync("git", ["config", "--global", "--get", key], {
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 5000,
        windowsHide: true,
      }),
    ).trim();
  } catch {
    return "";
  }
}
function addRegistry(root: string, name: string) {
  const file = path.join(root, "rays.txt"),
    before = registry(root);
  const temp = path.join(root, `.new-registry-${process.pid}-${name}`);
  try {
    fs.writeFileSync(
      temp,
      before + (before && !before.endsWith("\n") ? "\n" : "") + name + "\n",
      { flag: "wx" },
    );
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
  return () => {
    const current = registry(root);
    if (
      current ===
      before + (before && !before.endsWith("\n") ? "\n" : "") + name + "\n"
    ) {
      fs.writeFileSync(file, before);
    } else
      fs.writeFileSync(
        file,
        current
          .split(/(?<=\n)/)
          .filter((x) => x.trim() !== name)
          .join(""),
      );
  };
}
const pending = new Set<string>();
export async function createNewProject(
  root: string,
  body: unknown,
  deps?: NewProjectDeps,
) {
  root = fs.realpathSync(root);
  const { name, mission, purpose, cfg } = validateProject(root, body);
  const key = path.join(root, name);
  if (pending.has(key))
    throw new Error("Project creation already in progress.");
  pending.add(key);
  let temp: string | undefined,
    published = false,
    undo: (() => void) | undefined;
  try {
    const d = deps ?? (await dependencies());
    const connection = await d.testConnection(cfg);
    if (!connection.ok || !connection.model)
      throw new Error(connection.detail || "Connection failed.");
    validateProject(root, body);
    temp = fs.mkdtempSync(path.join(root, ".new-project-"));
    for (const folder of ["plans", "decisions", "insights", "docs", ".board"])
      fs.mkdirSync(path.join(temp, folder));
    for (const folder of ["plans", "decisions", "insights", "docs"])
      fs.writeFileSync(path.join(temp, folder, ".gitkeep"), "");
    const goals = emptyBoard(name, mission, purpose);
    fs.writeFileSync(path.join(temp, "GOALS.md"), goals);
    fs.writeFileSync(
      path.join(temp, "README.md"),
      `# ${name}\n\n${mission}\n\n| Repo | Path |\n| --- | --- |\n| Project folder | . |\n`,
    );
    fs.writeFileSync(
      path.join(temp, ".board", "harness.json"),
      JSON.stringify(
        { ...cfg, model: connection.model, workflow: "delivery" },
        null,
        2,
      ) + "\n",
    );
    fs.writeFileSync(path.join(temp, ".gitignore"), ".board/harness/\n");
    git(temp, "init");
    // The agent commits in this folder: give it an identity (the machine's own, else a local one) so its commits never fail.
    git(temp, "config", "user.name", globalGit("user.name") || "Apetown agent");
    git(
      temp,
      "config",
      "user.email",
      globalGit("user.email") || "agent@localhost",
    );
    git(temp, "add", "--all");
    git(temp, "commit", "-m", "Initialize project");
    validateProject(root, body);
    fs.renameSync(temp, key);
    temp = undefined;
    published = true;
    undo = addRegistry(root, name);
    return {
      ok: true,
      ray: name,
      href: `/board/p/${encodeURIComponent(name)}`,
      model: connection.model,
    };
  } catch (e) {
    if (undo) undo();
    if (published) fs.rmSync(key, { recursive: true, force: true });
    throw e;
  } finally {
    if (temp) fs.rmSync(temp, { recursive: true, force: true });
    pending.delete(key);
  }
}

export type ProviderStatus = {
  provider: "claude" | "codex";
  auth: HarnessConfig["auth"];
  ok: boolean;
  model: string;
  detail: string;
};
/** Owner 2 Dec: the new-project screen shows whether Claude and ChatGPT answer, tested by itself before anything is
 * typed. Claude tries the local relay first, then this machine's Claude Code login; GPT uses Responses. */
export async function providerStatus(
  test?: NewProjectDeps["testConnection"],
  timeoutMs = 45_000,
  profile = chatGPTPlanProfile,
): Promise<ProviderStatus[]> {
  // Owner 23 Dec: a custom URL that is the board default answers new workspaces; no login on this computer is tried.
  if (!test) {
    const { customInUse, modelInUse } = await import("./harness/model-call.ts");
    const rows = (["claude", "codex"] as const).flatMap(
      (provider): ProviderStatus[] => {
        const row = customInUse(provider);
        return row
          ? [
              {
                provider,
                auth: "oauth",
                ok: true,
                model: modelInUse(
                  { provider, auth: "oauth" },
                  newWorkspaceModel(provider).model,
                ),
                detail: row.name,
              },
            ]
          : [];
      },
    );
    if (rows.length) return rows;
  }
  // The plan belongs to the board. Don't launch unrelated login CLIs on a
  // plan-only host. Creation still verifies the live account before writing.
  if (profile()?.connected) {
    const rows: ProviderStatus[] = [
      {
        provider: "codex",
        auth: "chatgpt-plan",
        ok: true,
        model: newWorkspaceModel("codex").model,
        detail: "ChatGPT connected",
      },
    ];
    // Retain existing choices on machines with more than one provider.
    if (!test) {
      const { listSubscriptions } = await import("./harness/subscriptions.ts");
      const { accounts } = await listSubscriptions();
      const signedIn = (p: string) =>
        accounts.some((a) => a.provider === p && a.active && a.signedIn);
      if (RELAY || signedIn("claude"))
        rows.push({
          provider: "claude",
          auth: RELAY ? "relay" : "oauth",
          ok: true,
          model: newWorkspaceModel("claude").model,
          detail: "Claude",
        });
    }
    return rows;
  }
  const t = test ?? (await dependencies()).testConnection;
  const one = async (
    provider: "claude" | "codex",
    auth: HarnessConfig["auth"],
  ): Promise<ProviderStatus> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<Connection>((r) => {
      timer = setTimeout(
        () =>
          r({
            ok: false,
            model: "",
            detail: "no answer in " + Math.round(timeoutMs / 1000) + " s",
          }),
        timeoutMs,
      );
    });
    try {
      const c = await Promise.race([
        t({ provider, auth, model: newWorkspaceModel(provider).model }),
        late,
      ]);
      return {
        provider,
        auth,
        ok: !!(c.ok && c.model),
        model: c.model,
        detail: c.detail,
      };
    } catch (e) {
      return {
        provider,
        auth,
        ok: false,
        model: "",
        detail: e instanceof Error ? e.message : String(e),
      };
    } finally {
      clearTimeout(timer);
    }
  };
  const claude = async () => {
    const relay = await one("claude", "relay");
    if (relay.ok) return relay;
    const login = await one("claude", "oauth");
    return login.ok ? login : relay;
  };
  return Promise.all([claude(), one("codex", "oauth")]);
}
