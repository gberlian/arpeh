import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { extract, type CallOptions, type JsonObject, type JsxAiNode, type LLMResponse, type MessageAttachment, type ToolCall } from "jsx-ai";
import { chatGPTAccessToken, OPENAI_RESOURCE } from "./chatgpt-plan.ts";
import { responsesEfforts } from "./provider.ts";

const endpoint = OPENAI_RESOURCE + "/responses";
const namespace = "apetown";

function imageParts(images: readonly MessageAttachment[] | undefined, cwd: string): JsonObject[] {
  return (images ?? []).flatMap((image): JsonObject[] => {
    const file = path.resolve(cwd, image.path);
    // Owner 10 Dec: a viewed screenshot deleted later in the turn must not end the turn.
    let size = -1; try { size = statSync(file).size; } catch {}
    if (size < 0) return [];
    if (size > 8 * 1024 * 1024) throw Error("The image is too large for the ChatGPT request.");
    return [{ type:"input_image", detail:"auto", image_url:"data:" + (image.mimeType ?? "image/png") + ";base64," + readFileSync(file).toString("base64") }];
  });
}

export function chatGPTRequest(prompt: JsxAiNode, model: string, cwd = process.cwd(), effort?: unknown) {
  const prepared = extract(prompt);
  const input = prepared.messages.flatMap((message): JsonObject[] => {
    if (message.role === "tool") {
      const images = imageParts(message.attachments, cwd);
      return [{ type:"function_call_output", call_id:message.toolCallId,
        output:images.length ? [{type:"input_text",text:message.content}, ...images] : message.content }];
    }
    if (message.role === "assistant") {
      const previous = message.toolCalls?.[0]?.providerMetadata?.responses?.output;
      if (Array.isArray(previous)) return previous as JsonObject[];
      return [
        ...(message.content ? [{ role:"assistant", content:message.content }] : []),
        ...(message.toolCalls ?? []).map(call => ({
          type:"function_call", namespace, name:call.name, call_id:call.id, arguments:JSON.stringify(call.args),
        })),
      ];
    }
    return [{ role:"user", content:[
      ...(message.content ? [{ type:"input_text", text:message.content }] : []),
      ...imageParts(message.attachments, cwd),
    ] }];
  });
  const body: JsonObject = {
    model, ...(prepared.system ? { instructions:prepared.system } : {}), input, store:false, stream:true,
    include:["reasoning.encrypted_content"],
    ...(typeof effort === "string" && responsesEfforts(model).some(value => value === effort) ? { reasoning:{ effort } } : {}),
    ...(prepared.tools.length ? {
      parallel_tool_calls:true,
      tools:[{ type:"namespace", name:namespace, description:"Tools executed by Apetown.",
        tools:prepared.tools.map(tool => ({type:"function",name:tool.name,description:tool.description,parameters:tool.parameters as unknown as JsonObject,strict:false})) }],
    } : {}),
  };
  return { prepared, body };
}

type Completed = {
  output?: JsonObject[];
  status?: string;
  usage?: {
    input_tokens: number; output_tokens: number;
    input_tokens_details?: { cached_tokens?:number };
    output_tokens_details?: { reasoning_tokens?:number };
  };
};

async function completedResponse(response: Response, progress: () => void): Promise<Completed> {
  if (!response.body) throw Error("ChatGPT returned an empty response.");
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let buffer = "";
  function event(frame: string): Completed | undefined {
    const data = frame.split(/\r?\n/).filter(line => line.startsWith("data:")).map(line => line.slice(5).trimStart()).join("\n");
    if (!data || data === "[DONE]") return;
    const payload = JSON.parse(data) as { type?:string; response?:Completed };
    if (payload.type === "response.completed" && payload.response) return payload.response;
    if (payload.type === "response.failed" || payload.type === "response.incomplete" || payload.type === "error") {
      const code = (payload as any).response?.error?.code ?? (payload as any).error?.code ?? (payload as any).code;
      if (/rate_limit|usage_limit|insufficient_quota/.test(code)) throw Error("Your ChatGPT plan reached its usage limit.");
      throw Error("ChatGPT ended this response before it was complete.");
    }
  }
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.value?.byteLength) progress();
      buffer += chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream:true });
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop() ?? "";
      for (const frame of frames) {
        const complete = event(frame);
        if (complete) return complete;
      }
      if (chunk.done) {
        const complete = event(buffer);
        if (complete) return complete;
        throw Error("The ChatGPT response ended before completion.");
      }
      if (buffer.length > 16 * 1024 * 1024) throw Error("The ChatGPT stream event was too large.");
    }
  } finally { void reader.cancel().catch(() => {}); }
}

/** A single streamed public Responses request, used as jsx-ai's model call. Host tools belong to runAgent. */
export function createChatGPTPlanCall({ fetcher = fetch, credential = chatGPTAccessToken } = {}) {
  return async (prompt: JsxAiNode, options?: CallOptions): Promise<LLMResponse> => {
    if (!options?.model) throw Error("Choose a ChatGPT model for this workspace.");
    const { prepared, body } = chatGPTRequest(prompt, options.model, options.codex?.workingDirectory, options.codex?.modelReasoningEffort);
    const token = await credential();
    // A response may stream for longer than the silence budget. Never leave an
    // old step's timeout attached to the transport used by the next request.
    const idleMs = options.timeoutMs ?? 120_000;
    const controller = new AbortController();
    const stop = () => controller.abort(options.signal?.reason);
    let timer: ReturnType<typeof setTimeout>;
    const progress = () => {
      clearTimeout(timer);
      timer = setTimeout(() => controller.abort(Error(`ChatGPT sent no data for ${idleMs / 1000} seconds.`)), idleMs);
    };
    options.signal?.throwIfAborted();
    options.signal?.addEventListener("abort", stop, { once:true });
    const signal = controller.signal;
    progress();
    let raw: Completed;
    try {
      const response = await fetcher(endpoint, {
        method:"POST", redirect:"error", signal,
        headers:{ authorization:"Bearer " + token, "content-type":"application/json", accept:"text/event-stream" },
        body:JSON.stringify(body),
      });
      if (!response.ok) {
        if (response.status === 429) {
          const body = await response.json().catch(() => null);
          const retry = response.headers.get("retry-after");
          const reset = Number(body?.error?.resets_at)*1000 || (retry && (Number(retry) ? Date.now()+Number(retry)*1000 : Date.parse(retry)));
          throw Object.assign(Error("Your ChatGPT plan reached its usage limit."), {resetAt:reset});
        }
        await response.body?.cancel();
        throw Error(response.status === 401 || response.status === 403
          ? "ChatGPT declined this model or authorization. Check the workspace connection and model."
          : "ChatGPT Responses returned HTTP " + response.status + ".");
      }
      raw = await completedResponse(response, progress);
      signal.throwIfAborted();
    } catch (error) {
      if (signal.aborted) throw signal.reason;
      throw error;
    } finally {
      clearTimeout(timer!);
      options.signal?.removeEventListener("abort", stop);
    }
    const output = raw.output ?? [], tools = new Set(prepared.tools.map(tool => tool.name));
    const toolCalls: ToolCall[] = [];
    let text = "";
    for (const item of output) {
      if (item.type === "message" && Array.isArray(item.content)) {
        for (const part of item.content as JsonObject[]) {
          if (part.type === "output_text" && typeof part.text === "string") text += part.text;
          if (part.type === "refusal" && typeof part.refusal === "string") text += part.refusal;
        }
      }
      if (item.type !== "function_call") continue;
      if (typeof item.name !== "string" || !tools.has(item.name) || typeof item.call_id !== "string" || !item.call_id ||
          (item.namespace != null && item.namespace !== namespace) || typeof item.arguments !== "string") {
        throw Error("ChatGPT returned an unknown or incomplete tool call.");
      }
      const args = JSON.parse(item.arguments) as JsonObject;
      if (!args || typeof args !== "object" || Array.isArray(args)) throw Error("ChatGPT returned invalid tool arguments.");
      toolCalls.push({ id:item.call_id, name:item.name, args,
        ...(toolCalls.length ? {} : { providerMetadata:{ responses:{ output } } }) });
    }
    const usage = raw.usage;
    return { text, toolCalls, raw, request:{ url:endpoint, body, prepared }, finishReason:raw.status, ...(usage ? { usage:{
      inputTokens:usage.input_tokens, outputTokens:usage.output_tokens,
      cacheReadTokens:usage.input_tokens_details?.cached_tokens, thinkingTokens:usage.output_tokens_details?.reasoning_tokens,
    } } : {}) };
  };
}
