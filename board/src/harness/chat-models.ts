import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { installDir } from "../config.ts";
import {
  catalogFile,
  configForModel,
  modelCatalog,
  providerOfModel,
  subscriptionList,
  type CatalogModel,
} from "./model-catalog.ts";
import { updateClaudeProgram } from "./claude-program.ts";
import { chatGPTPlanProfile } from "./chatgpt-plan.ts";
import {
  customModels,
  customProviders,
  customUrl,
  isCustomId,
  readCustomUrls,
  visibleCustomUrls,
} from "./custom-urls.ts";
import { refreshCustomModels } from "./custom-url-call.ts";
import {
  listSubscriptions,
  subscriptionInUse,
  workspaceAccount,
  type SubscriptionProvider,
} from "./subscriptions.ts";
import { readModelDefaults } from "./model-defaults.ts";
import { currentModels, newestModel } from "../current-models.ts";
import {
  CLAUDE_CODE_EFFORTS,
  RELAY,
  responsesEfforts,
  type HarnessConfig,
} from "./provider.ts";

/** A workspace connection is the default, not a request to reinterpret a different chat model. */
export function chatConnection(
  cfg: HarnessConfig,
  model?: string,
  ray?: string,
): HarnessConfig {
  if (!model || model === "default") model = configForModel(cfg).model;
  const provider = providerOfModel(model);
  const auth = isCustomId(subscriptionInUse(provider, ray))
    ? "oauth"
    : provider === "codex"
      ? "chatgpt-plan"
      : provider === cfg.provider
        ? cfg.auth
        : "oauth";
  return {
    ...cfg,
    model,
    provider,
    auth,
    effort: model === cfg.model ? cfg.effort : undefined,
  };
}

// Shared hosts may grant additional subscriptions to particular workspaces only. A workspace selection
// in Settings always pins the profile; never escape it when that profile is out of quota.
export function workspacePool(
  ray: string,
  provider: SubscriptionProvider,
): string[] | undefined {
  const file = path.join(installDir(), "subscriptions", "routing.json");
  if (!existsSync(file)) return;
  try {
    const grants = JSON.parse(readFileSync(file, "utf8"));
    const ids = grants[ray]?.[provider] ?? grants["*"]?.[provider];
    return Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}
export type Profile = {
  id: string;
  provider: SubscriptionProvider;
  auth: HarnessConfig["auth"];
  email?: string;
};
export async function profiles(
  ray: string,
  cfg: HarnessConfig,
  configured: boolean,
): Promise<Profile[]> {
  const { provider, auth } = cfg;
  const grant = workspacePool(ray, provider),
    used = subscriptionInUse(provider, ray);
  if (
    provider === "claude" &&
    !isCustomId(used) &&
    (auth === "apikey" || (auth === "relay" && RELAY))
  )
    return configured && (!grant || grant.includes(auth))
      ? [{ id: auth, provider, auth }]
      : [];
  const { accounts, choice } = await listSubscriptions(ray);
  const pin = choice?.[provider];
  // Grants share out the owner's subscriptions; one added inside this workspace is always its own.
  const allowed = (id: string) =>
    (!pin || pin === id) &&
    (!grant || grant.includes(id) || workspaceAccount(ray, provider, id));
  const gpt = provider === "codex";
  const plan = gpt && allowed("own") ? chatGPTPlanProfile() : null;
  const rows: Profile[] = [];
  // The board's direct authorization replaces the implicit computer login, not an
  // explicit workspace choice. Other accounts keep their own Responses credentials.
  if (plan?.connected)
    rows.push({
      id: "plan",
      provider,
      auth: "chatgpt-plan",
      email: plan.email,
    });
  for (const a of accounts) {
    if (
      a.provider !== provider ||
      !a.signedIn ||
      !allowed(a.id) ||
      (a.own && plan?.connected)
    )
      continue;
    rows.push({
      id: a.id,
      provider,
      auth: gpt ? "chatgpt-plan" : auth,
      email: a.email,
    });
  }
  rows.push(...customProfiles(ray, provider, allowed));
  const rank = (p: Profile) =>
    (p.id === "plan" ? "own" : p.id) === used ? 0 : isCustomId(p.id) ? 2 : 1;
  rows.sort((a, b) => rank(a) - rank(b));
  // Some configured connections are supplied by the embedding application. A
  // missing named account, pin or empty grant must never become an implicit login.
  if (!rows.length && configured && !pin && !grant && used === "own") {
    return [
      gpt
        ? { id: "plan", provider, auth: "chatgpt-plan" }
        : { id: used, provider, auth },
    ];
  }
  return rows;
}
/** Chat, delegated requests, scoped sessions and the picker use the same pool. */
export const turnProfiles = profiles;
/** Owner 23 Dec: custom URLs that serve this provider, under the same grants and pins as every other subscription. */
const customProfiles = (
  ray: string,
  provider: SubscriptionProvider,
  allowed: (id: string) => boolean,
): Profile[] =>
  visibleCustomUrls(ray)
    .filter((row) => customProviders(row).includes(provider) && allowed(row.id))
    .map(({ id }) => ({ id, provider, auth: "oauth" }));
const pinnedTo = async (ray: string, provider: SubscriptionProvider) =>
  (await listSubscriptions(ray)).choice?.[provider];
export async function chatModels(
  root: string,
  ray: string,
  cfg: HarnessConfig,
  refresh = false,
): Promise<CatalogModel[]> {
  const groups = await Promise.all(
    ["claude", "codex"].map(async (provider) => {
      const configured = cfg.provider === provider;
      const target = configured
        ? chatConnection(cfg, undefined, ray)
        : chatConnection(cfg, provider === "claude" ? "claude" : "gpt", ray);
      const rows = await profiles(ray, target, configured),
        pin = await pinnedTo(ray, target.provider),
        grant = workspacePool(ray, target.provider);
      const custom =
        target.auth === "oauth" || target.auth === "chatgpt-plan"
          ? customProfiles(
              ray,
              target.provider,
              (id) =>
                (!pin || pin === id) &&
                (!grant ||
                  grant.includes(id) ||
                  workspaceAccount(ray, target.provider, id)),
            )
          : [];
      if (!rows.length && !custom.length) return [];
      const stale = custom
        .map((p) => p.id)
        .filter(
          (id) =>
            refresh || Date.now() - (customUrl(id)?.checkedAt ?? 0) > 3_600_000,
        );
      if (refresh) await refreshCustomModels(stale);
      else if (stale.length) void refreshCustomModels(stale).catch(() => {});
      const models = !rows.some((p) => !isCustomId(p.id))
        ? []
        : await modelCatalog(
            target,
            configured ? cfg.model : undefined,
            undefined,
            {
              file: catalogFile(root, ray),
              refresh,
              accounts: rows.filter((p) => !isCustomId(p.id)).map((p) => p.id),
            },
          );
      const listed = models.map((m) =>
        m.provider === "claude" && !m.efforts && target.auth === "oauth"
          ? { ...m, efforts: [...CLAUDE_CODE_EFFORTS] }
          : m,
      );
      for (const { id } of custom)
        for (const m of customModels(
          customUrl(id) ?? { models: [] },
          target.provider,
        )) {
          const same = listed.findIndex((x) => x.id === m.id),
            next = {
              id: m.id,
              name: m.name,
              provider: target.provider,
              ...(m.efforts ? { efforts: m.efforts } : {}),
            };
          if (same < 0) listed.push(next);
          else if (listed[same]!.unlisted) listed[same] = next;
        }
      if (
        configured &&
        target.model &&
        !listed.some((m) => m.id === target.model)
      )
        listed.push({
          id: target.model,
          name: target.model,
          provider: target.provider,
          unlisted: true,
        });
      return listed;
    }),
  );
  return groups.flat();
}

export type SubscriptionModels = {
  provider: string;
  label: string;
  models: { id: string; name: string }[];
};
/** Refresh models: every signed-in subscription with every model its provider lists for it now. A teammate sees the names of
 * this workspace's own subscriptions only. */
export async function refreshSubscriptionModels(
  root: string,
  ray: string,
  teammate = false,
): Promise<SubscriptionModels[]> {
  const { accounts, customUrls: urls } = await listSubscriptions(ray),
    plan = chatGPTPlanProfile(),
    file = catalogFile(root, ray);
  const granted = (provider: SubscriptionProvider, id: string) =>
    workspacePool(ray, provider)?.includes(id) ?? true;
  const customUrls = urls.filter(
    (u) =>
      u.workspace === ray ||
      u.providers.some((provider) => granted(provider, u.id)),
  );
  const rows = accounts
    .filter(
      (a) =>
        a.signedIn &&
        (a.workspace === ray || granted(a.provider, a.id)) &&
        !(plan?.connected && a.provider === "codex" && a.own),
    )
    .map((a) => ({
      id: a.id,
      provider: a.provider,
      label: a.label,
      shared: !("workspace" in a && a.workspace),
    }));
  if (plan?.connected && granted("codex", "own"))
    rows.push({
      id: "plan",
      provider: "codex",
      label: plan.email ?? "ChatGPT",
      shared: true,
    });
  const named = (label: string, shared: boolean) =>
    teammate && shared ? "The board's subscription" : label;
  if (rows.some((row) => row.provider === "claude"))
    await updateClaudeProgram().catch(() => {});
  const [lists] = await Promise.all([
    Promise.all(
      rows.map((row) =>
        subscriptionList(file, row.provider, row.id, true).catch(() => []),
      ),
    ),
    refreshCustomModels(customUrls.map((row) => row.id)).catch(() => {}),
  ]);
  return [
    ...rows.map((row, i) => ({
      provider: row.provider === "claude" ? "Claude" : "ChatGPT",
      label: named(row.label, row.shared),
      models: lists[i]!.map(({ id, name }) => ({ id, name })),
    })),
    ...customUrls.map((row) => ({
      provider: "Custom URL",
      label: named(row.label, !row.workspace),
      models: (customUrl(row.id)?.models ?? []).map(({ id, name }) => ({
        id,
        name,
      })),
    })),
  ];
}

/** Main models, then the mid-size and the small ones: a turn out of quota goes to the nearest size first. */
const sizeOf = (model: string) =>
  /haiku|-luna\b/i.test(model)
    ? 3
    : /sonnet|-sol\b|-terra\b/i.test(model)
      ? 2
      : 1;
/** Owner 24 Dec: the models that can continue a turn whose own model is out of quota, best first: the other provider's
 * comparable one, then every other size this workspace may use. Only the newest revisions count, never
 * an older one the workspace has saved; between two families of one size the board's default is taken. */
export async function comparableModels(
  root: string,
  ray: string,
  saved: HarnessConfig,
  cfg: HarnessConfig,
): Promise<{ cfg: HarnessConfig; fromName: string; toName: string }[]> {
  const all = await chatModels(root, ray, saved),
    size = sizeOf(cfg.model),
    defaults = readModelDefaults();
  const groups = new Map<string, CatalogModel[]>();
  for (const m of all) {
    if (
      (m.unlisted &&
        all.some((x) => x.provider === m.provider && !x.unlisted)) ||
      (m.provider === cfg.provider && sizeOf(m.id) === size)
    )
      continue;
    const key = m.provider + sizeOf(m.id);
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  const picks = [...groups.values()].map((models) => {
    const current = currentModels(models);
    return (
      current.find((m) => m.id === defaults[m.provider].model) ??
      newestModel(current) ??
      models[0]!
    );
  });
  const far = (m: CatalogModel) =>
    Math.abs(sizeOf(m.id) - size) * 2 + Number(m.provider === cfg.provider);
  return picks
    .sort((a, b) => far(a) - far(b))
    .map((pick) => {
      const levels = pick.efforts?.length
        ? pick.efforts
        : pick.provider === "claude"
          ? CLAUDE_CODE_EFFORTS
          : responsesEfforts(pick.id);
      const effort = !cfg.effort
        ? defaults[pick.provider].effort
        : levels.includes(cfg.effort)
          ? cfg.effort
          : cfg.effort === "ultra"
            ? "max"
            : "low";
      return {
        cfg: {
          ...chatConnection(saved, pick.id, ray),
          effort: effort && levels.includes(effort) ? effort : undefined,
        },
        fromName: all.find((m) => m.id === cfg.model)?.name ?? cfg.model,
        toName: pick.name,
      };
    });
}
/** Changes when a subscription is added, removed, chosen or given a new key: what waits for quota is then tried again. */
export function subscriptionsKey() {
  const text = (name: string) => {
    try {
      return readFileSync(
        path.join(installDir(), "subscriptions", name),
        "utf8",
      );
    } catch {
      return "";
    }
  };
  const plan = chatGPTPlanProfile();
  return createHash("sha256")
    .update(
      JSON.stringify([
        text("state.json"),
        text("routing.json"),
        !!plan?.connected,
        plan?.email,
        readCustomUrls().map((row) => [row.id, row.url, row.key]),
      ]),
    )
    .digest("hex")
    .slice(0, 16);
}
