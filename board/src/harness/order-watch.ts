/** Delay warnings must work even when the personal agent itself has no quota.
 * The board writes only timing and IDs. The chat runs in a separate process and
 * reads the same snapshot as Notifications, rechecking access and corrections. */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Notice } from "../notice-types.ts";
import type { Order } from "./orders.ts";
import type { RequestState } from "./project-chats.ts";
import { archivedTarget, keepRecord } from "./sent-requests.ts";

export const delayMinutes = 5;
const labels = {
  waiting: "Still queued",
  paused: "Started but waiting to resume",
  quiet: "No visible progress",
  quota: "Waiting for subscription quota",
  provider: "Waiting for the provider",
  unknown: "Cannot verify progress",
};
/** Owner 1 Jan: "those notifications are annoying covering my screen". What is only queued, or goes on by itself,
 * never notifies. A running reply that went quiet may have stopped, so it does. Failed and stopped requests are
 * reported by followOrders. */
const notifies = (reason: keyof typeof labels) => reason === "quiet";
type Observation = {
  id: string;
  reason: keyof typeof labels;
  since: number;
  checked: number;
};
type Snapshot = { at: number; pending: Record<string, Observation> };

export function readWatch(dir: string): Snapshot {
  try {
    return JSON.parse(readFileSync(path.join(dir, "watch.json"), "utf8"));
  } catch (e) {
    // A damaged cache must not prevent other notifications or the next scan.
    if ((e as NodeJS.ErrnoException).code !== "ENOENT")
      console.error("Reading delegation watch:", e);
    return { at: 0, pending: {} };
  }
}
export function saveWatch(dir: string, snapshot: Snapshot) {
  keepRecord(dir, { ...snapshot, turn: "watch" });
}

/** No age-only diagnosis for a running job. Old boards without activity data
 * and unreachable boards can only tell us that progress is unverified. */
export function observe(
  order: Order,
  now: RequestState,
  checked: number,
  prior?: Observation,
): Observation {
  const reason =
    now.hold ??
    (now.state === "waiting"
      ? now.turn
        ? "paused"
        : "waiting"
      : now.state === "working" && now.activityAt
        ? "quiet"
        : "unknown");
  const sent = Date.parse(order.at);
  const same = prior?.reason === reason ? prior : undefined;
  const since =
    reason === "quiet"
      ? Math.max(sent, now.activityAt!)
      : reason === "waiting"
        ? sent
        : (same?.since ?? checked);
  const id = same?.since === since ? same.id : crypto.randomUUID();
  return { id, reason, since, checked };
}

export function watchView(
  dir: string,
  root: string,
  owner: boolean,
  may: string[],
  seen = new Set<string>(),
) {
  const snapshot = readWatch(dir),
    alerts: Notice[] = [],
    /** Waiting past the limit: the personal agent can tell when asked. */
    held: Notice[] = [];
  let pending = 0;
  for (const [turn, item] of Object.entries(snapshot.pending)) {
    let order: Order;
    try {
      order = JSON.parse(
        readFileSync(path.join(dir, "orders", turn + ".json"), "utf8"),
      );
    } catch {
      continue;
    }
    if (
      order.moved ||
      order.back ||
      order.told ||
      (order.board ? !owner : !may.includes(order.ray)) ||
      archivedTarget(root, order)
    )
      continue;
    pending++;
    const mins = Math.floor((item.checked - item.since) / 60_000);
    if (mins < delayMinutes) continue;
    (notifies(item.reason) ? alerts : held).push({
      kind: "delay",
      ids: [item.id],
      seen: seen.has(item.id),
      at: new Date(item.since + delayMinutes * 60_000).toISOString(),
      who: order.target,
      ray: order.ray,
      project: "",
      href: order.href,
      ...(order.board ? { board: order.board } : {}),
      text: `${labels[item.reason]} for ${mins} min.`,
      note: order.words.join(" ").slice(0, 160),
    });
  }
  return {
    alerts,
    held,
    watch: {
      at: snapshot.at,
      pending,
      delayed: alerts.length,
      waiting: held.length,
      delayMinutes,
    },
  };
}
