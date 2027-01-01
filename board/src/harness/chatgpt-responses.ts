import { settled, silence } from "./awake.ts";
import { setTimeout as sleep } from "node:timers/promises";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import {
  extract,
  type CallOptions,
  type JsonObject,
  type JsxAiNode,
  type LLMResponse,
  type MessageAttachment,
  type ToolCall,
} from "jsx-ai";
import { chatGPTAccessToken, OPENAI_RESOURCE } from "./chatgpt-plan.ts";
import {
  accountHome,
  accountRequest,
  accountResponses,
} from "./chatgpt-account.ts";
import { responsesEffort, responsesEfforts } from "./provider.ts";
import { RefusedRequest } from "./model-fetch.ts";
import type { ModelProgress } from "./claude-code.ts";

const endpoint = OPENAI_RESOURCE + "/responses";
const namespace = "apetown";

function imageParts(
  images: readonly MessageAttachment[] | undefined,
  cwd: string,
): JsonObject[] {
  return (images ?? []).flatMap((image): JsonObject[] => {
    const file = path.resolve(cwd, image.path);
    // Owner 10 Dec: a viewed screenshot deleted later in the turn must not end the turn.
    let size = -1;
    try {
      size = statSync(file).size;
    } catch {}
    if (size < 0)
      return [
        {
          type: "input_text",
          text:
            "(The image " +
            path.basename(file) +
            " was shown earlier and has since been deleted.)",
        },
      ];
    if (size > 8 * 1024 * 1024)
      throw Error("The image is too large for the ChatGPT request.");
    return [
      {
        type: "input_image",
        detail: "auto",
        image_url:
          "data:" +
          (image.mimeType ?? "image/png") +
          ";base64," +
          readFileSync(file).toString("base64"),
      },
    ];
  });
}

export function chatGPTRequest(
  prompt: JsxAiNode,
  model: string,
  cwd = process.cwd(),
  effort?: unknown,
) {
  const prepared = extract(prompt),
    level = responsesEffort(effort);
  const input = prepared.messages.flatMap((message): JsonObject[] => {
    if (message.role === "tool") {
      const images = imageParts(message.attachments, cwd);
      return [
        {
          type: "function_call_output",
          call_id: message.toolCallId,
          output: images.length
            ? [{ type: "input_text", text: message.content }, ...images]
            : message.content,
        },
      ];
    }
    if (message.role === "assistant") {
      const previous =
        message.toolCalls?.[0]?.providerMetadata?.responses?.output;
      if (Array.isArray(previous)) return previous as JsonObject[];
      return [
        ...(message.content
          ? [{ role: "assistant", content: message.content }]
          : []),
        ...(message.toolCalls ?? []).map((call) => ({
          type: "function_call",
          namespace,
          name: call.name,
          call_id: call.id,
          arguments: JSON.stringify(call.args),
        })),
      ];
    }
    return [
      {
        role: "user",
        content: [
          ...(message.content
            ? [{ type: "input_text", text: message.content }]
            : []),
          ...imageParts(message.attachments, cwd),
        ],
      },
    ];
  });
  const body: JsonObject = {
    model,
    ...(prepared.system ? { instructions: prepared.system } : {}),
    input,
    store: false,
    stream: true,
    include: ["reasoning.encrypted_content"],
    ...(typeof level === "string" &&
    responsesEfforts(model).some((value) => value === level)
      ? { reasoning: { effort: level } }
      : {}),
    ...(prepared.tools.length
      ? {
          parallel_tool_calls: true,
          tools: [
            {
              type: "namespace",
              name: namespace,
              description: "Tools executed by Apetown.",
              tools: prepared.tools.map((tool) => ({
                type: "function",
                name: tool.name,
                description: tool.description,
                parameters: tool.parameters as unknown as JsonObject,
                strict: false,
              })),
            },
          ],
        }
      : {}),
  };
  return { prepared, body };
}

type Completed = {
  output?: JsonObject[];
  status?: string;
  usage?: {
    input_tokens: number;
    output_tokens: number;
    input_tokens_details?: { cached_tokens?: number };
    output_tokens_details?: { reasoning_tokens?: number };
  };
};

// A lost transport is different from a provider-declared failure or a cancellation.
/** Owner 23 Dec: the answer broke off, by a lost connection or by ChatGPT itself, before any of it was used. */
export class Interrupted extends Error {}
/** Pauses before the same step is asked again. Its request already holds every finished tool result, so nothing runs twice. */
const RETRY_WAITS = [2_000, 15_000, 60_000];
/** Reasons that would end the same request the same way again. */
const FINAL =
  /invalid|context_length|content_filter|policy|max_output_tokens|unsupported|not_found/i;
const lost = (error: any) =>
  error instanceof TypeError ||
  [
    "ECONNRESET",
    "EPIPE",
    "ConnectionClosed",
    "ConnectionRefused",
    "ECONNREFUSED",
  ].includes(error?.code);
class TruncatedStream extends Interrupted {
  constructor() {
    super("The ChatGPT response ended before completion.");
  }
}

const LIMITED = /rate_limit|usage_limit|insufficient_quota/;
/** A used-up plan (its codes name the usage limit) is told apart from a request to slow down: only the first may change the model. */
const limited = (code: unknown, resetAt?: unknown) =>
  Object.assign(
    Error(
      /usage_limit|insufficient_quota/.test(String(code))
        ? "Your ChatGPT plan reached its usage limit."
        : "ChatGPT is rate limited right now.",
    ),
    { resetAt },
  );

/** ChatGPT's own words, without anything that looks like a key. */
const ownWords = (said: unknown) =>
  (typeof said === "string" ? said : "")
    .replace(/(sk-|eyJ)[A-Za-z0-9._-]+/g, "[hidden]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);

/** A refused request with the reason and code ChatGPT gave. */
function refusal(error: any, status?: number) {
  const code = String(error?.code ?? error?.type ?? ""),
    said = ownWords(error?.message ?? error?.detail),
    content = /invalid_prompt|content_policy|content_filter/.test(code),
    about =
      "(" +
      [status ? "HTTP " + status : "", code].filter(Boolean).join(", ") +
      ")";
  return new RefusedRequest(
    "ChatGPT refused this request " +
      (content ? "because of its content " : "") +
      about +
      (said ? ": " + said : "."),
    (said ? said + " " : "") + about,
    content,
  );
}

async function completedResponse(
  response: Response,
  progress: () => void,
  onProgress?: (p: ModelProgress) => void,
): Promise<Completed> {
  if (!response.body) throw new TruncatedStream();
  const reader = response.body.getReader(),
    decoder = new TextDecoder();
  let buffer = "",
    text = "",
    chars = 0,
    thought = 0;
  // Owner 10 Dec: the chat shows that the model is alive. Thinking counts only when ChatGPT sends it as text.
  function count(type: string | undefined, delta: unknown) {
    if (!onProgress || typeof delta !== "string" || !delta) return;
    if (/^response[.]reasoning(_summary)?_text[.]delta$/.test(type ?? ""))
      thought += delta.length;
    else if (type === "response.output_text.delta") {
      text += delta;
      chars += delta.length;
    } else if (type === "response.function_call_arguments.delta")
      chars += delta.length;
    else return;
    try {
      onProgress({ thinkingTokens: Math.ceil(thought / 4), chars, text });
    } catch {}
  }
  function event(frame: string): Completed | undefined {
    const data = frame
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n");
    if (!data || data === "[DONE]") return;
    const payload = JSON.parse(data) as {
      type?: string;
      response?: Completed;
      delta?: unknown;
    };
    count(payload.type, payload.delta);
    if (
      payload.type === "response.completed" &&
      payload.response &&
      (!payload.response.status || payload.response.status === "completed")
    )
      return payload.response;
    if (
      payload.type === "response.cancelled" ||
      payload.type === "response.canceled"
    )
      throw Error("ChatGPT cancelled this response.");
    if (
      payload.type === "response.failed" ||
      payload.type === "response.incomplete" ||
      payload.type === "error" ||
      payload.type === "response.completed"
    ) {
      const code =
        (payload as any).response?.error?.code ??
        (payload as any).error?.code ??
        (payload as any).code;
      if (LIMITED.test(String(code))) throw limited(code);
      const why = String(
        code ?? (payload as any).response?.incomplete_details?.reason ?? "",
      );
      const error =
          (payload as any).response?.error ?? (payload as any).error ?? payload,
        refused = refusal({ code: why, message: error.message });
      if (refused.content || (FINAL.test(why) && why !== "max_output_tokens"))
        throw refused;
      const reason = ownWords(error.message),
        said =
          "ChatGPT ended this response before it was complete" +
          (why ? " (" + why + ")" : "") +
          (reason ? ": " + reason : ".");
      throw FINAL.test(why) ? Error(said) : new Interrupted(said);
    }
  }
  try {
    for (;;) {
      const chunk = await reader.read().catch((error) => {
        if (error?.name === "AbortError" || error?.name === "TimeoutError")
          throw error;
        if (lost(error)) throw new TruncatedStream();
        throw error;
      });
      if (chunk.value?.byteLength) progress();
      buffer += chunk.done
        ? decoder.decode()
        : decoder.decode(chunk.value, { stream: true });
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop() ?? "";
      for (const frame of frames) {
        const complete = event(frame);
        if (complete) return complete;
      }
      if (chunk.done) {
        try {
          const complete = event(buffer);
          if (complete) return complete;
        } catch (error) {
          // EOF can split the final JSON frame. Never retry a complete error event.
          if (!(error instanceof SyntaxError)) throw error;
        }
        throw new TruncatedStream();
      }
      if (buffer.length > 16 * 1024 * 1024)
        throw Error("The ChatGPT stream event was too large.");
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

/** A single streamed Responses request, used as jsx-ai's model call. Host tools belong to runAgent. */
export function createChatGPTPlanCall(
  {
    fetcher = fetch,
    account = "plan",
    credential = chatGPTAccessToken,
    url = endpoint,
    waits = RETRY_WAITS,
  } = {},
  onRequest?: (body: JsonObject) => void,
  onProgress?: (p: ModelProgress) => void,
) {
  return async (
    prompt: JsxAiNode,
    options?: CallOptions,
  ): Promise<LLMResponse> => {
    if (!options?.model)
      throw Error("Choose a ChatGPT model for this workspace.");
    const { prepared, body } = chatGPTRequest(
      prompt,
      options.model,
      options.codex?.workingDirectory,
      options.codex?.modelReasoningEffort,
    );
    const device = account !== "plan";
    const level = responsesEffort(options.codex?.modelReasoningEffort);
    if (device && typeof level === "string" && level && !body.reasoning)
      body.reasoning = { effort: level };
    const token = device ? undefined : await credential();
    const send = (init: RequestInit) =>
      device
        ? accountRequest(accountHome(account), "responses", init, fetcher)
        : fetcher(url, init);
    onRequest?.(body);
    // A response may stream for longer than the silence budget. Never leave an
    // old step's timeout attached to the transport used by the next request.
    const idleMs = options.timeoutMs ?? 120_000;
    const controller = new AbortController();
    const stop = () => controller.abort(options.signal?.reason);
    options.signal?.throwIfAborted();
    options.signal?.addEventListener("abort", stop, { once: true });
    const signal = controller.signal;
    const quiet = silence(
        idleMs,
        (error) => controller.abort(error),
        () => Error(`ChatGPT sent no data for ${idleMs / 1000} seconds.`),
      ),
      progress = quiet.heard;
    let raw: Completed;
    try {
      // Ask only for this answer again, a limited number of times. Never restart the agent loop.
      const serialized = JSON.stringify(body);
      for (let attempt = 0; ; attempt++) {
        try {
          signal.throwIfAborted();
          const response = await send({
            method: "POST",
            redirect: "error",
            signal,
            headers: {
              ...(device ? {} : { authorization: "Bearer " + token }),
              "content-type": "application/json",
              accept: "text/event-stream",
            },
            body: serialized,
          }).catch((error) => {
            throw lost(error) ? new TruncatedStream() : error;
          });
          if (!response.ok) {
            if (response.status === 429) {
              const body = await response.json().catch(() => null);
              const retry = response.headers.get("retry-after");
              const reset =
                Number(body?.error?.resets_at) * 1000 ||
                (retry &&
                  (Number(retry)
                    ? Date.now() + Number(retry) * 1000
                    : Date.parse(retry)));
              throw limited(`${body?.error?.code} ${body?.error?.type}`, reset);
            }
            const declined = [401, 403].includes(response.status),
              refused =
                declined || response.status >= 500
                  ? undefined
                  : await response.json().catch(() => null);
            if (refused === undefined) await response.body?.cancel();
            if (response.status >= 500)
              throw new Interrupted(
                "ChatGPT Responses returned HTTP " + response.status + ".",
              );
            throw declined
              ? Error(
                  "ChatGPT declined this model or authorization. Check the workspace connection and model.",
                )
              : refusal(refused?.error ?? refused, response.status);
          }
          raw = await completedResponse(response, progress, onProgress);
          signal.throwIfAborted();
          break;
        } catch (error) {
          signal.throwIfAborted();
          const wait = waits[attempt];
          if (!(error instanceof Interrupted) || wait === undefined)
            throw error;
          console.error(
            error.message +
              " Asking for this step again in " +
              wait / 1000 +
              " s.",
          );
          progress();
          await sleep(wait, undefined, { signal });
          await settled(signal, progress);
          progress();
        }
      }
    } catch (error) {
      if (signal.aborted) throw signal.reason;
      throw error;
    } finally {
      quiet.end();
      options.signal?.removeEventListener("abort", stop);
    }
    const output = raw.output ?? [],
      tools = new Set(prepared.tools.map((tool) => tool.name));
    const seen = new Set(
      prepared.messages
        .filter((message) => message.role === "tool")
        .map((message) => message.toolCallId),
    );
    const toolCalls: ToolCall[] = [];
    let text = "";
    for (const item of output) {
      if (item.type === "message" && Array.isArray(item.content)) {
        for (const part of item.content as JsonObject[]) {
          if (part.type === "output_text" && typeof part.text === "string")
            text += part.text;
          if (part.type === "refusal" && typeof part.refusal === "string")
            text += part.refusal;
        }
      }
      if (item.type !== "function_call") continue;
      if (
        typeof item.name !== "string" ||
        !tools.has(item.name) ||
        typeof item.call_id !== "string" ||
        !item.call_id ||
        (item.namespace != null && item.namespace !== namespace) ||
        typeof item.arguments !== "string"
      ) {
        throw Error("ChatGPT returned an unknown or incomplete tool call.");
      }
      if (seen.has(item.call_id))
        throw Error(
          "ChatGPT repeated a tool call. The action was not repeated.",
        );
      seen.add(item.call_id);
      const args = JSON.parse(item.arguments) as JsonObject;
      if (!args || typeof args !== "object" || Array.isArray(args))
        throw Error("ChatGPT returned invalid tool arguments.");
      toolCalls.push({
        id: item.call_id,
        name: item.name,
        args,
        ...(toolCalls.length
          ? {}
          : { providerMetadata: { responses: { output } } }),
      });
    }
    const usage = raw.usage;
    return {
      text,
      toolCalls,
      raw,
      request: { url: device ? accountResponses : url, body, prepared },
      finishReason: raw.status,
      ...(usage
        ? {
            usage: {
              inputTokens: usage.input_tokens,
              outputTokens: usage.output_tokens,
              cacheReadTokens: usage.input_tokens_details?.cached_tokens,
              thinkingTokens: usage.output_tokens_details?.reasoning_tokens,
            },
          }
        : {}),
    };
  };
}
