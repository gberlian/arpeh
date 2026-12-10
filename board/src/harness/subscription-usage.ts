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
// One reading per subscription (owner 10 Dec: each workspace can use its own).
const latest = new Map<string, SubscriptionUsage>();
const pending = new Map<string, Promise<unknown>>();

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

/** Keep the quota report from a Claude Code reply, if it has one, for the subscription that made it. */
export function noteQuota(output: string, at = Date.now(), account = ""): SubscriptionUsage | null {
  const found = parseQuota(output, at);
  if (found) latest.set(account, found);
  return found;
}

/** The newest reading of one subscription. Asks Claude Code for one (probe) when there is none, it is over 30 minutes old, or refresh is set. */
export async function subscriptionUsage(probe: () => Promise<unknown>, refresh = false, now = Date.now(), account = ""): Promise<SubscriptionUsage | null> {
  const held = latest.get(account);
  if (refresh || !held || now - held.at > STALE_MS) {
    let ask = pending.get(account);
    if (!ask) {
      const started: Promise<unknown> = probe().catch(() => null).finally(() => { if (pending.get(account) === started) pending.delete(account); });
      pending.set(account, ask = started);
    }
    await ask;
  }
  return latest.get(account) ?? null;
}
export const forgetQuota = (account?: string) => {
  if (account === undefined) { latest.clear(); pending.clear(); } else { latest.delete(account); pending.delete(account); }
};
