/**
 * Guarded fetch for model calls (Anthropic Messages API, directly or through the relay).
 *
 * 6 Dec: a chat turn sat 20 minutes with 0 tokens. The relay had answered the first call within half a second with
 * 429 (account rate limited) and a retry-after header; jsx-ai honours retry-after without a cap, so the turn slept
 * until its own time limit and the owner saw nothing. And a plain (non-streamed) call has no first byte until the
 * whole answer is written, so a stalled upstream (seen up to 444 s for a 300-token answer) cannot be told from a
 * long answer.
 *
 * So every model call goes out streamed (the answer is put back together into the one JSON message jsx-ai expects):
 * - no first byte within FIRST_BYTE_MS, or no byte for STALL_MS mid-answer: abort and try once more, then end the
 *   turn with a plain error;
 * - a retryable status (429, 5xx, 529) is retried once only when the provider asks to wait at most MAX_WAIT_MS;
 *   otherwise it ends the turn at once with how long the provider asked to wait.
 * jsx-ai's own retries are switched off for these calls (retries: 0), so this is the only retry policy.
 */
import { awakeTimeout } from "./awake.ts";

export const FIRST_BYTE_MS = 120_000;
export const STALL_MS = 120_000;
export const MAX_WAIT_MS = 30_000;
const RETRYABLE = new Set([429, 500, 502, 503, 504, 529]);

export type ModelFetchOptions = {
  firstByteMs?: number;
  stallMs?: number;
  maxWaitMs?: number;
  onMessage?: (message: any) => void;
  sleep?: (ms: number, signal?: AbortSignal | null) => Promise<void>;
};

/** A model call that ended without an answer; its message is meant for the owner. */
export class ModelCallError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ModelCallError";
  }
}

/** The provider read this request and refused it, so asking it the same again changes nothing. */
export class RefusedRequest extends ModelCallError {
  /** The provider's own reason, with its code. */
  readonly why: string;
  /** It refused what the request says, not how it was sent. */
  readonly content: boolean;
  constructor(message: string, why: string, content = false) {
    super(message);
    this.why = why;
    this.content = content;
  }
}
export function refusedRequest(error: unknown): RefusedRequest | undefined {
  for (let e: any = error, n = 0; e && n < 6; e = e.cause, n++)
    if (e instanceof RefusedRequest) return e;
}

const isModelCall = (url: string, init?: RequestInit) =>
  (init?.method ?? "GET").toUpperCase() === "POST" &&
  /\/v1\/messages(\?|$)/.test(url) &&
  typeof init?.body === "string";

function waitMs(response: Response): number | null {
  const header = response.headers.get("retry-after");
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(header);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : null;
}

const minutes = (ms: number) =>
  ms >= 90_000
    ? `${Math.round(ms / 60_000)} min`
    : `${Math.round(ms / 1000)} s`;

function defaultSleep(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, ms);
    const stop = () => {
      clearTimeout(timer);
      reject(signal!.reason);
    };
    signal?.addEventListener("abort", stop, { once: true });
  });
}

class Silent extends Error {}

/** Reads an Anthropic SSE stream into the JSON message a non-streamed call returns. Throws Silent on a time-out. */
async function assemble(
  response: Response,
  deadline: { firstByteMs: number; stallMs: number },
  abort: AbortController,
  onMessage?: (message: any) => void,
): Promise<any> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "",
    first = true,
    message: any = null;
  const json = new Map<number, string>();
  const read = async () => {
    const ms = first ? deadline.firstByteMs : deadline.stallMs;
    let cancel = () => {};
    const timeout = new Promise<never>((_, reject) => {
      cancel = awakeTimeout(
        () => reject(new Silent(first ? "first byte" : "stall")),
        ms,
      );
    });
    try {
      return await Promise.race([reader.read(), timeout]);
    } catch (error) {
      if (error instanceof Silent) {
        abort.abort(error);
        reader.cancel().catch(() => {});
      }
      throw error;
    } finally {
      cancel();
    }
  };
  const handle = (event: any) => {
    switch (event?.type) {
      case "message_start":
        message = { ...event.message, content: [] };
        break;
      case "content_block_start":
        message.content[event.index] = { ...event.content_block };
        break;
      case "content_block_delta": {
        const block = message.content[event.index],
          d = event.delta ?? {};
        if (d.type === "text_delta") block.text = (block.text ?? "") + d.text;
        else if (d.type === "input_json_delta")
          json.set(event.index, (json.get(event.index) ?? "") + d.partial_json);
        else if (d.type === "thinking_delta")
          block.thinking = (block.thinking ?? "") + d.thinking;
        else if (d.type === "signature_delta")
          block.signature = (block.signature ?? "") + d.signature;
        else if (d.type === "citations_delta")
          (block.citations ??= []).push(d.citation);
        break;
      }
      case "content_block_stop": {
        const block = message.content[event.index];
        if (block && json.has(event.index)) {
          const raw = json.get(event.index)!;
          block.input = raw.trim() ? JSON.parse(raw) : {};
        }
        break;
      }
      case "message_delta":
        Object.assign(message, event.delta ?? {});
        message.usage = { ...message.usage, ...event.usage };
        break;
      case "error":
        throw Object.assign(new Error("stream error"), { payload: event });
    }
  };
  for (;;) {
    const { value, done } = await read();
    if (done) break;
    first = false;
    buffer += decoder.decode(value, { stream: true });
    let cut: number;
    while ((cut = buffer.search(/\r?\n\r?\n/)) >= 0) {
      const block = buffer.slice(0, cut);
      buffer = buffer.slice(cut).replace(/^\r?\n\r?\n/, "");
      const data = block
        .split(/\r?\n/)
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trimStart())
        .join("\n");
      if (data && data !== "[DONE]") handle(JSON.parse(data));
    }
    if (message) onMessage?.(message);
  }
  if (!message) throw new Silent("empty stream");
  return message;
}

/** Wraps a fetch so model calls are streamed and bounded; every other request passes through unchanged. */
export function guardedModelFetch(
  base: typeof fetch,
  options: ModelFetchOptions = {},
): typeof fetch {
  const firstByteMs = options.firstByteMs ?? FIRST_BYTE_MS,
    stallMs = options.stallMs ?? STALL_MS;
  const maxWaitMs = options.maxWaitMs ?? MAX_WAIT_MS,
    sleep = options.sleep ?? defaultSleep;
  const guarded = async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    if (!isModelCall(url, init)) return base(input as any, init);
    const body = JSON.parse(init!.body as string);
    if (body.stream) return base(input as any, init);
    const streamed = JSON.stringify({ ...body, stream: true });
    const outer = init!.signal;
    let silent = "";
    for (let attempt = 0; attempt < 2; attempt++) {
      if (outer?.aborted) throw outer.reason;
      const abort = new AbortController();
      const signal = outer
        ? AbortSignal.any([outer, abort.signal])
        : abort.signal;
      // The time to the first byte includes the time to the response headers.
      const answered = awakeTimeout(
        () => abort.abort(new Silent("first byte")),
        firstByteMs,
      );
      let response: Response;
      const sent = Date.now();
      try {
        response = await base(url, { ...init, body: streamed, signal });
      } catch (error) {
        answered();
        if (outer?.aborted) throw outer.reason;
        if (abort.signal.aborted) {
          silent = "no first byte";
          continue;
        }
        if (attempt === 0) {
          await sleep(2000, outer);
          continue;
        }
        throw new ModelCallError(
          `The AI service could not be reached twice (${(error as Error).message}). The turn ends here; send the message again.`,
        );
      }
      answered();
      if (!response.ok) {
        const wait = waitMs(response);
        if (
          RETRYABLE.has(response.status) &&
          attempt === 0 &&
          (wait ?? 0) <= maxWaitMs
        ) {
          await response.body?.cancel().catch(() => {});
          await sleep(wait ?? 2000, outer);
          continue;
        }
        const text = await response.text().catch(() => "");
        const said = (() => {
          try {
            return String(JSON.parse(text)?.error?.message ?? "");
          } catch {
            return text.slice(0, 200);
          }
        })();
        const after =
          wait != null && wait > maxWaitMs
            ? ` It asks to wait ${minutes(wait)}.`
            : "";
        const what =
          response.status === 429
            ? "The AI account is rate limited"
            : response.status === 529 || response.status === 503
              ? "The AI service is overloaded"
              : `The AI service refused the call (${response.status})`;
        if (response.status === 429)
          throw Object.assign(
            new ModelCallError(
              `${what}.${after} The turn ends here; send the message again later.`,
            ),
            { status: 429, resetAt: wait ? Date.now() + wait : undefined },
          );
        throw Object.assign(
          new ModelCallError(
            `${what}${said ? `: ${said.replace(/[.]$/, "")}` : ""}.${after} The turn ends here; send the message again later.`,
          ),
          { status: response.status },
        );
      }
      const streamedOk = (response.headers.get("content-type") ?? "").includes(
        "event-stream",
      );
      if (!streamedOk) return response; // a relay that ignored stream: true answered with the whole JSON
      try {
        const message = await assemble(
          response,
          {
            firstByteMs: Math.max(1, firstByteMs - (Date.now() - sent)),
            stallMs,
          },
          abort,
          options.onMessage,
        );
        return new Response(JSON.stringify(message), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      } catch (error) {
        if (outer?.aborted) throw outer.reason;
        if (error instanceof Silent) {
          silent =
            error.message === "stall"
              ? `no byte for ${minutes(stallMs)} mid-answer`
              : "no first byte";
          continue;
        }
        const payload = (error as any).payload;
        if (payload) {
          const kind = String(payload.error?.type ?? "");
          if (attempt === 0 && /overloaded|api_error|rate_limit/.test(kind)) {
            await sleep(2000, outer);
            continue;
          }
          throw new ModelCallError(
            `The AI service broke off its answer (${kind || "error"}: ${String(payload.error?.message ?? "").slice(0, 200)}). The turn ends here; send the message again.`,
          );
        }
        throw error;
      }
    }
    throw new ModelCallError(
      `The AI model did not answer (${silent || "no first byte"} within ${minutes(silent.startsWith("no byte") ? stallMs : firstByteMs)}), twice. The turn ends here; send the message again.`,
    );
  };
  return guarded as typeof fetch;
}

/** The owner-facing message for an error a model call ended with (jsx-ai wraps errors thrown by fetch). */
export function modelErrorMessage(error: unknown): string | null {
  for (let e: any = error, i = 0; e && i < 5; e = e.cause, i++)
    if (e instanceof ModelCallError || e?.name === "ModelCallError")
      return e.message;
  return null;
}

/** A saved error can outlive the problem. Describe what happened on that turn and keep stderr in the trace. */
export function turnErrorSummary(error: string): string {
  if (/Missing optional dependency @openai\/codex-/.test(error))
    return "Codex could not start on this turn because its platform binary was missing.";
  if (
    /\b(?:ECONNRESET|ECONNREFUSED|ENETUNREACH|EHOSTUNREACH|ENOTFOUND|EAI_AGAIN)\b|network (?:error|is unreachable|connection (?:was )?lost)|stream disconnected|socket hang up|(?:AI service could not be reached|fetch failed)/i.test(
      error,
    )
  )
    return "The connection to the model dropped before this turn could finish.";
  if (/Codex app-server exited/i.test(error))
    return "Codex stopped before it could reply.";
  const line = error
    .split(/\r?\n/)
    .map((value) => value.trim())
    .find(Boolean);
  return line && line.length <= (/refused this request/.test(line) ? 600 : 240)
    ? line
    : "The turn stopped before replying. See Turn details for the error.";
}
