/** A workspace's own settings (owner 6 Dec), kept in `<workspace>/.board/settings.json`:
 *
 * - `displayName`: the name the board shows for the workspace. The folder name stays (every script points to it).
 * - `foldTokens`: when a chat's context file grows past this many tokens after a turn, turns older than the newest
 *   `keepTurns` fold into one line each. Tokens are what the model is billed and limited by.
 * - `keepTurns`: the newest turns that always stay in full.
 * - `maxSteps`: model calls an agent may make in one turn (owner 6 Dec: 24 was too few; default 100).
 * - `maxTurnMinutes`: elapsed time for a turn (default 90, 0 = no deadline).
 * - `noProgressSteps`: after this many steps in one turn without a file change in the checkout (and no reply), the
 *   agent is told once to reply with what it found or say what it needs (owner 7 Dec; default 15, 0 = never).
 * - `foldPercent`: mid-turn fold, as a share of the model's context window (owner 7 Dec; default 90%). When a turn's
 *   next request is estimated past it, earlier tool output of that turn shrinks to one-line records.
 *
 * Token counts: the providers report tokens for a whole request (system text, tools, context file and message
 * together), never for the context file on its own, so the board estimates the file at 4 characters per token
 * (CHARS_PER_TOKEN), the usual rule of thumb for English text and code with Claude and OpenAI tokenizers.
 *
 * GET/PUT /api/rays/<ray>/settings reads and changes them (PUT is owner only). */
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { atomicWrite } from "./harness/tasks.ts";
import { memberName } from "./people.ts";
import { isReplyLanguage } from "./harness/reply-language.ts";

export const CHARS_PER_TOKEN = 4;
export const DEFAULT_FOLD_TOKENS = 20_000;
export const DEFAULT_KEEP_TURNS = 8;
export const DEFAULT_MAX_STEPS = 100;
export const DEFAULT_MAX_TURN_MINUTES = 90;
export const MODEL_CALL_TIMEOUT_MS = 10 * 60_000;
export const DEFAULT_FOLD_PERCENT = 90;
export const DEFAULT_NO_PROGRESS_STEPS = 30;
export type WorkspaceSettings = { displayName?: string; foldTokens: number; keepTurns: number; maxSteps: number; maxTurnMinutes: number; foldPercent: number; noProgressSteps: number };

export function turnDurationMs(settings: Pick<WorkspaceSettings, "maxTurnMinutes">) {
  return settings.maxTurnMinutes ? settings.maxTurnMinutes * 60_000 : undefined;
}

/** A model's context window in tokens: 200k for Claude (1M for its long-context variants), 272k input for Codex/GPT-5. */
export function modelContextWindow(provider: string | undefined, model: string | undefined) {
  const id = String(model ?? "").toLowerCase();
  if (id.includes("[1m]") || id.endsWith("-1m")) return 1_000_000;
  return provider === "codex" || /^(gpt|o[0-9]|codex)/.test(id) ? 272_000 : 200_000;
}
/** The estimated request size that triggers a mid-turn fold. */
export const midTurnFoldTokens = (settings: Pick<WorkspaceSettings, "foldPercent">, provider?: string, model?: string) =>
  Math.floor(modelContextWindow(provider, model) * settings.foldPercent / 100);

export const workspaceSettingsFile = (workspace: string) => path.join(workspace, ".board", "settings.json");
export const estimateTokens = (text: string) => Math.ceil(text.length / CHARS_PER_TOKEN);

const FOLD = { min: 2_000, max: 400_000 }, KEEP = { min: 1, max: 100 }, STEPS = { min: 1, max: 500 }, PERCENT = { min: 50, max: 99 }, NUDGE = { min: 0, max: 500 };
export const MAX_TURN_MINUTES = 24 * 60;
const DURATION = { min:0, max:MAX_TURN_MINUTES };
const int = (v: unknown, { min, max }: { min: number; max: number }) => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

function raw(workspace: string): Record<string, unknown> {
  try { const v = JSON.parse(readFileSync(workspaceSettingsFile(workspace), "utf8")); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; }
  catch { return {}; }
}

export function readWorkspaceSettings(workspace: string): WorkspaceSettings {
  const s = raw(workspace);
  const name = typeof s.displayName === "string" ? s.displayName.trim() : "";
  return {
    ...(name ? { displayName: name } : {}),
    foldTokens: int(s.foldTokens, FOLD) ? s.foldTokens as number : DEFAULT_FOLD_TOKENS,
    keepTurns: int(s.keepTurns, KEEP) ? s.keepTurns as number : DEFAULT_KEEP_TURNS,
    maxSteps: int(s.maxSteps, STEPS) ? s.maxSteps as number : DEFAULT_MAX_STEPS,
    maxTurnMinutes: int(s.maxTurnMinutes, DURATION) ? s.maxTurnMinutes as number : DEFAULT_MAX_TURN_MINUTES,
    foldPercent: int(s.foldPercent, PERCENT) ? s.foldPercent as number : DEFAULT_FOLD_PERCENT,
    noProgressSteps: int(s.noProgressSteps, NUDGE) ? s.noProgressSteps as number : DEFAULT_NO_PROGRESS_STEPS,
  };
}

/** Merges a patch; `displayName: ""` or `null` goes back to the folder name. Throws a plain message on a bad value. */
export function writeWorkspaceSettings(workspace: string, patch: Record<string, unknown>): WorkspaceSettings {
  const next = raw(workspace);
  if ("displayName" in patch) {
    const name = patch.displayName == null ? "" : String(patch.displayName).replace(/\s+/g, " ").trim();
    if (name.length > 60 || /[<>\0]/.test(name)) throw new Error("A workspace name is at most 60 characters, without < or >.");
    if (name) next.displayName = name; else delete next.displayName;
  }
  if ("foldTokens" in patch) {
    const v = Number(patch.foldTokens);
    if (!int(v, FOLD)) throw new Error(`The fold limit must be a whole number of tokens from ${FOLD.min.toLocaleString("en")} to ${FOLD.max.toLocaleString("en")}.`);
    next.foldTokens = v;
  }
  if ("keepTurns" in patch) {
    const v = Number(patch.keepTurns);
    if (!int(v, KEEP)) throw new Error(`Turns kept in full must be from ${KEEP.min} to ${KEEP.max}.`);
    next.keepTurns = v;
  }
  if ("maxSteps" in patch) {
    const v = Number(patch.maxSteps);
    if (!int(v, STEPS)) throw new Error(`Steps per turn must be from ${STEPS.min} to ${STEPS.max}.`);
    next.maxSteps = v;
  }
  if ("maxTurnMinutes" in patch) {
    const v = Number(patch.maxTurnMinutes);
    if (typeof patch.maxTurnMinutes !== "number" || !int(v, DURATION))
      throw new Error("Enter a whole number of minutes up to " + MAX_TURN_MINUTES + ", or 0 for no deadline.");
    next.maxTurnMinutes = v;
  }
  if ("foldPercent" in patch) {
    const v = Number(patch.foldPercent);
    if (!int(v, PERCENT)) throw new Error(`The mid-turn fold must be from ${PERCENT.min}% to ${PERCENT.max}% of the model's window.`);
    next.foldPercent = v;
  }
  if ("noProgressSteps" in patch) {
    const v = Number(patch.noProgressSteps);
    if (!int(v, NUDGE)) throw new Error(`Steps without a change must be from ${NUDGE.min} (never) to ${NUDGE.max}.`);
    next.noProgressSteps = v;
  }
  mkdirSync(path.dirname(workspaceSettingsFile(workspace)), { recursive: true });
  atomicWrite(workspaceSettingsFile(workspace), JSON.stringify(next, null, 2) + "\n");
  return readWorkspaceSettings(workspace);
}

/** The name the board shows for a workspace. */
export const workspaceDisplayName = (workspace: string) => readWorkspaceSettings(workspace).displayName;

/** The language the workspace's agents reply in lives with its model connection (.board/harness.json). */
const connectionFile = (workspace: string) => path.join(workspace, ".board", "harness.json");
function replyLanguageOf(workspace: string): string {
  try { const c = JSON.parse(readFileSync(connectionFile(workspace), "utf8")); return isReplyLanguage(c?.replyLanguage) ? c.replyLanguage : ""; } catch { return ""; }
}
function setReplyLanguage(workspace: string, value: unknown) {
  if (value !== "" && value !== null && !isReplyLanguage(value)) throw new Error("Choose a supported reply language.");
  let c: Record<string, unknown>;
  try { c = JSON.parse(readFileSync(connectionFile(workspace), "utf8")); } catch { throw new Error("Connect an AI account to this workspace first."); }
  if (value) c.replyLanguage = value; else delete c.replyLanguage;
  atomicWrite(connectionFile(workspace), JSON.stringify(c, null, 2) + "\n");
}

export async function handleWorkspaceSettings(req: Request, root: string, names: string[], owner: () => boolean): Promise<Response | null> {
  const m = /^\/api\/rays\/([\w.-]+)\/settings$/.exec(new URL(req.url).pathname);
  if (!m) return null;
  const json = (d: unknown, status = 200) => Response.json(d, { status, headers: { "cache-control": "no-store" } });
  if (!names.includes(m[1]!)) return json({ error: "Workspace not found." }, 404);
  const dir = path.join(root, m[1]!);
  if (req.method === "GET") return json({ ...readWorkspaceSettings(dir), replyLanguage: replyLanguageOf(dir) });
  if (req.method === "DELETE") {
    if (!owner() || memberName(req)) return json({ error: "Only the owner deletes a workspace." }, 403);
    const asked = await req.json().catch(() => null) as { confirm?: unknown } | null;
    if (asked?.confirm !== m[1]) return json({ error: "Type the workspace's name to delete it." }, 400);
    try { const { deleteWorkspace } = await import("./workspace-delete.ts"); return json(deleteWorkspace(root, m[1]!)); } catch (e) { return json({ error: (e as Error).message }, 409); }
  }
  if (req.method !== "PUT" && req.method !== "POST") return json({ error: "method not allowed" }, 405);
  if (!owner()) return json({ error: "owner only" }, 403);
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Send the settings to change." }, 400);
  try {
    const { replyLanguage, ...rest } = body as Record<string, unknown>;
    if (replyLanguage !== undefined) setReplyLanguage(dir, replyLanguage);
    return json({ ...(Object.keys(rest).length ? writeWorkspaceSettings(dir, rest) : readWorkspaceSettings(dir)), replyLanguage: replyLanguageOf(dir) });
  }
  catch (e) { return json({ error: (e as Error).message }, 400); }
}
