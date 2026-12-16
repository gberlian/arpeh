// Owner 7 Dec: the Context window shows the whole request the next turn sends: the context file, the system
// instructions and the tool definitions. Both come from jsx-ai's previewRequest on the same prompt and call options a
// turn uses (projectChatRequest + projectChatOptions), never from a parallel copy.
import { extract, previewRequest, type FragmentNode, type RequestToolPreview } from "jsx-ai";
import { usesChatGPTPlan, usesClaudeCode, type HarnessConfig } from "./provider.ts";
import { chatGPTRequest } from "./chatgpt-responses.ts";
import { projectChatOptions, projectChatRequest } from "./project-chat-prompt.ts";
import { CHARS_PER_TOKEN } from "../workspace-settings.ts";

export type RequestTokens = { context: number; instructions: number; tools: number; total: number };
export type NextRequest = {
  provider: string; model: string | null; system: string;
  /** System text jsx-ai adds by itself (already in `system`): the Claude Code introduction for that login. */
  added: { text: string; reason: string }[];
  tools: (Omit<RequestToolPreview, "schema"> & { schema: object; tokens: number })[];
  tokens: RequestTokens;
};

const estimate = (text: string) => Math.ceil(text.length / CHARS_PER_TOKEN);

/** callOptions sets process-wide jsx-ai settings (prompt cache, Claude Code login, relay) for a turn's own process;
 * the preview reads them the same way and puts the server's environment back afterwards. */
const PREVIEW_ENV = ["JSX_AI_PROMPT_CACHE", "JSX_AI_ANTHROPIC_AUTH", "JSX_AI_ANTHROPIC_BASE_URL"];

export function nextRequest(system: string, tools: FragmentNode, context: string, cfg: HarnessConfig, checkout: string): NextRequest {
  const saved = PREVIEW_ENV.map(name => [name, process.env[name]] as const);
  try {
    const options = projectChatOptions(cfg, checkout);
    const prompt = projectChatRequest(system, tools, context, "");
    const preview = usesChatGPTPlan(cfg) ? (() => {
      const { prepared } = chatGPTRequest(prompt, options.model ?? cfg.model, checkout, cfg.effort);
      return { provider:"openai", model:options.model ?? cfg.model, system:prepared.system ?? "", added:[],
        tools:prepared.tools.map(t => ({name:t.name,description:t.description,schema:t.parameters})) };
    })() : usesClaudeCode(cfg) ? (() => {
      const prepared = extract(prompt);
      return { provider:"anthropic", model:options.model ?? cfg.model, system:prepared.system ?? "", added:[],
        tools:prepared.tools.map(t => ({ name:t.name, description:t.description, schema:t.parameters })) };
    })() : previewRequest(prompt, options);
    const withTokens = preview.tools.map(tool => ({ ...tool, tokens: estimate(JSON.stringify({ name: tool.name, description: tool.description, input_schema: tool.schema })) }));
    const instructions = estimate(preview.system), toolTokens = withTokens.reduce((sum, tool) => sum + tool.tokens, 0), ctx = estimate(context);
    return { provider: preview.provider, model: preview.model, system: preview.system, added: preview.added ?? [], tools: withTokens,
      tokens: { context: ctx, instructions, tools: toolTokens, total: ctx + instructions + toolTokens } };
  } finally {
    for (const [name, value] of saved) if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
}
