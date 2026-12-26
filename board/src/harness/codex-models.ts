import { accountHome, accountRequest } from "./chatgpt-account.ts";
import {
  isThinkingEffort,
  responsesEfforts,
  type ThinkingEffort,
} from "./provider.ts";

/** Fetch in the same account as Responses. The model catalog caches each list separately. */
export async function accountModels(id: string) {
  const r = await accountRequest(accountHome(id), "models", {
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) return [];
  const { models } = await r.json();
  return (Array.isArray(models) ? models : []).flatMap((m) => {
    if (typeof m?.slug !== "string" || m.visibility !== "list") return [];
    const levels: ThinkingEffort[] = (
      Array.isArray(m.supported_reasoning_levels)
        ? m.supported_reasoning_levels
        : []
    )
      .map((r: any) => r?.effort)
      .filter(isThinkingEffort);
    return [
      {
        id: m.slug,
        name: typeof m.display_name === "string" ? m.display_name : m.slug,
        efforts: levels.length ? levels : responsesEfforts(m.slug),
        defaultEffort: isThinkingEffort(m.default_reasoning_level)
          ? m.default_reasoning_level
          : undefined,
      },
    ];
  });
}
