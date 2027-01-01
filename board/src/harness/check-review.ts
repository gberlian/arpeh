import path from "node:path";
import type { JsxAiNode, CallOptions, LLMResponse } from "jsx-ai";
import { profiles, comparableModels, type Profile } from "./chat-models";
import { modelCall, modelInUse, customInUse } from "./model-call";
import { callOptions, type HarnessConfig } from "./provider";
import { isCustomId } from "./custom-urls";
import { callCustomUrl } from "./custom-url-call";
import { callClaudeCode } from "./claude-code";
import { createChatGPTPlanCall } from "./chatgpt-responses";
import { quotaOutOf, turnRouter } from "./turn-routing";

type Ask = (
  p: Profile,
  prompt: JsxAiNode,
  options: CallOptions,
) => Promise<LLMResponse>;
const ask: Ask = (p, prompt, options) => {
  if (isCustomId(p.id)) return callCustomUrl(p.id, prompt, options);
  if (p.provider === "codex")
    return createChatGPTPlanCall({ account: p.id })(prompt, options);
  return callClaudeCode(prompt, options, undefined, p.id);
};

/** Only route the independent call, never the command or a verdict. No chat history, tools or changes to the sign-in.
 * A pinned endpoint is not permission to send a proposed command to a different destination. */
export async function reviewCall(
  root: string,
  ray: string,
  saved: HarnessConfig,
  model: string,
  prompt: JsxAiNode,
  signal: AbortSignal,
  invoke: Ask = ask,
) {
  const cfg = { ...saved, model: modelInUse(saved, model, ray) };
  const options = (want: HarnessConfig): CallOptions => ({
    ...callOptions(want),
    model: want.model,
    timeoutMs: 60_000,
    signal,
    codex: { workingDirectory: path.join(root, ray), sandboxMode: "read-only" },
  });
  const custom = customInUse(cfg.provider, ray);
  if (!custom && (cfg.auth === "apikey" || cfg.auth === "relay"))
    return modelCall(cfg, ray)(prompt, options(cfg));
  const pool =
    (want: HarnessConfig, configured = false) =>
    async () =>
      (await profiles(ray, want, configured)).filter((p) =>
        custom ? p.id === custom.id : !isCustomId(p.id),
      );
  const route = turnRouter(ray, cfg, true, undefined, () => {}, {
    pool: pool(cfg, true),
    independentReview: true,
    slowdown: [1500],
    other: async () =>
      custom || process.env.BOARD_CHECK_MODEL
        ? []
        : (await comparableModels(root, ray, saved, cfg, true))
            .filter(({ cfg: next }) => next.provider !== cfg.provider)
            .map((next) => ({ ...next, pool: pool(next.cfg) })),
  });
  return route(
    (profile, want) => invoke(profile, prompt, options(want)),
    signal,
  );
}

/** Provider errors can contain a command, credentials or a private address. Only return known reasons. */
export function reviewFailure(error: unknown, signal: AbortSignal) {
  const quota = quotaOutOf(error);
  if (quota?.slow) return "The reviewer was rate limited. Try again shortly.";
  if (quota)
    return (
      "The authorized reviewers are out of quota." +
      (quota.guessed
        ? " Try again later."
        : " Try again after " + new Date(quota.until).toISOString() + ".")
    );
  if (
    signal.aborted ||
    (error instanceof Error &&
      (error.name === "TimeoutError" || error.message === "Reviewer timeout"))
  )
    return "The independent review timed out. Try again.";
  if (
    error instanceof Error &&
    error.message.startsWith("No authorized subscription")
  )
    return "No authorized subscription can review this check. Check workspace Settings.";
  return "The independent reviewer could not answer. Check the workspace connection and try again.";
}
