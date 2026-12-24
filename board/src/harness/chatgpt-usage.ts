import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { chatGPTPlanProfile } from "./chatgpt-plan.ts";
import { askCodex } from "./codex-models.ts";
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

/** The same reading as Codex itself gives it, in the shape of ChatGPT's usage address. */
export function codexLimits(result: any) {
  const limits = result?.rateLimits, window = (w: any) => w && { used_percent: w.usedPercent, limit_window_seconds: Number(w.windowDurationMins) * 60, reset_at: w.resetsAt };
  return limits && { plan_type: limits.planType, credits: { has_credits: limits.credits?.hasCredits },
    rate_limit: { limit_reached: !!limits.rateLimitReachedType, primary_window: window(limits.primary), secondary_window: window(limits.secondary) } };
}
const askLimits = (home: string) => askCodex("account/rateLimits/read", {}, { ...process.env, CODEX_HOME: home }, 8000);

/** The reading of the sign-in in one Codex home. Owner 25 Dec: that sign-in runs out when Codex is not used for a while, and the
 * board then took the quota for unknown; now Codex is asked, which renews it. */
export async function usageOfHome(home: string, now: number, fetcher: typeof fetch, want?: string, limits: (home: string) => Promise<any> = askLimits): Promise<ChatGPTUsage | null> {
  try {
    const auth = JSON.parse(readFileSync(path.join(home, "auth.json"), "utf8")), token = auth.tokens?.access_token, email = claims(auth.tokens?.id_token).email;
    if (!token || want && typeof email === "string" && email.toLowerCase() !== want) return null;
    const response = await fetcher(USAGE, { headers: { Authorization: "Bearer " + token, ...(auth.tokens.account_id ? { "ChatGPT-Account-Id": auth.tokens.account_id } : {}), "User-Agent": "codex-cli", Accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
    if (response.ok) return parseChatGPTUsage(await response.json(), now);
    return response.status === 401 || response.status === 403 ? parseChatGPTUsage(codexLimits(await limits(home)), now) : null;
  } catch { return null; /* no sign-in in this folder */ }
}

let held: { at: number; value: ChatGPTUsage | null } | undefined;
/** The newest reading, asked again after a minute or when it is older than `since`. Null when this computer has no Codex sign-in for the board's ChatGPT account. */
export async function chatGPTUsage(now = Date.now(), fetcher: typeof fetch = fetch, since = 0): Promise<ChatGPTUsage | null> {
  if (held && held.at >= since && now - held.at < 60_000) return held.value;
  let want: string | undefined;
  try { want = chatGPTPlanProfile()?.email?.toLowerCase(); } catch { /* no board sign-in */ }
  const homes = [...new Set([process.env.CODEX_HOME, path.join(os.homedir(), ".codex")].filter((h): h is string => !!h))];
  let value: ChatGPTUsage | null = null;
  for (const home of homes) if (value = await usageOfHome(home, now, fetcher, want)) break;
  held = { at: now, value };
  return value;
}

const heldIn = new Map<string, { at: number; value: ChatGPTUsage | null }>();
/** Owner 18 Dec: the usage of the ChatGPT subscription signed in at one Codex home (a saved subscription's folder). */
export async function chatGPTUsageIn(home: string, now = Date.now(), fetcher: typeof fetch = fetch, refresh = false, since = 0): Promise<ChatGPTUsage | null> {
  const kept = heldIn.get(home);
  if (kept && kept.at >= since && now - kept.at < (refresh ? 15_000 : 60_000)) return kept.value;
  const value = await usageOfHome(home, now, fetcher);
  heldIn.set(home, { at: now, value });
  return value;
}
