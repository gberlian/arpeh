/** Models offered by the workspace's selected connection. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { accountModels } from "./codex-models.ts";
import { claudeCodeModels } from "./claude-code.ts";
import {
  CLAUDE_CODE_EFFORTS,
  CLAUDE_DEFAULT,
  CODEX_DEFAULT,
  RELAY,
  legacyGPT,
  responsesEfforts,
  usesChatGPTPlan,
  usesClaudeCode,
  type HarnessConfig,
  type ThinkingEffort,
} from "./provider.ts";
import { chatGPTPlanModels } from "./chatgpt-plan.ts";
import { OWN } from "./subscriptions.ts";
import { updateClaudeProgram } from "./claude-program.ts";

export type CatalogModel = Listed & {
  unlisted?: boolean;
  provider: "claude" | "codex";
};
const CLAUDE_BASE = [
  "claude-opus-5-6",
  "claude-sonnet-5-6",
  "claude-haiku-5-5",
];
const credentials = () =>
  process.env.JSX_AI_CLAUDE_CREDENTIALS ||
  `${process.env.USERPROFILE || process.env.HOME}/.claude/.credentials.json`;
type Listed = {
  id: string;
  name: string;
  efforts?: ThinkingEffort[];
  defaultEffort?: ThinkingEffort;
};
type ListKind =
  "claude" | "claude-api" | "claude-code" | "codex" | "chatgpt-plan";
type CatalogCache = Partial<
  Record<
    ListKind | `claude-code:${string}` | `codex:${string}`,
    { at: number; models: Listed[] }
  >
>;
/** Owner 7 Dec: the providers' model lists are read once a day (Settings > Refresh models reads them now), kept on disk
 * in the workspace's .board so a restart does not read them again. An empty answer is retried after 30 s. */
export const CATALOG_TTL = 86_400_000;
const memory = new Map<string, CatalogCache>();
const failed = new Map<string, number>();
const loading = new Map<string, Promise<Listed[]>>();
const notes = new Map<string, string>();
const LIST_NAMES: Record<ListKind, string> = {
  "claude-code": "Claude",
  claude: "Claude",
  "claude-api": "The Claude API",
  codex: "ChatGPT",
  "chatgpt-plan": "ChatGPT",
};
/** What the last refresh of this catalog file could not read, in plain words. */
export const catalogNotes = (file: string) =>
  [...notes]
    .filter(([key]) => key.startsWith(file + "|"))
    .map(([, note]) => note);
export const catalogFile = (root: string, ray: string) =>
  path.join(root, ray, ".board", "model-catalog.json");
function readCache(file: string): CatalogCache {
  const held = memory.get(file);
  if (held) return held;
  let cache: CatalogCache = {};
  try {
    if (file) cache = JSON.parse(readFileSync(file, "utf8"));
  } catch {}
  memory.set(file, cache);
  return cache;
}
async function cachedList(
  file: string,
  kind: keyof CatalogCache,
  refresh: boolean,
  load: () => Promise<Listed[]>,
): Promise<Listed[]> {
  const cache = readCache(file),
    held = cache[kind],
    key = file + "|" + kind;
  if (
    !refresh &&
    held?.models.length &&
    Date.now() - held.at < CATALOG_TTL &&
    (!kind.startsWith("codex") ||
      held.models.every((model) => Array.isArray(model.efforts)))
  )
    return held.models;
  if (!refresh && (failed.get(key) ?? 0) > Date.now())
    return held?.models ?? [];
  const underway = loading.get(key);
  if (underway) return underway;
  const pending = load()
    .then((models) => {
      if (!models.length) {
        failed.set(key, Date.now() + 30_000);
        // Owner 22 Dec: a refresh that reads nothing says so instead of quietly showing the old list.
        if (refresh)
          notes.set(
            key,
            LIST_NAMES[kind.split(":")[0] as ListKind] +
              " listed no models" +
              (held?.models.length
                ? "; the list read on " +
                  new Date(held.at).toISOString().slice(0, 10) +
                  " is kept."
                : "."),
          );
        return held?.models ?? [];
      }
      failed.delete(key);
      notes.delete(key);
      cache[kind] = { at: Date.now(), models };
      if (file) {
        try {
          mkdirSync(path.dirname(file), { recursive: true });
          writeFileSync(file, JSON.stringify(cache, null, 2) + "\n");
        } catch {}
      }
      return models;
    })
    .finally(() => loading.delete(key));
  loading.set(key, pending);
  return pending;
}

export const providerOfModel = (model: string): "claude" | "codex" =>
  /^claude/i.test(model) ? "claude" : "codex";

function matchesProvider(
  provider: HarnessConfig["provider"],
  model: unknown,
): model is string {
  return (
    typeof model === "string" &&
    !!model &&
    model !== "default" &&
    !legacyGPT(model) &&
    providerOfModel(model) === provider
  );
}

export function workspaceModel(cfg: Pick<HarnessConfig, "model" | "provider">) {
  return matchesProvider(cfg.provider, cfg.model)
    ? cfg.model
    : cfg.provider === "codex"
      ? CODEX_DEFAULT
      : CLAUDE_DEFAULT;
}

/** Claude's model list, using the same connection as the turns. */
export async function claudeModels(
  fetcher: typeof fetch = fetch,
  apiKey?: string,
): Promise<{ id: string; name: string }[]> {
  let models: { id: string; name: string }[] = [];
  try {
    // The Claude Code login's token, as jsx-ai signs Claude turns (its authHeaders); never logged.
    const headers = new Headers({ "anthropic-version": "2023-06-01" });
    if (apiKey) headers.set("x-api-key", apiKey);
    else {
      const token = JSON.parse(readFileSync(credentials(), "utf8"))
        ?.claudeAiOauth?.accessToken;
      if (typeof token !== "string" || !token) throw Error("no Claude login");
      headers.set("Authorization", "Bearer " + token);
      headers.set("anthropic-beta", "claude-code-20250219,oauth-2025-04-20");
      headers.set("x-app", "cli");
    }
    const base = (
      apiKey
        ? "https://api.anthropic.com"
        : RELAY || "https://api.anthropic.com"
    ).replace(/\/$/, "");
    const response = await fetcher(base + "/v1/models?limit=100", {
      headers,
      signal: AbortSignal.timeout(6000),
    });
    const data = response.ok
      ? ((
          (await response.json()) as {
            data?: { id?: unknown; display_name?: unknown }[];
          }
        ).data ?? [])
      : [];
    models = data.flatMap((m) =>
      typeof m.id === "string"
        ? [
            {
              id: m.id,
              name: typeof m.display_name === "string" ? m.display_name : m.id,
            },
          ]
        : [],
    );
  } catch {}
  return models;
}

/** Use the same per-account catalog as the picker. Unknown or stale is not a refusal: let the provider decide. */
export function offersModel(
  file: string,
  provider: "claude" | "codex",
  id: string,
  model: string,
) {
  const kind = provider === "claude" ? "claude-code" : "codex";
  const key =
    id === "plan"
      ? "chatgpt-plan"
      : id === OWN
        ? kind
        : (`${kind}:${id}` as const);
  const list = readCache(file)[key];
  return (
    !list?.models.length ||
    Date.now() - list.at >= CATALOG_TTL ||
    list.models.some((m) => m.id === model)
  );
}

/** What one subscription offers, as its provider lists it. Each list is kept by itself, so one that cannot be read keeps its last. */
export function subscriptionList(
  file: string,
  provider: "claude" | "codex",
  id: string,
  refresh: boolean,
): Promise<Listed[]> {
  if (id === "plan")
    return cachedList(file, "chatgpt-plan", refresh, async () =>
      (await chatGPTPlanModels().catch(() => [])).map((m) => ({
        ...m,
        efforts: responsesEfforts(m.id),
      })),
    );
  const own = id === OWN || id === "apikey" || id === "relay",
    kind =
      provider === "claude" ? ("claude-code" as const) : ("codex" as const);
  return cachedList(file, own ? kind : `${kind}:${id}`, refresh, () =>
    provider === "claude"
      ? claudeCodeModels(own ? OWN : id)
      : accountModels(own ? OWN : id),
  );
}
/** Owner 25 Dec: subscriptions do not all offer the same models (one had no Opus), and a turn may run on any of them.
 * The longest list gives the order. */
async function subscriptionLists(
  file: string,
  provider: "claude" | "codex",
  refresh: boolean,
  accounts: string[] = [OWN],
): Promise<Listed[]> {
  if (provider === "claude" && refresh)
    await updateClaudeProgram().catch(() => {});
  const lists = await Promise.all(
    accounts.map((id) =>
      subscriptionList(file, provider, id, refresh).catch(() => []),
    ),
  );
  const all = new Map<string, Listed>();
  for (const m of lists.sort((a, b) => b.length - a.length).flat())
    if (!all.has(m.id)) all.set(m.id, m);
  return [...all.values()];
}

/** Keep model order and include saved or manually configured models for the selected provider. */
export async function modelCatalog(
  cfg?:
    | (Pick<HarnessConfig, "provider"> & Partial<Pick<HarnessConfig, "auth">>)
    | null,
  saved?: unknown,
  extra = process.env.RAY_BOARD_MODELS ?? "",
  cache: { file?: string; refresh?: boolean; accounts?: string[] } = {},
): Promise<CatalogModel[]> {
  const apiKey =
    cfg?.provider !== "claude" || cfg.auth === "apikey"
      ? process.env.ANTHROPIC_API_KEY?.trim()
      : undefined;
  const claudeOn =
    cfg?.provider !== "codex" &&
    (cfg?.provider === "claude" ||
      !!apiKey ||
      !!RELAY ||
      existsSync(credentials()));
  const file = cache.file ?? "",
    refresh = !!cache.refresh;
  const direct =
    cfg?.auth === "chatgpt-plan" &&
    usesChatGPTPlan({ provider: cfg.provider, auth: cfg.auth });
  const nativeClaude =
    cfg?.provider === "claude" &&
    !!cfg.auth &&
    usesClaudeCode({ provider: cfg.provider, auth: cfg.auth });
  const [claude, codex] = await Promise.all([
    claudeOn
      ? nativeClaude
        ? subscriptionLists(file, "claude", refresh, cache.accounts)
        : cachedList(file, apiKey ? "claude-api" : "claude", refresh, () =>
            claudeModels(fetch, apiKey),
          )
      : Promise.resolve([]),
    cfg?.provider === "claude"
      ? Promise.resolve([])
      : direct && !cache.accounts
        ? cachedList(file, "chatgpt-plan", refresh, () =>
            chatGPTPlanModels().catch((error) => {
              if (refresh) throw error;
              return [];
            }),
          )
        : subscriptionLists(file, "codex", refresh, cache.accounts),
  ]);
  const entries = new Map<string, CatalogModel>();
  const add = (
    id: string,
    name = id,
    settings?: Pick<Listed, "efforts" | "defaultEffort">,
  ) => {
    const provider = providerOfModel(id);
    // A GPT model named only by the saved choice (the plan's model list could not be read) still offers its thinking levels.
    const known =
      settings ??
      (provider === "codex" && responsesEfforts(id).length
        ? { efforts: responsesEfforts(id) }
        : undefined);
    if (
      (!cfg || cfg.provider === provider) &&
      !legacyGPT(id) &&
      !entries.has(id)
    )
      entries.set(id, { id, name, provider, ...known });
  };
  if (claudeOn) {
    for (const m of claude)
      add(
        m.id,
        m.name,
        nativeClaude ? { efforts: [...CLAUDE_CODE_EFFORTS] } : undefined,
      );
    if (!claude.length)
      (nativeClaude ? [CLAUDE_DEFAULT] : CLAUDE_BASE).forEach((id) => add(id));
  }
  for (const m of codex)
    add(m.id, m.name, {
      efforts: m.efforts?.length ? m.efforts : responsesEfforts(m.id),
      defaultEffort: m.defaultEffort,
    });
  // Compatibility IDs can still be used by existing chats, but must not displace a listed revision in the picker.
  const offered = new Set(entries.keys());
  if ((!direct || !codex.length) && (cfg?.provider === "codex" || codex.length))
    add(CODEX_DEFAULT, CODEX_DEFAULT, {
      efforts: responsesEfforts(CODEX_DEFAULT),
    });
  for (const id of extra
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean))
    add(id);
  if (typeof saved === "string" && saved && saved !== "default") add(saved);
  for (const model of entries.values())
    if (
      !offered.has(model.id) &&
      (model.provider === "claude" ? claude.length : codex.length)
    )
      model.unlisted = true;
  return [...entries.values()].sort(
    (a, b) =>
      (a.provider === "claude" ? 0 : 1) - (b.provider === "claude" ? 0 : 1),
  );
}

/** A chat can retain an old model selection after the workspace changes connections. Only apply compatible choices. */
export function configForModel<T extends HarnessConfig>(
  cfg: T,
  model?: string,
): T {
  const selected = matchesProvider(cfg.provider, model)
    ? model
    : workspaceModel(cfg);
  return {
    ...cfg,
    model: selected,
    effort: selected === cfg.model ? cfg.effort : undefined,
  };
}
