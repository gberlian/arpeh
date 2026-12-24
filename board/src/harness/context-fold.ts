/** Owner 23 Dec: one turn said 82 times that its context was getting full. The size was guessed from the bytes of the whole
 * request, and most of those were encrypted reasoning, which shortening tool output can never reduce: the guess was 434,000
 * tokens when the request had 129,000. The size now comes from the model's own count, or from the readable text. */
const HIDDEN = new Set(["encrypted_content", "signature", "thinkingSignature", "data"]);
const CHARS = 4, IMAGE_TOKENS = 1_500;

/** Estimated tokens of a request or message: readable text only, with a fixed size per picture. */
export function readableTokens(value: unknown): number {
  let images = 0;
  const text = JSON.stringify(value, (key, v) => {
    if (typeof v !== "string" || v.length < 500) return v;
    if (/^data:image\//.test(v)) { images++; return ""; }
    if (!HIDDEN.has(key)) return v;
    if (key === "data") images++;
    return "";
  }) ?? "";
  return Math.ceil(text.length / CHARS) + images * IMAGE_TOKENS;
}

/** Codex and Claude Code can add up several requests in one answer's usage; a raw API answer counts exactly one. */
export const countsOneRequest = (raw: unknown) => {
  const answer = raw as { output?: unknown; content?: unknown } | null | undefined;
  return Array.isArray(answer?.output) || Array.isArray(answer?.content);
};

/** Shorten only when the request is near the limit and at least a twentieth of the limit comes free, so it never repeats step after step. */
export function shouldFold(tokens: number, limit: number, messages: readonly unknown[]): boolean {
  if (tokens < limit) return false;
  const free = messages.filter(m => (m as { role?: string }).role === "tool").reduce<number>((sum, m) => sum + Math.max(0, readableTokens(m) - 40), 0);
  return free >= limit / 20;
}
