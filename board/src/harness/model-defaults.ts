/** Owner 22 Dec: new workspaces start on Opus 5.6 with high thinking (Claude) or GPT-6.3-Astra (GPT); Settings changes
 * either next to Refresh models. Kept board-wide in the install folder; existing workspaces keep their own model. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { installDir } from "../config.ts";
import { chatGPTPlanProfile } from "./chatgpt-plan.ts";
import {
  catalogNotes,
  modelCatalog,
  providerOfModel,
  type CatalogModel,
} from "./model-catalog.ts";
import { isThinkingEffort, type ThinkingEffort } from "./provider.ts";

export type ModelDefault = { model: string; effort?: ThinkingEffort };
export type ModelDefaults = Record<"claude" | "codex", ModelDefault>;
export const BUILT_IN_DEFAULTS: ModelDefaults = {
  claude: { model: "claude-opus-5-6", effort: "high" },
  codex: { model: "gpt-6.3-astra" },
};
export const modelDefaultsFile = () =>
  path.join(installDir(), "model-defaults.json");
const MODEL_ID = /^[a-z0-9][a-z0-9.-]{1,80}$/i;

function valid(
  provider: "claude" | "codex",
  value: unknown,
): ModelDefault | null {
  const v = value as { model?: unknown; effort?: unknown } | null;
  if (
    !v ||
    typeof v.model !== "string" ||
    !MODEL_ID.test(v.model) ||
    providerOfModel(v.model) !== provider
  )
    return null;
  return {
    model: v.model,
    ...(isThinkingEffort(v.effort) ? { effort: v.effort } : {}),
  };
}

export function readModelDefaults(file = modelDefaultsFile()): ModelDefaults {
  let saved: Record<string, unknown> = {};
  try {
    if (existsSync(file)) saved = JSON.parse(readFileSync(file, "utf8")) ?? {};
  } catch {}
  return {
    claude: valid("claude", saved.claude) ?? BUILT_IN_DEFAULTS.claude,
    codex: valid("codex", saved.codex) ?? BUILT_IN_DEFAULTS.codex,
  };
}

export const newWorkspaceModel = (
  provider: "claude" | "codex",
  file?: string,
): ModelDefault => readModelDefaults(file)[provider];

export function saveModelDefaults(
  input: unknown,
  file = modelDefaultsFile(),
): ModelDefaults {
  const body = (input ?? {}) as Record<string, unknown>,
    next = readModelDefaults(file);
  let changed = false;
  for (const provider of ["claude", "codex"] as const) {
    if (body[provider] === undefined) continue;
    const effort = (body[provider] as { effort?: unknown } | null)?.effort;
    if (effort !== undefined && effort !== "" && !isThinkingEffort(effort))
      throw Error("Choose a thinking level.");
    const pick = valid(provider, body[provider]);
    if (!pick)
      throw Error(
        "Choose a " + (provider === "claude" ? "Claude" : "GPT") + " model.",
      );
    next[provider] = pick;
    changed = true;
  }
  if (!changed) throw Error("Choose a model.");
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(next, null, 2) + "\n");
  return next;
}

/** The two defaults with the models each could be: those of every signed-in subscription. */
export async function modelDefaultsView(refresh: boolean) {
  const defaults = readModelDefaults(),
    file = path.join(installDir(), "model-catalog.json"),
    notes: string[] = [];
  const plan = !!chatGPTPlanProfile()?.connected;
  const list = (p: Promise<CatalogModel[]>) =>
    p.catch((error: Error) => {
      notes.push(error.message);
      return [] as CatalogModel[];
    });
  const { customModels, customUrl } = await import("./custom-urls.ts"),
    { listSubscriptions, subscriptionInUse } =
      await import("./subscriptions.ts");
  const { accounts } = await listSubscriptions(),
    signedIn = (provider: string) => {
      const ids = accounts
        .filter((a) => a.provider === provider && a.signedIn)
        .map((a) => a.id);
      return ids.length ? ids : undefined;
    };
  const own = (provider: "claude" | "codex"): CatalogModel[] | undefined => {
    const row = customUrl(subscriptionInUse(provider)),
      saved = defaults[provider].model;
    if (!row) return;
    const models = customModels(row, provider).map((m) => ({
      id: m.id,
      name: m.name,
      provider,
      ...(m.efforts ? { efforts: m.efforts } : {}),
    }));
    return models.some((m) => m.id === saved)
      ? models
      : [...models, { id: saved, name: saved, provider }];
  };
  const [claude, codex] = await Promise.all([
    own("claude") ??
      list(
        modelCatalog(
          { provider: "claude", auth: "oauth" },
          defaults.claude.model,
          undefined,
          { file, refresh, accounts: signedIn("claude") },
        ),
      ),
    own("codex") ??
      list(
        modelCatalog(
          { provider: "codex", auth: plan ? "chatgpt-plan" : "oauth" },
          defaults.codex.model,
          undefined,
          {
            file,
            refresh,
            accounts: plan
              ? [
                  "plan",
                  ...(signedIn("codex") ?? []).filter((id) => id !== "own"),
                ]
              : signedIn("codex"),
          },
        ),
      ),
  ]);
  if (refresh) notes.push(...catalogNotes(file));
  return {
    ...defaults,
    models: { claude, codex },
    ...(notes.length ? { notes } : {}),
  };
}
