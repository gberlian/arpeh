import { openingBlocks } from "./opening-blocks.ts";
import { silence } from "./awake.ts";
import { systemKills } from "./command-guard.ts";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { noteQuota, parseQuota } from "./subscription-usage.ts";
import { claudeProgram, claudeProgramReady } from "./claude-program.ts";
import { isCustomId } from "./custom-urls.ts";
import {
  applySubscriptionEnv,
  subscriptionEnv,
  subscriptionInUse,
  workspaceOfFolder,
} from "./subscriptions.ts";
import type {
  CallOptions,
  JsonObject,
  JsxAiNode,
  LLMResponse,
  ToolCall,
} from "jsx-ai";

type CliUsage = {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
  output_tokens_details?: { thinking_tokens?: number };
};

/** What the model has produced so far in one reply: the provider's estimate of thinking tokens and the text written. */
export type ModelProgress = {
  thinkingTokens: number;
  chars: number;
  text: string;
};

/** The reply text inside a still-incomplete {"text": "...", "calls": [...]} answer. */
export function partialText(json: string): string {
  const m = /"text"\s*:\s*"((?:[^"\\]|\\.)*)/.exec(json);
  if (!m) return "";
  let body = m[1]!;
  for (let i = 0; i < 6; i++) {
    try {
      return JSON.parse('"' + body + '"') as string;
    } catch {
      body = body.slice(0, -1);
    }
  }
  return "";
}

// Owner 10 Dec ("Thinking · 5 min 26 s - how can i be sure its actually doing something"): the reply is read as it
// streams, so the chat can show the thinking-token estimate and the text written so far.
async function readOutput(
  stream: ReadableStream<Uint8Array>,
  onProgress?: (p: ModelProgress) => void,
  onChunk?: () => void,
) {
  if (!onProgress && !onChunk) return new Response(stream).text();
  const decoder = new TextDecoder();
  let output = "",
    rest = "",
    json = "",
    text = "",
    thinking = 0;
  for await (const chunk of stream as unknown as AsyncIterable<Uint8Array>) {
    const piece = decoder.decode(chunk, { stream: true });
    onChunk?.();
    output += piece;
    rest += piece;
    const lines = rest.split("\n");
    rest = lines.pop() ?? "";
    let changed = false;
    for (const line of lines) {
      if (
        !line.includes('"thinking_tokens"') &&
        !line.includes('"content_block_delta"')
      )
        continue;
      try {
        const e = JSON.parse(line);
        if (e.type === "system" && e.subtype === "thinking_tokens") {
          thinking = Number(e.estimated_tokens) || thinking;
          changed = true;
        }
        const d = e.event?.delta;
        if (d?.type === "text_delta") {
          text += d.text ?? "";
          changed = true;
        } else if (d?.type === "input_json_delta") {
          json += d.partial_json ?? "";
          changed = true;
        }
      } catch {
        /* Not a progress line. */
      }
    }
    if (changed && onProgress) {
      try {
        onProgress({
          thinkingTokens: thinking,
          chars: text.length + json.length,
          text: text || partialText(json),
        });
      } catch {}
    }
  }
  return output;
}

/** Owner 29 Dec: the kernel ended Claude because memory ran out, and the reply blamed the sign-in. */
export class MemoryOut extends Error {
  constructor() {
    super(
      "Memory ran out on the board's machine, so the system ended Claude before it replied.",
    );
  }
}
export function memoryOut(error: unknown): boolean {
  for (let e = error, i = 0; e && i < 5; e = (e as Error).cause, i++)
    if (e instanceof MemoryOut) return true;
  return false;
}
/** How many programs of the board's service the system ended for memory; a stand-in replaces it in tests. */
export const memoryKills = { count: systemKills };

async function runClaudeCode(
  input: string,
  args: string[],
  signal: AbortSignal,
  cwd?: string,
  onProgress?: (p: ModelProgress) => void,
  workspace = workspaceOfFolder(cwd),
  onChunk?: () => void,
  account?: string,
) {
  // The workspace's own subscription, else the board default (owner 10 Dec). A named account always wins, also in a pinned turn:
  // owner 19 Dec, every row of Subscriptions showed the same usage because each reading ran on the pinned sign-in.
  const {
    ANTHROPIC_API_KEY: _apiKey,
    ANTHROPIC_AUTH_TOKEN: _authToken,
    ...env
  } = account !== undefined
    ? subscriptionEnv("claude", account)
    : process.env.APETOWN_PIN_SUBSCRIPTIONS === "1"
      ? process.env
      : applySubscriptionEnv({ ...process.env }, workspace);
  const program = await claudeProgramReady();
  const kills = memoryKills.count();
  const child = Bun.spawn(
    [
      program,
      "-p",
      "--safe-mode",
      "--no-session-persistence",
      "--tools",
      "",
      "--strict-mcp-config",
      "--input-format",
      "stream-json",
      "--output-format",
      "stream-json",
      "--verbose",
      ...(onProgress ? ["--include-partial-messages"] : []),
      ...args,
    ],
    {
      cwd,
      // Owner 31 Dec: an agent keeps its cache. Claude Code puts the Git status of the folder before the conversation, so
      // every file an agent changed made the whole context count as new.
      env: { ...env, CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS: "1" },
      stdin: Buffer.from(input),
      stdout: "pipe",
      stderr: "ignore",
      signal,
    },
  );
  const [output, status] = await Promise.all([
    readOutput(child.stdout, onProgress, onChunk),
    child.exited,
  ]);
  if (signal.aborted) throw signal.reason;
  return {
    output,
    status,
    outOfMemory: child.signalCode === "SIGKILL" && memoryKills.count() > kills,
  };
}

export function parseClaudeCodeModels(output: string) {
  for (const line of output.split("\n")) {
    try {
      const event = JSON.parse(line);
      if (
        event.type !== "control_response" ||
        event.response?.request_id !== "apetown-models" ||
        event.response?.subtype !== "success"
      )
        continue;
      const models = new Map<string, { id: string; name: string }>();
      for (const entry of event.response.response?.models ?? []) {
        const id = entry?.resolvedModel ?? entry?.value;
        if (
          entry?.value === "default" ||
          typeof id !== "string" ||
          !/^claude-.+/i.test(id) ||
          models.has(id)
        )
          continue;
        models.set(id, {
          id,
          name: typeof entry.displayName === "string" ? entry.displayName : id,
        });
      }
      return [...models.values()];
    } catch {
      /* Only the matching initialize response contains the catalog. */
    }
  }
  return [];
}

/** The initialize response contains the signed-in CLI's catalog without a model request. */
export async function claudeCodeModels(account?: string) {
  try {
    const input =
      JSON.stringify({
        type: "control_request",
        request_id: "apetown-models",
        request: { subtype: "initialize" },
      }) + "\n";
    const { output, status } = await runClaudeCode(
      input,
      [],
      AbortSignal.timeout(20_000),
      undefined,
      undefined,
      undefined,
      undefined,
      account,
    );
    return status === 0 ? parseClaudeCodeModels(output) : [];
  } catch {
    return [];
  }
}

/** The signed-in Claude Code process proposes tool calls. jsx-ai still drives the conversation and Apetown runs tools. */
export async function callClaudeCode(
  prompt: JsxAiNode,
  options: CallOptions = {},
  onProgress?: (p: ModelProgress) => void,
  account?: string,
  markContext = true,
): Promise<LLMResponse> {
  const cwd = options.codex?.workingDirectory ?? process.cwd();
  // Owner 23 Dec: a custom URL is never answered by the Claude Code sign-in on this computer.
  // It also wins over a sign-in pinned in the environment this process inherited.
  const inUse = subscriptionInUse("claude", workspaceOfFolder(cwd));
  const chosen =
    account ??
    (isCustomId(inUse)
      ? inUse
      : process.env.APETOWN_PIN_SUBSCRIPTIONS === "1"
        ? process.env.APETOWN_CLAUDE_SUBSCRIPTION
        : inUse);
  if (isCustomId(chosen))
    return (await import("./custom-url-call.ts")).callCustomUrl(
      chosen,
      prompt,
      options,
      onProgress,
    );
  // Loaded here: the installer reaches this file before the packages are installed.
  const { extract } = await import("jsx-ai");
  const prepared = extract(prompt);
  const tools = prepared.tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    parameters: tool.parameters,
  }));
  const args: string[] = [];
  if (options.model) args.push("--model", options.model);
  // Owner 10 Dec: the thinking-effort switch next to the model applies to Claude too.
  const effort = options.codex?.modelReasoningEffort as string | undefined;
  if (effort && ["low", "medium", "high", "xhigh", "max"].includes(effort))
    args.push("--effort", effort);
  if (tools.length)
    args.push(
      "--json-schema",
      JSON.stringify({
        type: "object",
        additionalProperties: false,
        required: ["text", "calls"],
        properties: {
          text: { type: "string" },
          calls: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["name", "args"],
              properties: {
                name: { type: "string", enum: tools.map((tool) => tool.name) },
                args: {
                  type: "string",
                  description:
                    "Tool arguments as a JSON object encoded as a string.",
                },
              },
            },
          },
        },
      }),
    );
  const intro = [
    prepared.system,
    tools.length
      ? "Apetown executes the tools listed below. They are not your own tools: never call one directly, propose each call in calls and wait for its results. When ready to reply, use text and an empty calls array. Use the tool results already provided." +
        "\nTools:\n" +
        JSON.stringify(tools)
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  const content: JsonObject[] = intro ? [{ type: "text", text: intro }] : [];
  for (const message of prepared.messages) {
    const role =
      message.role === "tool"
        ? "Tool result for " +
          message.toolName +
          (message.isError ? " (failed)" : "")
        : message.role === "assistant"
          ? "Previous assistant response"
          : "User";
    const calls =
      message.role === "assistant" && message.toolCalls?.length
        ? "\nTool calls: " +
          JSON.stringify(
            message.toolCalls.map(({ id, name, args }) => ({ id, name, args })),
          )
        : "";
    const said = role + ":\n" + message.content + calls,
      opening =
        markContext && role === "User" && message === prepared.messages[0]
          ? openingBlocks(said)
          : { context: [], rest: said };
    opening.context.forEach((part, i) =>
      content.push({
        type: "text",
        text: part,
        ...(i === opening.context.length - 1
          ? { cache_control: { type: "ephemeral", ttl: "1h" } }
          : {}),
      }),
    );
    content.push({ type: "text", text: opening.rest });
    for (const image of message.attachments ?? []) {
      const file = path.resolve(cwd, image.path);
      // Owner 10 Dec: two turns died because a viewed screenshot was deleted before a later step re-read it.
      let size = -1;
      try {
        size = statSync(file).size;
      } catch {}
      if (size < 0) {
        content.push({
          type: "text",
          text:
            "(The image " +
            path.basename(file) +
            " was shown earlier and has since been deleted.)",
        });
        continue;
      }
      if (size > 8 * 1024 * 1024)
        throw Error("The image is too large for Claude.");
      content.push({
        type: "image",
        source: {
          type: "base64",
          media_type: image.mimeType ?? "image/png",
          data: readFileSync(file).toString("base64"),
        },
      });
    }
  }
  const input =
    JSON.stringify({ type: "user", message: { role: "user", content } }) + "\n";
  // Owner 11 Dec ("why timed out?"): a long answer that is still being written is not stopped. The limit counts
  // silence: every piece of output restarts it, and the turn's own time limit still bounds the whole turn.
  const limitMs = options.timeoutMs ?? 120_000,
    idle = new AbortController();
  const quiet = silence(
    limitMs,
    (error) => idle.abort(error),
    () =>
      Error(
        "The AI model sent nothing for " +
          Math.max(1, Math.round(limitMs / 60_000)) +
          " min, so this answer was stopped. What it changed so far is kept.",
      ),
  );
  const signal = options.signal
    ? AbortSignal.any([idle.signal, options.signal])
    : idle.signal;
  const { output, status, outOfMemory } = await runClaudeCode(
    input,
    args,
    signal,
    cwd,
    onProgress,
    undefined,
    quiet.heard,
    account,
  )
    .catch((error) => {
      if (signal.aborted) throw signal.reason;
      throw Error(
        claudeProgram()
          ? "Claude could not start on the board's machine. Try again."
          : (error as Error).message,
      );
    })
    .finally(quiet.end);
  noteQuota(
    output,
    undefined,
    account ||
      process.env.APETOWN_CLAUDE_SUBSCRIPTION ||
      subscriptionInUse("claude", workspaceOfFolder(cwd)),
  );
  const result = output
    .split("\n")
    .reverse()
    .find((line) => line.includes('"type":"result"'));
  if (!result && outOfMemory) throw new MemoryOut();
  if (!result)
    throw Error(
      "Claude stopped before returning a reply. Check its sign-in in Subscriptions.",
    );
  const raw = JSON.parse(result);
  if (status || raw.is_error) {
    // Claude Code sets cache marks of its own. When ours does not fit beside them, the request goes without it.
    if (markContext && /cache_control/.test(String(raw.result ?? "")))
      return callClaudeCode(prompt, options, onProgress, account, false);
    // Owner 21 Dec: a subscription out of quota is told apart, so the chat waits for it instead of dropping its messages.
    const quota = parseQuota(output);
    if (
      (quota &&
        (quota.status === "rejected" ||
          quota.windows.some((w) => w.status === "rejected"))) ||
      /usage limit|limit reached|out of (usage|credits)/i.test(
        String(raw.result ?? ""),
      )
    )
      throw Error("The Claude subscription reached its usage limit.");
    throw Error(
      "Claude could not reply. Check its local login in Subscriptions, its model access, or its remaining usage.",
    );
  }

  const toolCalls: ToolCall[] = [];
  const answer = tools.length
    ? raw.structured_output
    : { text: raw.result, calls: [] };
  if (
    !answer ||
    typeof answer.text !== "string" ||
    !Array.isArray(answer.calls)
  )
    throw Error("Claude returned an incomplete response.");
  // Owner 20 Dec: a workspace agent turn said "the board tool wasn't available": the model had called the tools directly
  // (the CLI refused each one) and then sent no calls. Those attempted calls are the step's calls.
  const attempted = answer.calls.length
    ? null
    : attemptedCalls(
        output,
        tools.map((tool) => tool.name),
      );
  if (attempted?.calls.length) {
    answer.calls = attempted.calls;
    answer.text = attempted.text;
  }
  for (const call of answer.calls) {
    if (
      !call ||
      !tools.some((tool) => tool.name === call.name) ||
      typeof call.args !== "string"
    )
      throw Error("Claude requested an unavailable tool.");
    // Owner 19 Dec: arguments that do not parse (usually a response cut off mid-call) go back to the model as that tool's error instead of ending the turn.
    let input: JsonObject;
    try {
      input = parseToolArgs(call.args) as JsonObject;
    } catch (error) {
      input = {
        invalid_arguments:
          (error as Error).message +
          ". The arguments (" +
          call.args.length +
          " characters) were probably cut off: send this call again in smaller parts.",
      };
    }
    if (!input || typeof input !== "object" || Array.isArray(input))
      throw Error("Claude returned invalid tool arguments.");
    toolCalls.push({ name: call.name, args: input });
  }
  const usage = raw.usage as CliUsage | undefined;
  const cached = usage?.cache_read_input_tokens ?? 0,
    written = usage?.cache_creation_input_tokens ?? 0;
  return {
    text: answer.text,
    toolCalls,
    raw,
    ...(usage
      ? {
          usage: {
            inputTokens: (usage.input_tokens ?? 0) + cached + written,
            outputTokens: usage.output_tokens ?? 0,
            cacheReadTokens: cached,
            cacheWriteTokens: written,
            thinkingTokens: usage.output_tokens_details?.thinking_tokens,
          },
        }
      : {}),
  };
}

/** The board's tools the model called directly in Claude Code's stream (each refused there), with its text before them. */
export function attemptedCalls(output: string, names: string[]) {
  const calls: { name: string; args: string }[] = [],
    seen = new Set<string>(),
    text: string[] = [];
  for (const line of output.split(String.fromCharCode(10))) {
    if (!line.includes('"type":"assistant"')) continue;
    try {
      const event = JSON.parse(line);
      if (event.type !== "assistant") continue;
      for (const block of event.message?.content ?? []) {
        if (block?.type === "text" && !calls.length && block.text)
          text.push(block.text);
        if (block?.type !== "tool_use" || !names.includes(block.name)) continue;
        const args = JSON.stringify(block.input ?? {});
        if (!seen.has(block.name + args)) {
          seen.add(block.name + args);
          calls.push({ name: block.name, args });
        }
      }
    } catch {
      /* Not an assistant message. */
    }
  }
  return { calls, text: text.join(String.fromCharCode(10)) };
}

/** Owner 18 Dec ("wtf is this"): a turn died on "Invalid escape character ?" because the model put a backslash before a
 * character JSON does not escape (a regex inside a shell command). Such a backslash is read as a literal backslash. */
export function parseToolArgs(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    const repaired = text.replace(/\\([\s\S])/g, (pair, c: string) =>
      '"\\/bfnrtu'.includes(c) ? pair : "\\\\" + c,
    );
    try {
      return JSON.parse(repaired);
    } catch {
      throw Error(
        "Claude returned tool arguments that are not valid JSON: " +
          (error as Error).message,
      );
    }
  }
}

/** A one-word reply from the smallest model: Claude Code reports the subscription quota with every reply. */
export async function probeClaudeCodeQuota(workspace?: string) {
  const input =
    JSON.stringify({
      type: "user",
      message: {
        role: "user",
        content: [{ type: "text", text: "Reply with the single word ok." }],
      },
    }) + "\n";
  try {
    const account = subscriptionInUse("claude", workspace);
    if (isCustomId(account)) return null;
    const { output } = await runClaudeCode(
      input,
      ["--model", "claude-haiku-5-5"],
      AbortSignal.timeout(15000),
      undefined,
      undefined,
      workspace,
      undefined,
      account,
    );
    return noteQuota(output, undefined, account);
  } catch {
    return null;
  }
}

/** Owner 18 Dec: one subscription's quota, read with a one-word reply on that subscription (the Subscriptions window). */
export async function probeClaudeCodeQuotaOf(account: string) {
  const input =
    JSON.stringify({
      type: "user",
      message: {
        role: "user",
        content: [{ type: "text", text: "Reply with the single word ok." }],
      },
    }) + String.fromCharCode(10);
  try {
    const { output } = await runClaudeCode(
      input,
      ["--model", "claude-haiku-5-5"],
      AbortSignal.timeout(15000),
      undefined,
      undefined,
      undefined,
      undefined,
      account,
    );
    return noteQuota(output, undefined, account);
  } catch {
    return null;
  }
}
