import type { ReplyLanguage } from "./reply-language.ts";
/** Which login a project's turns use (SPEC "One project, one provider"). .board/harness.json:
 * { "provider": "claude" | "codex", "auth": "relay" | "oauth" | "chatgpt-plan" | "apikey", "model": "..." }.
 * Claude: the Anthropic Messages API, signed with this machine's Claude Code login, straight to Anthropic when auth is
 * "oauth", or through a local relay when auth is "relay" and HARNESS_RELAY_URL names it. GPT: "codex" is the persisted provider id;
 * every subscription uses Responses, including workspaces saved before the direct connection. */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import type { CallOptions } from "jsx-ai";

export const THINKING_EFFORTS = [
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "ultra",
] as const;
export type ThinkingEffort = (typeof THINKING_EFFORTS)[number];
/** The levels Claude Code accepts (claude --effort). */
export const CLAUDE_CODE_EFFORTS: ThinkingEffort[] = [
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
];
export const isThinkingEffort = (value: unknown): value is ThinkingEffort =>
  THINKING_EFFORTS.some((effort) => effort === value);
export type HarnessConfig = {
  provider: "claude" | "codex";
  auth: "relay" | "oauth" | "apikey" | "chatgpt-plan";
  model: string;
  effort?: ThinkingEffort;
  codexModelBeforePlan?: string;
  wakeMinutes?: number;
  replyLanguage?: ReplyLanguage;
  workflow?: "delivery";
};
export const usesChatGPTPlan = (
  cfg: Pick<HarnessConfig, "provider" | "auth">,
) => cfg.provider === "codex" && cfg.auth === "chatgpt-plan";
export const claudeCredentialsFile = () =>
  process.env.JSX_AI_CLAUDE_CREDENTIALS ||
  `${process.env.USERPROFILE || process.env.HOME}/.claude/.credentials.json`;
/** A Claude subscription is used only through Anthropic's own program (claude-program.ts). */
export const usesClaudeCode = (cfg: Pick<HarnessConfig, "provider" | "auth">) =>
  cfg.provider === "claude" &&
  (cfg.auth === "oauth" || (cfg.auth === "relay" && !RELAY));
export type Connection = { ok: boolean; model: string; detail: string };

/** The relay for auth "relay": HARNESS_RELAY_URL, else the endpoint Claude Code itself is configured with
 * (ANTHROPIC_BASE_URL in the environment or in ~/.claude/settings.json "env"), so a machine whose Claude Code goes
 * through a relay sends the board's turns the same way without extra settings. */
function relayUrl(): string {
  if (process.env.HARNESS_RELAY_URL) return process.env.HARNESS_RELAY_URL;
  if (process.env.ANTHROPIC_BASE_URL) return process.env.ANTHROPIC_BASE_URL;
  try {
    const v = JSON.parse(
      readFileSync(
        path.join(
          process.env.CLAUDE_CONFIG_DIR ||
            path.join(
              process.env.USERPROFILE || process.env.HOME || "",
              ".claude",
            ),
          "settings.json",
        ),
        "utf8",
      ),
    )?.env?.ANTHROPIC_BASE_URL;
    if (typeof v === "string") return v;
  } catch {}
  return "";
}
export const RELAY = relayUrl();
export const CLAUDE_DEFAULT = "claude-sonnet-5-6";
export const legacyGPT = (model: unknown) =>
  typeof model === "string" && /^gpt-5\.6(?:[-.]|$)/i.test(model);
export const CODEX_DEFAULT =
  process.env.HARNESS_CODEX_MODEL && !legacyGPT(process.env.HARNESS_CODEX_MODEL)
    ? process.env.HARNESS_CODEX_MODEL
    : "gpt-6.2-sol";
export const currentGPTModel = (model: string | undefined) =>
  model && !legacyGPT(model) ? model : CODEX_DEFAULT;

// Responses publishes these controls for its GPT-6 family. Device accounts also publish per-model levels.
export function responsesEfforts(model: string): ThinkingEffort[] {
  if (!/^gpt-6(?:\.\d+)?-/i.test(model)) return [];
  return [
    ...(/^(gpt-6\.1-terra|gpt-6-luna)$/.test(model) ? ["none" as const] : []),
    "low",
    "medium",
    "high",
    "xhigh",
    "max",
  ];
}

/** Ultra was a level of the Codex program. ChatGPT itself refuses a request that names it; its highest level is max. */
export const responsesEffort = (effort: unknown) =>
  effort === "ultra" ? "max" : effort;

export function readConfig(
  raysRoot: string,
  ray: string,
): HarnessConfig | null {
  const f = path.join(raysRoot, ray, ".board", "harness.json");
  if (!existsSync(f)) return null;
  try {
    const c: HarnessConfig = JSON.parse(readFileSync(f, "utf8"));
    if (c.provider === "codex" && legacyGPT(c.model))
      return { ...c, model: currentGPTModel(c.model), effort: undefined };
    return c.provider === "claude" || c.provider === "codex" ? c : null;
  } catch {
    return null;
  }
}

/** Demo fleet 2 Dec: jsx-ai sends max_tokens 4000 by default; a worker writing a report in one write_file call was cut
 * off, the tool arrived with no arguments and the attempt wrote nothing. */
const MAX_OUT = 32_000;
/** Sets the process-wide jsx-ai settings for a Claude call and returns the call options. */
export function callOptions(cfg: HarnessConfig): CallOptions {
  if (cfg.provider === "codex")
    return {
      runtime: "api",
      provider: "openai",
      model: currentGPTModel(cfg.model),
      ...(isThinkingEffort(cfg.effort) && !legacyGPT(cfg.model)
        ? {
            codex: {
              modelReasoningEffort: cfg.effort as NonNullable<
                CallOptions["codex"]
              >["modelReasoningEffort"],
            },
          }
        : {}),
    };
  process.env.JSX_AI_PROMPT_CACHE = "1";
  if (cfg.auth === "apikey") {
    delete process.env.JSX_AI_ANTHROPIC_AUTH;
    delete process.env.JSX_AI_ANTHROPIC_BASE_URL;
    return {
      model: cfg.model || CLAUDE_DEFAULT,
      apiKey: process.env.ANTHROPIC_API_KEY ?? "",
      maxTokens: MAX_OUT,
    };
  }
  process.env.JSX_AI_ANTHROPIC_AUTH = "claude-code";
  if (cfg.auth === "relay" && RELAY)
    process.env.JSX_AI_ANTHROPIC_BASE_URL = RELAY;
  else delete process.env.JSX_AI_ANTHROPIC_BASE_URL;
  return {
    model: cfg.model || CLAUDE_DEFAULT,
    apiKey: "claude-code-login",
    maxTokens: MAX_OUT,
    ...(cfg.effort && CLAUDE_CODE_EFFORTS.includes(cfg.effort)
      ? {
          codex: {
            modelReasoningEffort: cfg.effort as NonNullable<
              CallOptions["codex"]
            >["modelReasoningEffort"],
          },
        }
      : {}),
  };
}

export async function testConnection(
  cfg: HarnessConfig,
  timeoutMs?: number,
  workspace?: string,
): Promise<Connection> {
  const { modelCall, modelInUse } = await import("./model-call.ts");
  const { jsx } = (await import("jsx-ai/jsx-runtime")) as any;
  const opts = callOptions(cfg);
  opts.model = modelInUse(cfg, String(opts.model), workspace);
  try {
    const prompt = jsx("prompt", {
      children: [
        jsx("system", { children: "Reply with the single word OK." }),
        jsx("message", { role: "user", children: "Connection test." }),
      ],
    });
    const r = await modelCall(cfg, workspace)(prompt, { ...opts, timeoutMs });
    const text = String(r?.text ?? "").trim();
    return {
      ok: !!text,
      model: String(opts.model),
      detail: text ? `answered "${text.slice(0, 40)}"` : "empty answer",
    };
  } catch (e) {
    return {
      ok: false,
      model: String(opts.model),
      detail: (e instanceof Error ? e.message : String(e)).slice(0, 300),
    };
  }
}
