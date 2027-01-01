/** Owner 23 Dec: every request that goes to a custom URL. The address gets Anthropic Messages for Claude models and OpenAI
 * Responses for GPT models. A redirect is refused, so the key never reaches another host, and the key is cut from errors. */
import { existsSync } from "node:fs";
import path from "node:path";
import {
  AnthropicProvider,
  extract,
  native,
  normalizePreparedPrompt,
  type CallOptions,
  type JsonObject,
  type JsxAiNode,
  type LLMResponse,
} from "jsx-ai";
import type { ModelProgress } from "./claude-code.ts";
import { createChatGPTPlanCall } from "./chatgpt-responses.ts";
import {
  customModel,
  customModels,
  customUrl,
  readCustomUrls,
  saveCustomUrls,
  type CustomModel,
  type CustomUrl,
} from "./custom-urls.ts";
import {
  guardedModelFetch,
  ModelCallError,
  RefusedRequest,
  refusedRequest,
} from "./model-fetch.ts";
import { CLAUDE_CODE_EFFORTS, responsesEfforts } from "./provider.ts";

type Target = Pick<CustomUrl, "name" | "url" | "key">;
const MOVED =
  "This address sends requests on to another address, so the key was not sent there. Enter the final address.";
const isClaude = (model: string) => /^claude-/i.test(model);

/** fetch that never follows a redirect. */
export const stay = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const response = await fetch(input as string, {
    ...init,
    redirect: "manual",
  });
  if (response.status < 300 || response.status >= 400) return response;
  await response.body?.cancel().catch(() => {});
  return Response.json({ error: { message: MOVED } }, { status: 403 });
}) as typeof fetch;

async function said(response: Response) {
  const text = await response.text().catch(() => "");
  try {
    const body = JSON.parse(text);
    const message = body?.error?.message ?? body?.message;
    return typeof message === "string" ? message.slice(0, 300) : "";
  } catch {
    return "";
  }
}

/** What went wrong, in plain words and without the key. unavailable: another subscription may take the call. */
function explain(error: unknown, target: Target): Error {
  const refused = refusedRequest(error);
  if (refused)
    return new RefusedRequest(
      target.name + ": " + refused.message.replaceAll(target.key, "[key]"),
      refused.why.replaceAll(target.key, "[key]"),
      refused.content,
    );
  let status = 0,
    resetAt = 0,
    message = "";
  for (let e: any = error, n = 0; e && n < 6; e = e.cause, n++) {
    status ||= Number(e.status) || 0;
    resetAt ||= Number(e.resetAt) || 0;
    if (!message || e instanceof ModelCallError)
      message = String(e.message ?? e);
  }
  message = message.replaceAll(target.key, "[key]");
  if (status === 429 || /rate.limit|usage limit|out of quota/i.test(message))
    return Object.assign(
      new ModelCallError(target.name + " reached its usage limit."),
      { status: 429, resetAt: resetAt || undefined },
    );
  const unavailable =
    [401, 403, 404, 502, 503].includes(status) ||
    /could not be reached|did not answer|signed in on the server|sign-in on the server/i.test(
      message,
    );
  return Object.assign(
    new ModelCallError(
      target.name +
        ": " +
        (status === 401
          ? "the key was refused. Change it in Subscriptions."
          : message),
    ),
    { unavailable },
  );
}

function messagesBody(
  prompt: JsxAiNode,
  model: CustomModel,
  options: CallOptions,
) {
  const source = extract(prompt),
    cwd = options.codex?.workingDirectory ?? process.cwd();
  const messages = source.messages.map((message) => {
    if (!message.attachments?.length) return message;
    const files = message.attachments.map((file) => ({
      ...file,
      path: path.resolve(cwd, file.path),
    }));
    const gone = files.filter((file) => !existsSync(file.path));
    return {
      ...message,
      attachments: files.filter((file) => existsSync(file.path)),
      content:
        message.content +
        gone
          .map(
            (file) =>
              "\n(The image " +
              path.basename(file.path) +
              " was shown earlier and has since been deleted.)",
          )
          .join(""),
    };
  });
  const prepared = normalizePreparedPrompt(
    native.prepare({
      ...source,
      messages,
      maxTokens: options.maxTokens ?? 32_000,
    }),
  );
  // jsx-ai reads these two while it builds the body: no local Claude login, prompt caching on.
  const before = {
    auth: process.env.JSX_AI_ANTHROPIC_AUTH,
    cache: process.env.JSX_AI_PROMPT_CACHE,
  };
  let body: JsonObject;
  try {
    delete process.env.JSX_AI_ANTHROPIC_AUTH;
    process.env.JSX_AI_PROMPT_CACHE = "1";
    body = new AnthropicProvider().buildRequest(prepared, model.id, "")
      .body as JsonObject;
  } finally {
    if (before.auth !== undefined)
      process.env.JSX_AI_ANTHROPIC_AUTH = before.auth;
    if (before.cache === undefined) delete process.env.JSX_AI_PROMPT_CACHE;
    else process.env.JSX_AI_PROMPT_CACHE = before.cache;
  }
  const effort = options.codex?.modelReasoningEffort as string | undefined;
  if (effort && model.efforts?.some((level) => level === effort)) {
    body.output_config = { effort };
    if (model.adaptive) body.thinking = { type: "adaptive" };
  }
  return { source, body };
}

async function messages(
  target: Target,
  model: CustomModel,
  prompt: JsxAiNode,
  options: CallOptions,
  onProgress?: (p: ModelProgress) => void,
): Promise<LLMResponse> {
  const { source, body } = messagesBody(prompt, model, options),
    limit = Math.min(120_000, options.timeoutMs ?? 120_000);
  const call = guardedModelFetch(stay, {
    firstByteMs: limit,
    stallMs: limit,
    onMessage:
      onProgress &&
      ((message) => {
        const blocks = (message.content ?? []) as {
          type?: string;
          text?: string;
          thinking?: string;
        }[];
        const text = blocks.map((block) => block?.text ?? "").join(""),
          thinking = blocks.reduce(
            (sum, block) => sum + (block?.thinking?.length ?? 0),
            0,
          );
        onProgress({
          text,
          chars: text.length,
          thinkingTokens: Math.ceil(thinking / 4),
        });
      }),
  });
  const response = await call(target.url + "/v1/messages", {
    method: "POST",
    signal: options.signal ?? null,
    body: JSON.stringify(body),
    headers: {
      "content-type": "application/json",
      "anthropic-version": "2023-06-01",
      "x-api-key": target.key,
    },
  });
  const raw = await response.json(),
    provider = new AnthropicProvider(),
    answer = provider.parseResponse(raw);
  const { text, toolCalls } = native.parseResponse(answer, source);
  return {
    text,
    toolCalls,
    raw,
    ...(answer.usage ? { usage: answer.usage } : {}),
  } as LLMResponse;
}

function responses(
  target: Target,
  model: CustomModel,
  prompt: JsxAiNode,
  options: CallOptions,
  onRequest?: (body: object) => void,
  onProgress?: (p: ModelProgress) => void,
) {
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const response = await stay(input, init);
    if (response.ok || [400, 413, 422, 429].includes(response.status))
      return response;
    throw Object.assign(
      new ModelCallError(
        (await said(response)) || "it answered HTTP " + response.status + ".",
      ),
      { status: response.status },
    );
  }) as typeof fetch;
  return createChatGPTPlanCall(
    {
      fetcher,
      credential: async () => target.key,
      url: target.url + "/v1/responses",
    },
    onRequest,
    onProgress,
  )(prompt, { ...options, model: model.id });
}

async function request(
  target: Target,
  model: CustomModel,
  prompt: JsxAiNode,
  options: CallOptions,
  onProgress?: (p: ModelProgress) => void,
  onRequest?: (body: object) => void,
) {
  try {
    return isClaude(model.id)
      ? await messages(target, model, prompt, options, onProgress)
      : await responses(target, model, prompt, options, onRequest, onProgress);
  } catch (error) {
    options.signal?.throwIfAborted();
    throw explain(error, target);
  }
}

/** One model call through a saved custom URL, with exactly the model asked for. */
export async function callCustomUrl(
  id: string,
  prompt: JsxAiNode,
  options: CallOptions = {},
  onProgress?: (p: ModelProgress) => void,
  onRequest?: (body: object) => void,
): Promise<LLMResponse> {
  const row = customUrl(id);
  if (!row)
    throw Object.assign(
      new ModelCallError(
        "This custom URL was removed. Choose another one in Subscriptions.",
      ),
      { unavailable: true },
    );
  const model = customModel(row, options.model ?? "");
  if (!model)
    throw Object.assign(
      new ModelCallError(row.name + " does not offer " + options.model + "."),
      { unavailable: true },
    );
  return request(row, model, prompt, options, onProgress, onRequest);
}

async function listModels(target: Target): Promise<CustomModel[]> {
  let response: Response;
  try {
    response = await stay(target.url + "/v1/models?limit=1000", {
      headers: { "x-api-key": target.key, "anthropic-version": "2023-06-01" },
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw Error(
      "This address does not answer. Check it, and that the machine behind it is on.",
    );
  }
  if (!response.ok) {
    const text = (await said(response)).replaceAll(target.key, "[key]");
    if (response.status === 401) throw Error("The key is wrong.");
    if (response.status === 403)
      throw Error(
        text === MOVED ? MOVED : "The key is not allowed to use this address.",
      );
    if (response.status === 429)
      throw Error(text || "Every subscription there is out of quota.");
    if (response.status === 503)
      throw Error(text || "No subscription is signed in there.");
    throw Error(
      "This address does not offer models (HTTP " +
        response.status +
        "). Check it.",
    );
  }
  const body = (await response.json().catch(() => null)) as {
    data?: any[];
  } | null;
  if (!Array.isArray(body?.data))
    throw Error("This address does not offer models. Check it.");
  const models = body.data.flatMap((m): CustomModel[] => {
    if (
      typeof m?.id !== "string" ||
      !/^(claude|gpt)-[a-z0-9.-]{1,80}$/i.test(m.id)
    )
      return [];
    const levels = m.capabilities?.effort;
    const efforts = !isClaude(m.id)
      ? responsesEfforts(m.id)
      : levels?.supported
        ? CLAUDE_CODE_EFFORTS.filter(
            (level) => levels[level]?.supported !== false && level in levels,
          )
        : [];
    return [
      {
        id: m.id,
        name:
          typeof m.display_name === "string"
            ? m.display_name.slice(0, 80)
            : m.id,
        ...(efforts.length ? { efforts } : {}),
        ...(m.capabilities?.thinking?.types?.adaptive?.supported
          ? { adaptive: true }
          : {}),
      },
    ];
  });
  if (!models.length)
    throw Error("This address offers no Claude or GPT models.");
  return models;
}

/** The address, the key and one short answer, tested before anything is saved. */
export async function testCustomUrl(target: Target): Promise<CustomModel[]> {
  const models = await listModels(target);
  const { jsx } = (await import("jsx-ai/jsx-runtime")) as any;
  const prompt = jsx("prompt", {
    children: [
      jsx("system", { children: "Reply with the single word OK." }),
      jsx("message", { role: "user", children: "Connection test." }),
    ],
  });
  // The smallest model of each kind; one kind that answers is enough.
  const claude = customModels({ models }, "claude"),
    gpt = customModels({ models }, "codex");
  const picks = [
    claude.find((m) => /haiku/.test(m.id)) ?? claude[0],
    gpt.find((m) => /luna|terra/.test(m.id)) ?? gpt[0],
  ].filter((m) => !!m);
  let failed: any;
  for (const model of picks) {
    try {
      await request(target, model!, prompt, {
        maxTokens: 64,
        timeoutMs: 45_000,
        signal: AbortSignal.timeout(60_000),
      });
      return models;
    } catch (error) {
      failed ??= error;
    }
  }
  if (failed?.status === 429)
    throw Error(
      "The subscriptions there are out of quota" +
        (failed.resetAt
          ? " until " +
            new Date(failed.resetAt)
              .toISOString()
              .slice(0, 16)
              .replace("T", " ") +
            " UTC"
          : "") +
        ".",
    );
  throw Error(
    failed
      ? String(failed.message).replace(target.name + ": ", "")
      : "This address offers no Claude or GPT models.",
  );
}

/** What the last refresh of each saved address could not read. */
export const customNotes = new Map<string, string>();
/** Reads a saved address's models again; one that does not answer keeps its list. */
export async function refreshCustomModels(ids: string[]) {
  await Promise.all(
    readCustomUrls()
      .filter((row) => ids.includes(row.id))
      .map(async (row) => {
        try {
          const models = await listModels(row);
          customNotes.delete(row.id);
          saveCustomUrls(
            readCustomUrls().map((item) =>
              item.id === row.id
                ? { ...item, models, checkedAt: Date.now() }
                : item,
            ),
          );
        } catch (error) {
          customNotes.set(
            row.id,
            row.name +
              ": " +
              (error as Error).message +
              " Its last model list is kept.",
          );
          saveCustomUrls(
            readCustomUrls().map((item) =>
              item.id === row.id ? { ...item, checkedAt: Date.now() } : item,
            ),
          );
        }
      }),
  );
}
