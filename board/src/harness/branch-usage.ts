/** Owner 1 Jan: the meter above a branch's chat shows the subscription that answers that branch, on the branch's own model. */
import { chatGPTUsage, chatGPTUsageIn } from "./chatgpt-usage.ts";
import { accountHome } from "./chatgpt-account.ts";
import { probeClaudeCodeQuotaOf } from "./claude-code.ts";
import {
  answeringAccount,
  customUsage,
  usageHere,
  type CustomUsage,
} from "./custom-url-usage.ts";
import { customUrl, isCustomId } from "./custom-urls.ts";
import { chatSubscriptions } from "./project-chats.ts";
import { subscriptionUsage } from "./subscription-usage.ts";
import type { Asked } from "./turn-routing.ts";

const MINUTE = 60_000,
  kept = new Map<string, { at: number; usage: Promise<CustomUsage> }>();
/** Every open page asks each minute; the address behind a custom URL is asked at most once a minute. */
function usageBehind(id: string, refresh: boolean, own: boolean) {
  const row = customUrl(id);
  if (!row) return;
  // A teammate never gets a reading from the owner's own sign-ins.
  const slot = id + (own ? "" : " teammate"),
    held = kept.get(slot);
  if (held && Date.now() - held.at < (refresh ? 5_000 : MINUTE))
    return held.usage;
  const usage = customUsage(row, own ? usageHere(refresh) : undefined);
  kept.set(slot, { at: Date.now(), usage });
  return usage;
}

async function readingOf(
  { id, provider }: Asked,
  refresh: boolean,
  own: boolean,
) {
  if (isCustomId(id)) {
    const usage = await usageBehind(id, refresh, own);
    if (!usage || "error" in usage) return { custom: true };
    const only = answeringAccount(
      usage.accounts.filter((a) => a.provider === provider),
    );
    if (!only) return { custom: true };
    const windows = (
      [
        ["5-hour", only.fiveHour],
        ["Weekly", only.weekly],
      ] as const
    ).flatMap(([label, w]) => (w ? [{ label, ...w, status: "allowed" }] : []));
    return {
      custom: true,
      email: only.email,
      at: usage.at,
      fiveHour: only.fiveHour,
      weekly: only.weekly,
      windows,
    };
  }
  if (provider === "codex")
    return id === "plan"
      ? chatGPTUsage()
      : chatGPTUsageIn(accountHome(id), Date.now(), fetch, refresh);
  const ask = () => probeClaudeCodeQuotaOf(id),
    usage = await subscriptionUsage(ask, false, Date.now(), id);
  return usage && !usage.failed && refresh && Date.now() - usage.at > MINUTE
    ? subscriptionUsage(ask, true, Date.now(), id)
    : usage;
}

/** Null when the board has no list to choose from, such as an API key. */
export async function branchUsage(
  root: string,
  ray: string,
  want: {
    chat?: string;
    provider?: string;
    model?: string;
    refresh: boolean;
    own: boolean;
  },
) {
  const on = await chatSubscriptions(root, ray, want.chat, want.model).catch(
    () => undefined,
  );
  const now = on?.asked.find((a) => a.state === "answers") ?? on?.asked[0];
  if (!on) return want.chat ? { error: "Branch usage unavailable." } : null;
  if (!now)
    return { ...on, error: "No available subscription offers this model." };
  if (now.id === "apikey" || now.id === "relay")
    return {
      ...on,
      error: "This connection does not report subscription usage.",
    };
  if (!want.chat && want.provider && want.provider !== on.provider) return null;
  const usage = await readingOf(now, want.refresh, want.own);
  return {
    ...(usage ?? {
      error:
        (now.provider === "codex" ? "ChatGPT" : "Claude") +
        " did not report this subscription’s usage.",
    }),
    provider: on.provider,
    model: on.model,
    effort: on.effort,
    account: now.id,
    asked: on.asked,
  };
}
