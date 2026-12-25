import { traceValue } from "./trace-privacy.ts";
import { readFileSync } from "node:fs";
import path from "node:path";
import { requestPrice } from "../chat-requests.ts";
import { harnessDir } from "./inbox.ts";
import type { TurnRecord } from "./runner.tsx";
import { turnErrorSummary } from "./model-fetch.ts";

export type RuntimeCapture = {
  request?: string;
  response?: string;
  requestOmitted?: boolean;
  responseOmitted?: boolean;
  runtimeRequest?: boolean;
};
const maxCaptureBytes = 2 * 1024 * 1024;

export const traceFile = (root: string, ray: string, at: string) =>
  path.join(harnessDir(root, ray), "traces", Date.parse(at) + ".json");

export function capturePayload(
  target: RuntimeCapture,
  side: "request" | "response",
  value: unknown,
) {
  const omitted = side === "request" ? "requestOmitted" : "responseOmitted";
  try {
    delete target[side];
    delete target[omitted];
    const json = JSON.stringify(value, traceValue, 2);
    if (json && Buffer.byteLength(json) <= maxCaptureBytes) {
      target[side] = json;
      return;
    }
  } catch {}
  target[omitted] = true;
}

export function inspectTurn(root: string, ray: string, t: TurnRecord) {
  let captures: RuntimeCapture[] = [];
  try {
    captures = JSON.parse(readFileSync(traceFile(root, ray, t.at), "utf8"));
  } catch {}
  return turnDetails(t, captures);
}

/** The price of a turn that more than one model answered: each request at its own model's rates. */
export function mixedEstimate(
  steps: {
    provider?: string;
    model?: string;
    modelTokens?: TurnRecord["usage"];
  }[],
): number[] | null {
  let low = 0,
    high = 0;
  for (const { provider, model, modelTokens } of steps) {
    if (!modelTokens) continue;
    const price = modelUsage({
      provider: provider ?? "",
      model: model ?? "",
      usage: modelTokens,
    } as Parameters<typeof modelUsage>[0]).estimate;
    if (!price) return null;
    low += price[0]!;
    high += price.at(-1)!;
  }
  return low === high ? [low] : [low, high];
}

export function modelUsage(
  t: Pick<TurnRecord, "provider" | "model"> & { usage?: TurnRecord["usage"] },
) {
  const u = t.usage;
  const cached = u?.cacheReadTokens ?? 0,
    written = u?.cacheWriteTokens ?? 0;
  const fresh =
    t.provider === "codex"
      ? Math.max(0, (u?.inputTokens ?? 0) - cached - written)
      : (u?.inputTokens ?? 0);
  // Codex counts reasoning in output; the reasoning count is a breakdown.
  const output =
    (u?.outputTokens ?? 0) +
    (t.provider === "codex" ? 0 : (u?.thinkingTokens ?? 0));
  const standard = requestPrice(
    t.model,
    fresh,
    cached,
    written,
    output,
    u ?? {},
  );
  // Published standard and long-context API rates, USD per million tokens.
  // A native Codex turn reports aggregate usage, so its individual requests' tiers are unknown.
  const estimate = !u
    ? null
    : t.provider === "codex" && t.model === "gpt-5.6-sol"
      ? [
          (fresh * 4 + cached * 0.4 + written * 5 + output * 20) / 1e6,
          (fresh * 8 + cached * 0.8 + written * 10 + output * 30) / 1e6,
        ]
      : standard.priceKnown
        ? [standard.price]
        : null;
  return {
    input: u
      ? { fresh, cached, written, total: fresh + cached + written }
      : null,
    output: u ? output : null,
    reasoning: u?.thinkingTokens,
    estimate,
  };
}

/** Older traces capped the serialized arguments and could cut a quoted command in the middle. */
export function shellCommand(args: string): string | undefined {
  if (typeof args !== "string") return;
  try {
    const value = JSON.parse(args)?.command;
    return typeof value === "string" ? value : undefined;
  } catch {
    const text = args.replace(/…$/, "");
    const match = /(?:^|[,{])\s*"command"\s*:\s*"((?:\\.|[^"\\])*)/.exec(text);
    if (!match) return;
    const quoted = text[match.index + match[0].length] === '"';
    let body = match[1]!;
    // A capture can end inside a JSON escape of up to six characters.
    for (
      let remaining = 6;
      remaining >= 0;
      remaining--, body = body.slice(0, -1)
    ) {
      try {
        return JSON.parse('"' + body + '"') + (quoted ? "" : "\n…");
      } catch {}
    }
  }
}

export function turnDetails(
  t: Omit<TurnRecord, "usage" | "ms" | "reason"> & {
    usage?: TurnRecord["usage"];
    ms?: number;
  },
  captures: RuntimeCapture[],
) {
  return {
    at: t.at,
    ms: t.ms,
    provider: t.provider,
    model: t.model,
    auth: t.auth,
    ...modelUsage(t),
    inputMessage: t.message,
    reply: t.answer,
    error: t.error,
    errorSummary: t.error ? turnErrorSummary(t.error) : undefined,
    modelResponseBoundaries:
      t.provider === "claude" || t.auth === "chatgpt-plan",
    steps: (t.steps ?? []).map((step, i) => {
      // Owner 7 Dec: each step heads with its own tokens and cost. Older traces carry them only inside the captured
      // model response.
      const usage =
        (step as { modelTokens?: TurnRecord["usage"] }).modelTokens ??
        capturedUsage(captures[i]?.response);
      const own = usage
        ? modelUsage({ provider: t.provider, model: t.model, usage })
        : null;
      const tools = (step.tools ?? []).map((tool) =>
        tool.name === "run" || tool.name === "Codex shell"
          ? { ...tool, command: shellCommand(tool.args) }
          : tool,
      );
      return {
        ...step,
        tools,
        capture: captures[i] ?? null,
        tokens:
          own && own.input
            ? { ...own.input, output: own.output, estimate: own.estimate }
            : null,
      };
    }),
  };
}

/** A model response's usage from its captured JSON: Anthropic's own fields or jsx-ai's canonical ones. */
export function capturedUsage(
  response?: string,
): TurnRecord["usage"] | undefined {
  if (!response || !response.includes("usage")) return;
  try {
    const raw = JSON.parse(response) as {
      usage?: Record<string, number> & {
        input_tokens_details?: { cached_tokens?: number };
        output_tokens_details?: { reasoning_tokens?: number };
      };
    };
    const u = raw?.usage;
    if (!u || typeof u !== "object") return;
    if (typeof u.input_tokens === "number")
      return {
        inputTokens: u.input_tokens,
        outputTokens: u.output_tokens ?? 0,
        thinkingTokens: u.output_tokens_details?.reasoning_tokens ?? 0,
        cacheReadTokens:
          u.input_tokens_details?.cached_tokens ??
          u.cache_read_input_tokens ??
          0,
        cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
      };
    if (typeof u.inputTokens === "number")
      return {
        inputTokens: u.inputTokens,
        outputTokens: u.outputTokens ?? 0,
        thinkingTokens: u.thinkingTokens ?? 0,
        cacheReadTokens: u.cacheReadTokens,
        cacheWriteTokens: u.cacheWriteTokens,
      };
  } catch {}
}
