/**
 * The Claude subscription's quota (owner 10 Dec: 5-hour and weekly usage above the chat, details on click).
 * The signed-in Claude Code reports it with every reply as a rate_limit_event line; the board keeps the newest one.
 */
export type QuotaWindow = { key: string; label: string; percent: number; resetsAt: number | null; status: string };
export type SubscriptionUsage = {
  at: number; status: string; fiveHour: QuotaWindow | null; weekly: QuotaWindow | null; windows: QuotaWindow[];
  extraUsage: { inUse: boolean; status: string; reason: string | null };
};

const LABELS: Record<string, string> = { five_hour: "5-hour", seven_day: "Weekly", seven_day_opus: "Weekly, Opus", seven_day_sonnet: "Weekly, Sonnet" };
const STALE_MS = 30 * 60_000;
let latest: SubscriptionUsage | null = null;
let pending: Promise<unknown> | null = null;

/** The newest quota report in a Claude Code stream-json output, or null when it has none. */
export function parseQuota(output: string, at = Date.now()): SubscriptionUsage | null {
  let found: SubscriptionUsage | null = null;
  for (const line of output.split("\n")) {
    if (!line.includes('"rate_limit_event"')) continue;
    try {
      const info = JSON.parse(line)?.rate_limit_info;
      if (!info || typeof info !== "object") continue;
      const windows: QuotaWindow[] = [];
      for (const [key, raw] of Object.entries((info.unifiedWindows ?? {}) as Record<string, any>)) {
        if (!raw || !Number.isFinite(raw.utilization)) continue;
        windows.push({ key, label: LABELS[key] ?? key.replace(/_/g, " "), percent: Math.round(raw.utilization * 1000) / 10,
          resetsAt: Number.isFinite(raw.resetsAt) ? raw.resetsAt * 1000 : null, status: String(raw.status ?? "") });
      }
      if (!windows.length) continue;
      found = { at, status: String(info.status ?? ""), windows,
        fiveHour: windows.find(w => w.key === "five_hour") ?? null, weekly: windows.find(w => w.key === "seven_day") ?? null,
        extraUsage: { inUse: !!info.isUsingOverage, status: String(info.overageStatus ?? ""), reason: typeof info.overageDisabledReason === "string" ? info.overageDisabledReason : null } };
    } catch { /* not a quota line */ }
  }
  return found;
}

/** Keep the quota report from a Claude Code reply, if it has one. */
export function noteQuota(output: string, at = Date.now()): SubscriptionUsage | null {
  const found = parseQuota(output, at);
  if (found) latest = found;
  return found;
}

/** The newest reading. Asks Claude Code for one (probe) when there is none, it is over 30 minutes old, or refresh is set. */
export async function subscriptionUsage(probe: () => Promise<unknown>, refresh = false, now = Date.now()): Promise<SubscriptionUsage | null> {
  if (refresh || !latest || now - latest.at > STALE_MS) {
    pending ??= probe().catch(() => null).finally(() => { pending = null; });
    await pending;
  }
  return latest;
}
export const forgetQuota = () => { latest = null; pending = null; };
