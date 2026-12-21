import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { chatGPTPlanProfile } from "./chatgpt-plan.ts";
import type { QuotaWindow, SubscriptionUsage } from "./subscription-usage.ts";

/** Owner 11 Dec: the ChatGPT subscription's quota above the chat. ChatGPT answers its usage address only to the Codex
 * app's sign-in (auth.json in the Codex home), not to the board's own ChatGPT sign-in, so the reading comes from there
 * and only when both are the same account. */
export type ChatGPTUsage = SubscriptionUsage & { provider: "codex"; plan?: string };
const USAGE = "https://chatgpt.com/backend-api/wham/usage";
const claims = (jwt: unknown) => { try { return JSON.parse(Buffer.from(String(jwt).split(".")[1] ?? "", "base64url").toString("utf8")); } catch { return {}; } };

export function parseChatGPTUsage(body: any, at = Date.now()): ChatGPTUsage | null {
  const limit = body?.rate_limit;
  const window = (w: any): QuotaWindow | null => {
    if (!w || typeof w.used_percent !== "number") return null;
    const seconds = Number(w.limit_window_seconds) || 0, weekly = seconds >= 6 * 86_400;
    return { key: weekly ? "seven_day" : "five_hour", label: weekly ? "Weekly" : seconds ? Math.round(seconds / 3600) + "-hour" : "Limit",
      percent: Math.min(100, w.used_percent), resetsAt: typeof w.reset_at === "number" ? w.reset_at * 1000 : null, status: limit.limit_reached ? "limit_reached" : "allowed" };
  };
  const windows = [window(limit?.primary_window), window(limit?.secondary_window)].filter((w): w is QuotaWindow => !!w);
  if (!windows.length) return null;
  return { at, provider: "codex", plan: typeof body.plan_type === "string" ? body.plan_type : undefined, status: limit.limit_reached ? "limit_reached" : "allowed",
    fiveHour: windows.find(w => w.key === "five_hour") ?? null, weekly: windows.find(w => w.key === "seven_day") ?? null, windows,
    extraUsage: { inUse: false, status: body.credits?.has_credits ? "allowed" : "rejected", reason: null } };
}

let held: { at: number; value: ChatGPTUsage | null } | undefined;
/** The newest reading, asked again after a minute. Null when this computer has no Codex sign-in for the board's ChatGPT account. */
export async function chatGPTUsage(now = Date.now(), fetcher: typeof fetch = fetch): Promise<ChatGPTUsage | null> {
  if (held && now - held.at < 60_000) return held.value;
  let want: string | undefined;
  try { want = chatGPTPlanProfile()?.email?.toLowerCase(); } catch { /* no board sign-in */ }
  const homes = [...new Set([process.env.CODEX_HOME, path.join(os.homedir(), ".codex")].filter((h): h is string => !!h))];
  let value: ChatGPTUsage | null = null;
  for (const home of homes) {
    try {
      const auth = JSON.parse(readFileSync(path.join(home, "auth.json"), "utf8")), token = auth.tokens?.access_token, email = claims(auth.tokens?.id_token).email;
      if (!token || want && typeof email === "string" && email.toLowerCase() !== want) continue;
      const response = await fetcher(USAGE, { headers: { Authorization: "Bearer " + token, ...(auth.tokens.account_id ? { "ChatGPT-Account-Id": auth.tokens.account_id } : {}), "User-Agent": "codex-cli", Accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
      if (!response.ok) continue;
      value = parseChatGPTUsage(await response.json(), now);
      if (value) break;
    } catch { /* no sign-in in this folder */ }
  }
  held = { at: now, value };
  return value;
}

const heldIn = new Map<string, { at: number; value: ChatGPTUsage | null }>();
/** Owner 18 Dec: the usage of the ChatGPT subscription signed in at one Codex home (a saved subscription's folder). */
export async function chatGPTUsageIn(home: string, now = Date.now(), fetcher: typeof fetch = fetch, refresh = false): Promise<ChatGPTUsage | null> {
  const kept = heldIn.get(home);
  if (kept && now - kept.at < (refresh ? 15_000 : 60_000)) return kept.value;
  let value: ChatGPTUsage | null = null;
  try {
    const auth = JSON.parse(readFileSync(path.join(home, "auth.json"), "utf8")), token = auth.tokens?.access_token;
    if (token) {
      const response = await fetcher(USAGE, { headers: { Authorization: "Bearer " + token, ...(auth.tokens.account_id ? { "ChatGPT-Account-Id": auth.tokens.account_id } : {}), "User-Agent": "codex-cli", Accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
      if (response.ok) value = parseChatGPTUsage(await response.json(), now);
    }
  } catch { /* no sign-in in this folder */ }
  heldIn.set(home, { at: now, value });
  return value;
}
