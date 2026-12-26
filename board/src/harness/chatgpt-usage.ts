import { accountHome, accountRequest } from "./chatgpt-account.ts";
import { chatGPTPlanProfile } from "./chatgpt-plan.ts";
import type { QuotaWindow, SubscriptionUsage } from "./subscription-usage.ts";

/** Owner 11 Dec: the ChatGPT subscription's quota above the chat. ChatGPT answers its usage address only to the Codex
 * app's sign-in (auth.json in the Codex home), not to the board's own ChatGPT sign-in, so the reading comes from there
 * and only when both are the same account. */
export type ChatGPTUsage = SubscriptionUsage & {
  provider: "codex";
  plan?: string;
};
export function parseChatGPTUsage(
  body: any,
  at = Date.now(),
): ChatGPTUsage | null {
  const limit = body?.rate_limit;
  const window = (w: any): QuotaWindow | null => {
    if (!w || typeof w.used_percent !== "number") return null;
    const seconds = Number(w.limit_window_seconds) || 0,
      weekly = seconds >= 6 * 86_400;
    return {
      key: weekly ? "seven_day" : "five_hour",
      label: weekly
        ? "Weekly"
        : seconds
          ? Math.round(seconds / 3600) + "-hour"
          : "Limit",
      percent: Math.min(100, w.used_percent),
      resetsAt: typeof w.reset_at === "number" ? w.reset_at * 1000 : null,
      status: limit.limit_reached ? "limit_reached" : "allowed",
    };
  };
  const windows = [
    window(limit?.primary_window),
    window(limit?.secondary_window),
  ].filter((w): w is QuotaWindow => !!w);
  if (!windows.length) return null;
  return {
    at,
    provider: "codex",
    plan: typeof body.plan_type === "string" ? body.plan_type : undefined,
    status: limit.limit_reached ? "limit_reached" : "allowed",
    fiveHour: windows.find((w) => w.key === "five_hour") ?? null,
    weekly: windows.find((w) => w.key === "seven_day") ?? null,
    windows,
    extraUsage: {
      inUse: false,
      status: body.credits?.has_credits ? "allowed" : "rejected",
      reason: null,
    },
  };
}

/** No app server, including after expiry. Never borrow a different account's quota. */
export async function usageOfHome(
  home: string,
  now: number,
  fetcher: typeof fetch,
  want?: string,
): Promise<ChatGPTUsage | null> {
  try {
    const response = await accountRequest(
      home,
      "usage",
      { signal: AbortSignal.timeout(10000) },
      fetcher,
      want,
    );
    return response.ok ? parseChatGPTUsage(await response.json(), now) : null;
  } catch {
    return null;
  }
}

/** Only use the computer's quota for a board plan when their identities match. */
export async function chatGPTUsage(
  now = Date.now(),
  fetcher: typeof fetch = fetch,
  since = 0,
): Promise<ChatGPTUsage | null> {
  const plan = chatGPTPlanProfile(),
    want = plan?.email?.toLowerCase();
  if (plan && !want) return null;
  return chatGPTUsageIn(accountHome("own"), now, fetcher, false, since, want);
}

const heldIn = new Map<string, { at: number; value: ChatGPTUsage | null }>();
/** Owner 18 Dec: the usage of the ChatGPT subscription signed in at one Codex home (a saved subscription's folder). */
export async function chatGPTUsageIn(
  home: string,
  now = Date.now(),
  fetcher: typeof fetch = fetch,
  refresh = false,
  since = 0,
  want?: string,
): Promise<ChatGPTUsage | null> {
  const key = JSON.stringify([home, want]),
    kept = heldIn.get(key);
  if (kept && kept.at >= since && now - kept.at < (refresh ? 15_000 : 60_000))
    return kept.value;
  const value = await usageOfHome(home, now, fetcher, want);
  heldIn.set(key, { at: now, value });
  return value;
}
