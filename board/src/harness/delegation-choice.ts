/** The personal agent chooses a model and effort. It needs the destination's
 * authorized options, not the sign-ins of the board where the person wrote. */
import { setTimeout as sleep } from "node:timers/promises";
import { currentModels } from "../current-models.ts";
import {
  chatConnection,
  chatModels,
  profiles,
  type Profile,
} from "./chat-models.ts";
import { customUsage, usageHere } from "./custom-url-usage.ts";
import { customUrl, isCustomId } from "./custom-urls.ts";
import { readConfig } from "./provider.ts";
import { accepts, profileUsage, limitFromUsage } from "./turn-routing.ts";
import type { SubscriptionUsage } from "./subscription-usage.ts";

const time = (ms: number) =>
  new Date(ms).toISOString().slice(0, 16).replace("T", " ") + " UTC";
type Window = { percent: number; resetsAt: number | null; key?: string };
type Reading = { at: number; windows: Window[] };

/** Show only applicable, unexpired windows. Never add percentages across
 * subscriptions, nor assume a missing window or a passed reset means 100% left. */
export function usageText(q: Reading | null, model: string, now = Date.now()) {
  if (!q) return "unknown";
  const windows = q.windows.flatMap((w) => {
    if (!Number.isFinite(w.percent) || (w.resetsAt && w.resetsAt <= now))
      return [];
    const key = w.key ?? "";
    const family = /opus|sonnet/.exec(key)?.[0];
    if (family && !model.includes(family)) return [];
    const name =
      key === "five_hour"
        ? "5h"
        : key === "seven_day" || family
          ? "week" + (family ? " " + family : "")
          : "limit";
    const left =
      Math.round(Math.max(0, 100 - Math.max(0, w.percent)) * 10) / 10;
    return [
      name +
        " " +
        left +
        "% left" +
        (w.resetsAt ? " until " + time(w.resetsAt) : ""),
    ];
  });
  return windows.length
    ? windows.join(", ") + " (read " + time(q.at) + ")"
    : "unknown";
}

/** No model calls to probe usage. Read each account once, across all its models. */
async function readings(
  p: Profile,
  figures: boolean,
): Promise<{ direct: SubscriptionUsage | null; behind?: Reading[] }> {
  if (!isCustomId(p.id)) return { direct: await profileUsage(p) };
  const row = figures && customUrl(p.id);
  const usage = row && (await customUsage(row, usageHere(false)));
  if (!usage || "error" in usage) return { direct: null };
  return {
    direct: null,
    behind: usage.accounts
      .filter((a) => a.provider === p.provider)
      .map((a) => ({
        at: usage.at,
        windows: a.error
          ? []
          : [
              ...(a.fiveHour ? [{ ...a.fiveHour, key: "five_hour" }] : []),
              ...(a.weekly ? [{ ...a.weekly, key: "seven_day" }] : []),
            ],
      })),
  };
}

export async function modelChoices(
  root: string,
  ray: string,
  figures: boolean,
) {
  const saved = readConfig(root, ray);
  if (!saved) throw Error("No AI account for " + ray + ".");
  const models = currentModels(await chatModels(root, ray, saved));
  const pools = new Map<string, Promise<Profile[]>>();
  const seen = new Map<Profile, ReturnType<typeof readings>>();
  const groups = new Map<string, string[]>();
  const rows = await Promise.all(
    models.map(async (m) => {
      const want = chatConnection(saved, m.id, ray),
        key = want.provider + ":" + want.auth;
      if (!pools.has(key))
        pools.set(
          key,
          profiles(
            ray,
            want,
            want.provider === saved.provider && want.auth === saved.auth,
          ),
        );
      const pool = (await pools.get(key)!).filter((p) => accepts(p, want));
      if (!pool.length) return;
      const info = await Promise.all(
        pool.map(async (p) => {
          if (!seen.has(p))
            seen.set(
              p,
              Promise.race([
                readings(p, figures).catch(() => ({ direct: null })),
                sleep(4000, { direct: null }, { ref: false }),
              ]),
            );
          const { direct, behind } = await seen.get(p)!;
          const until = limitFromUsage(p, m.id, direct);
          if (until)
            return figures ? "used up until " + time(until) : "used up";
          if (!figures) return "no known block";
          return behind?.length
            ? behind.map((q) => usageText(q, m.id)).join(" / ")
            : usageText(direct, m.id);
        }),
      );
      return {
        model:
          m.id + " (thinking: " + (m.efforts?.join("/") || "default") + ")",
        usage: figures
          ? info.join(" | ")
          : info.every((x) => x === "used up")
            ? "used up"
            : "no known block",
      };
    }),
  );
  for (const row of rows)
    if (row)
      groups.set(row.usage, [...(groups.get(row.usage) ?? []), row.model]);
  if (!groups.size) throw Error("No current models listed for " + ray + ".");
  return [...groups]
    .map(([usage, names]) => names.join(", ") + " — " + usage)
    .join("\n");
}
