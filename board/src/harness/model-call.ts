/** Owner 23 Dec: how the board calls a model outside a routed chat turn (checks, the check writer, choosing a project, the
 * connection test). The subscription the workspace uses decides; a custom URL never falls back to a login on this computer. */
import {
  callLLM,
  type CallOptions,
  type JsxAiNode,
  type LLMResponse,
} from "jsx-ai";
import { profiles } from "./chat-models.ts";
import { createChatGPTPlanCall } from "./chatgpt-responses.ts";
import { callClaudeCode } from "./claude-code.ts";
import { callCustomUrl } from "./custom-url-call.ts";
import {
  isCustomId,
  customModel,
  customModels,
  customUrl,
} from "./custom-urls.ts";
import { usesClaudeCode, type HarnessConfig } from "./provider.ts";
import { subscriptionInUse } from "./subscriptions.ts";

type Provider = Pick<HarnessConfig, "provider" | "auth">;
export const customInUse = (
  provider: HarnessConfig["provider"],
  workspace?: string,
) => customUrl(subscriptionInUse(provider, workspace));
/** The model such a call really runs on: a custom URL that lacks the wanted one answers with its first of the same kind. */
export function modelInUse(cfg: Provider, model: string, workspace?: string) {
  const row = customInUse(cfg.provider, workspace);
  return row
    ? ((customModel(row, model) ?? customModels(row, cfg.provider)[0])?.id ??
        model)
    : model;
}
export function modelCall(
  cfg: Provider,
  workspace?: string,
): (prompt: JsxAiNode, options?: CallOptions) => Promise<LLMResponse> {
  if (cfg.provider === "codex")
    return async (prompt, options = {}) => {
      const [profile] = await profiles(
        workspace ?? "",
        { ...cfg, model: String(options.model ?? "") },
        true,
      );
      if (!profile)
        throw Error(
          "No authorized ChatGPT subscription. Check the workspace connection.",
        );
      if (isCustomId(profile.id))
        return callCustomUrl(profile.id, prompt, {
          ...options,
          model: modelInUse(cfg, String(options.model ?? ""), workspace),
        });
      return createChatGPTPlanCall({ account: profile.id })(prompt, options);
    };
  const row = customInUse(cfg.provider, workspace);
  if (row)
    return (prompt, options = {}) =>
      callCustomUrl(row.id, prompt, {
        ...options,
        model: modelInUse(cfg, String(options.model ?? ""), workspace),
      });
  return usesClaudeCode(cfg)
    ? (prompt, options) =>
        callClaudeCode(
          prompt,
          options,
          undefined,
          workspace ? subscriptionInUse("claude", workspace) : undefined,
        )
    : callLLM;
}
