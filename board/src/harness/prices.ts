/** USD per million tokens. Claude rates copied from the board's existing request pricing.
 * Tuple: fresh input, cache read, 5m cache write, 1h cache write, output.
 * Unknown models deliberately have no estimated price. */
export const PRICES: Record<string, readonly [number, number, number, number, number]> = {
  "claude-fable-5-2": [8, .2, 10, 16, 40],
  "claude-mythos-5-2": [8, .2, 10, 16, 40],
  "claude-fable-5-1": [10, .25, 12.5, 20, 50],
  "claude-mythos-5-1": [10, .25, 12.5, 20, 50],
  "claude-fable-5": [10, 1, 12.5, 20, 50],
  "claude-mythos-5": [10, 1, 12.5, 20, 50],
  "claude-opus-5-5": [4, .2, 5, 8, 20],
  "claude-sonnet-5-5": [2, .1, 2.5, 4, 10],
  "claude-haiku-5-5": [.1, .01, .125, .2, .5],
  "claude-opus-5": [5, .5, 6.25, 10, 25],
  "claude-opus-4-8": [5, .5, 6.25, 10, 25],
  "claude-opus-4-7": [5, .5, 6.25, 10, 25],
  "claude-opus-4-6": [5, .5, 6.25, 10, 25],
  "claude-opus-4-5": [5, .5, 6.25, 10, 25],
  "claude-opus-4-1": [15, 1.5, 18.75, 30, 75],
  "claude-opus-4": [15, 1.5, 18.75, 30, 75],
  "claude-sonnet-5": [2, .2, 2.5, 4, 10],
  "claude-sonnet-4-6": [3, .3, 3.75, 6, 15],
  "claude-sonnet-4-5": [3, .3, 3.75, 6, 15],
  "claude-sonnet-4": [3, .3, 3.75, 6, 15],
  "claude-haiku-4-5": [1, .1, 1.25, 2, 5],
  // OpenAI API rates, read 11 Dec 2026 from LiteLLM's public price list; OpenAI bills no cache write.
  "gpt-6.2-astra": [8, .4, 0, 0, 40],
  "gpt-6.2-sol": [2, .1, 0, 0, 10],
  "gpt-6.1-sol": [2, .1, 0, 0, 10],
  "gpt-6.1-terra": [1, .05, 0, 0, 5],
  "gpt-6-astra": [10, 1, 0, 0, 50],
  "gpt-6-sol": [2, .2, 0, 0, 10],
  "gpt-6-luna": [.1, .01, 0, 0, .5],
  "gpt-5.5": [5, .5, 0, 0, 30],
  "gpt-5.2": [1.75, .175, 0, 0, 14],
  "gpt-5.2-codex": [1.75, .175, 0, 0, 14],
};

export type TurnUsage = { inputTokens: number; outputTokens: number; cacheReadTokens?: number; cacheWriteTokens?: number };
export function costLine(turn: { model?: string; provider?: string; auth?: string; usage?: TurnUsage }): string {
  const model = turn.model || "unknown model", u = turn.usage;
  if (!u) return `${model} · usage unavailable`;
  const cached = u.cacheReadTokens;
  const subscription = turn.provider === "codex" || turn.auth === "relay" || turn.auth === "oauth";
  const key = model.replace(/-\d{8}$/, "").replace(/-latest$/, "");
  const rates = Object.hasOwn(PRICES, key) ? PRICES[key] : undefined;
  // Anthropic's input excludes cache reads/writes; OpenAI's includes cache reads.
  const fresh = turn.provider === "claude" ? u.inputTokens : Math.max(0, u.inputTokens - (cached ?? 0));
  const input = turn.provider === "claude" ? u.inputTokens + (cached ?? 0) + (u.cacheWriteTokens ?? 0) : u.inputTokens;
  const price = subscription ? "subscription" : turn.auth !== "apikey" || !rates || cached === undefined ? "cost unavailable"
    : `$${((fresh * rates[0] + cached * rates[1] + (u.cacheWriteTokens ?? 0) * rates[2] + u.outputTokens * rates[4]) / 1e6).toFixed(6)} USD`;
  return `${model} · ${input} input · ${cached ?? "unknown"} cached · ${u.outputTokens} output · ${price}`;
}

/** What a turn would cost at API prices (USD), or null for a model without a known price. */
export function turnUsd(turn: { model?: string; provider?: string; usage?: TurnUsage }): number | null {
  const u = turn.usage; if (!u) return null;
  const rates = PRICES[(turn.model || "").replace(/-\d{8}$/, "").replace(/-latest$/, "")];
  if (!rates) return null;
  const cached = u.cacheReadTokens ?? 0, fresh = turn.provider === "claude" ? u.inputTokens : Math.max(0, u.inputTokens - cached);
  return (fresh * rates[0] + cached * rates[1] + (u.cacheWriteTokens ?? 0) * rates[2] + u.outputTokens * rates[4]) / 1e6;
}
