import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { installDir } from "../config.ts";
/**
 * The Claude subscription's quota (owner 10 Dec: 5-hour and weekly usage above the chat, details on click).
 * The signed-in Claude Code reports it with every reply as a rate_limit_event line; the board keeps the newest one.
 */
export type QuotaWindow = {
  key: string;
  label: string;
  percent: number;
  resetsAt: number | null;
  status: string;
};
export type SubscriptionUsage = {
  at: number;
  status: string;
  fiveHour: QuotaWindow | null;
  weekly: QuotaWindow | null;
  windows: QuotaWindow[];
  extraUsage: { inUse: boolean; status: string; reason: string | null };
  /** Claude was asked again and did not answer: the last reading, made at `at`. */
  failed?: boolean;
};

const LABELS: Record<string, string> = {
  five_hour: "5-hour",
  seven_day: "Weekly",
  seven_day_opus: "Weekly, Opus",
  seven_day_sonnet: "Weekly, Sonnet",
};
const STALE_MS = 5 * 60_000;
// One reading per subscription (owner 10 Dec: each workspace can use its own).
const latest = new Map<string, SubscriptionUsage>();
// Owner 11 Dec: each turn runs in its own process, so a reading is also kept in a file the board's process reads.
const quotaFile = () =>
  process.env.APETOWN_QUOTA_FILE ||
  path.join(installDir(), "subscriptions", "usage.json");
function readShared(): Record<string, SubscriptionUsage> {
  try {
    const all = JSON.parse(readFileSync(quotaFile(), "utf8"));
    return all && typeof all === "object" ? all : {};
  } catch {
    return {};
  }
}
function writeShared(all: Record<string, SubscriptionUsage>) {
  try {
    const file = quotaFile(),
      tmp = file + "." + process.pid + ".tmp";
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(tmp, JSON.stringify(all));
    renameSync(tmp, file);
  } catch {
    /* the reading stays in memory */
  }
}
// Owner 21 Dec ("102% used"): Claude counts the request that crossed the limit in full, so a used-up window read over 100%.
const capWindow = (w: QuotaWindow | null) =>
  w && w.percent > 100 ? { ...w, percent: 100 } : w;
function newest(account: string): SubscriptionUsage | undefined {
  const mine = latest.get(account),
    shared = readShared()[account];
  const found = shared && (!mine || shared.at > mine.at) ? shared : mine;
  return (
    found && {
      ...found,
      windows: found.windows.map((w) => capWindow(w)!),
      fiveHour: capWindow(found.fiveHour),
      weekly: capWindow(found.weekly),
    }
  );
}
/** The newest quota reading of one subscription, or null. */
export const quotaReading = (account: string) => newest(account) ?? null;
const pending = new Map<string, Promise<unknown>>();

/** The newest quota report in a Claude Code stream-json output, or null when it has none. */
export function parseQuota(
  output: string,
  at = Date.now(),
): SubscriptionUsage | null {
  let found: SubscriptionUsage | null = null;
  for (const line of output.split("\n")) {
    if (!line.includes('"rate_limit_event"')) continue;
    try {
      const info = JSON.parse(line)?.rate_limit_info;
      if (!info || typeof info !== "object") continue;
      const windows: QuotaWindow[] = [];
      for (const [key, raw] of Object.entries(
        (info.unifiedWindows ?? {}) as Record<string, any>,
      )) {
        if (!raw || !Number.isFinite(raw.utilization)) continue;
        windows.push({
          key,
          label: LABELS[key] ?? key.replace(/_/g, " "),
          percent: Math.min(100, Math.round(raw.utilization * 1000) / 10),
          resetsAt: Number.isFinite(raw.resetsAt) ? raw.resetsAt * 1000 : null,
          status: String(raw.status ?? ""),
        });
      }
      if (!windows.length) continue;
      found = {
        at,
        status: String(info.status ?? ""),
        windows,
        fiveHour: windows.find((w) => w.key === "five_hour") ?? null,
        weekly: windows.find((w) => w.key === "seven_day") ?? null,
        extraUsage: {
          inUse: !!info.isUsingOverage,
          status: String(info.overageStatus ?? ""),
          reason:
            typeof info.overageDisabledReason === "string"
              ? info.overageDisabledReason
              : null,
        },
      };
    } catch {
      /* not a quota line */
    }
  }
  return found;
}

/** Keep the quota report from a Claude Code reply, if it has one, for the subscription that made it. */
export function noteQuota(
  output: string,
  at = Date.now(),
  account = "",
): SubscriptionUsage | null {
  const found = parseQuota(output, at);
  if (found) {
    latest.set(account, found);
    const all = readShared();
    if (!all[account] || all[account].at <= found.at) {
      all[account] = found;
      writeShared(all);
    }
  }
  return found;
}

/** The newest reading of one subscription. Asks Claude Code for one (probe) when there is none, it is over 5 minutes old, or refresh is set.
 * Without an answer the last reading is marked failed, and one whose windows have all reset says nothing about now: null. */
export async function subscriptionUsage(
  probe: () => Promise<unknown>,
  refresh = false,
  now = Date.now(),
  account = "",
): Promise<SubscriptionUsage | null> {
  const held = newest(account);
  if (held && !refresh && now - held.at <= STALE_MS) return held;
  let ask = pending.get(account);
  if (!ask) {
    const started: Promise<unknown> = probe()
      .catch(() => null)
      .finally(() => {
        if (pending.get(account) === started) pending.delete(account);
      });
    pending.set(account, (ask = started));
  }
  await ask;
  const read = newest(account);
  if (!read || !held || read.at > held.at) return read ?? null;
  return read.windows.some((w) => !w.resetsAt || w.resetsAt > now)
    ? { ...read, failed: true }
    : null;
}
export const forgetQuota = (account?: string) => {
  if (account === undefined) {
    latest.clear();
    pending.clear();
    writeShared({});
    return;
  }
  latest.delete(account);
  pending.delete(account);
  const all = readShared();
  if (account in all) {
    delete all[account];
    writeShared(all);
  }
};
