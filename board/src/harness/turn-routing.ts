import { Interrupted } from "./chatgpt-responses.ts";
import { awakeTimeout, clock } from "./awake.ts";
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { installDir } from "../config.ts";
import { comparableModels, turnProfiles, type Profile } from "./chat-models.ts";
import { customModel, customUrl, isCustomId } from "./custom-urls.ts";
import { ModelCallError, refusedRequest } from "./model-fetch.ts";
import { accountHome } from "./chatgpt-account.ts";
import { quotaReading, type SubscriptionUsage } from "./subscription-usage.ts";
import { chatGPTUsage, chatGPTUsageIn } from "./chatgpt-usage.ts";
import type { HarnessConfig } from "./provider.ts";

// The opaque affinity key stays in private turn storage. Only a reason and reset time go to viewers.
export type Transport =
  "ChatGPT direct" | "Custom URL" | "Claude" | "API key" | "Relay";
const transportOf = (p: Profile): Transport =>
  isCustomId(p.id)
    ? "Custom URL"
    : p.provider === "codex"
      ? "ChatGPT direct"
      : p.auth === "apikey"
        ? "API key"
        : p.id === "relay"
          ? "Relay"
          : "Claude";
export type RouteState = {
  transport?: Transport;
  affinity?: string;
  switchReason?: string;
  waitUntil?: number;
  switched?: Switched;
  /** The computer slept during this turn: how long in all, and how many steps were asked again because of it. */
  asleep?: { ms: number; again: number; on: string };
  /** ChatGPT refuses the Ultra level, so this turn ran on Maximum. "again": the turn before it already said so. */
  ultraAsMax?: "first" | "again";
};
/** Owner 24 Dec: the model a turn was asked to run on, kept while a backup model answers it. */
export type Switched = {
  from: Pick<HarnessConfig, "model" | "effort">;
  fromName: string;
  toName: string;
  /** Connections with a limit for the requested model, not distinct accounts. No account details. */
  limited?: number;
  until: number;
  guessed?: boolean;
  /** The model that refused the request before any work was done, and its reason. */
  refused?: { by: string; why: string };
  /** The model that did not work, and what it said. */
  down?: { by: string; why: string };
};
export type RouteUpdate = RouteState &
  Partial<Pick<HarnessConfig, "model" | "effort" | "provider" | "auth">>;
type Route = { cfg: HarnessConfig; pool: () => Promise<Profile[]> };
export type OtherRoute = Route & { fromName: string; toName: string };
// An e-mail can have multiple independently authorized accounts. Subscription
// errors and quota caches must not block another workspace's login.
const keyOf = (p: Profile) =>
  p.provider +
  "-" +
  createHash("sha256")
    .update(
      p.provider === "codex" && p.id !== "plan" && p.id !== "own"
        ? p.id
        : p.email?.toLowerCase() || p.id,
    )
    .digest("hex")
    .slice(0, 24);
const file = (key: string) =>
  path.join(installDir(), "subscriptions", "limits", key + ".json");
export const RECHECK = 30 * 60_000;
/** A limit that ends this soon is waited out inside the turn; a longer one moves the turn or gives the chat back. */
export const SHORT_WAIT = 2 * 60_000;
/** Owner 25 Dec: a provider that only asks to slow down, or refuses while it shows quota left, is asked again on the same model
 * after these waits. Then the message waits in the queue for a few minutes; the model is never changed for it. */
const SLOWDOWN = [5_000, 20_000, 60_000],
  SLOW_RECHECK = 5 * 60_000;
/** When the first subscription is free again. Guessed: the provider named no time, so it is only tried again then. */
type Limit = { until: number; guessed: boolean };
const NONE: Limit = { until: Infinity, guessed: false };
const soonest = (a: Limit, b: Limit) => (b.until < a.until ? b : a);

/** Nothing this turn may use has quota: it leaves the chat and waits in the queue (project-chats.ts). */
export class QuotaOut extends Error {
  readonly until: number;
  readonly guessed: boolean;
  readonly slow: boolean;
  constructor(
    limit: Limit,
    slow = false,
    readonly recheckAfter?: number,
    readonly review = false,
  ) {
    super(
      slow
        ? "The provider is not taking requests for this model right now."
        : "No connected subscription has quota for this model.",
    );
    this.slow = slow;
    this.name = "QuotaOut";
    this.until = limit.until;
    this.guessed = limit.guessed;
  }
}
export function quotaOutOf(error: unknown): QuotaOut | undefined {
  for (let e: any = error, n = 0; e && n < 6; e = e.cause, n++)
    if (e instanceof QuotaOut) return e;
}
export function exhaustedUntil(
  q: SubscriptionUsage | null,
  model: string,
  now = Date.now(),
) {
  if (!q) return 0;
  const out = q.windows.filter(
    (w) => w.percent >= 100 || w.status === "rejected",
  );
  if (!out.length && ["rejected", "limit_reached"].includes(q.status))
    return q.at + RECHECK;
  return Math.max(
    0,
    ...out
      .filter(
        (w) =>
          !/opus|sonnet/.test(w.key) ||
          model.includes(w.key.includes("opus") ? "opus" : "sonnet"),
      )
      .map((w) => w.resetsAt || q.at + RECHECK)
      .filter((t) => t > now),
  );
}
/** Only a reset time the provider named is kept. A refusal without one counts for that turn alone: the next message asks again. */
function cachedLimit(key: string): { until: number; at: number } {
  try {
    const held = JSON.parse(readFileSync(file(key), "utf8"));
    return held.guessed
      ? { until: 0, at: 0 }
      : { until: Number(held.until) || 0, at: Number(held.at) || 0 };
  } catch {
    return { until: 0, at: 0 };
  }
}
function rememberLimit(key: string, until: number) {
  const target = file(key),
    tmp = target + "." + randomUUID();
  mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  writeFileSync(tmp, JSON.stringify({ until, at: Date.now() }), {
    mode: 0o600,
  });
  renameSync(tmp, target);
}
// A custom URL reports its limit per model, and only when it refuses a call.
const limitOf = (p: Profile, model: string) =>
  keyOf(p) + (isCustomId(p.id) ? "-" + model.replace(/[^a-z0-9.-]/gi, "") : "");
/** A changed key may reach other subscriptions, so what the address refused before no longer counts. */
export function forgetCustomLimits(id: string) {
  const dir = path.dirname(file("x")),
    keys = (["claude", "codex"] as const).map((provider) =>
      keyOf({ id, provider, auth: "oauth" }),
    );
  try {
    for (const name of readdirSync(dir))
      if (keys.some((key) => name.startsWith(key)))
        rmSync(path.join(dir, name), { force: true });
  } catch {
    /* Nothing was refused yet. */
  }
}
/** What the provider's own quota reading says: used up until a time, or quota left when it was read. Neither: no reading. */
export type Reading = { until: number; leftAt?: number };
export async function profileUsage(
  p: Profile,
  since = 0,
): Promise<SubscriptionUsage | null> {
  if (p.auth === "apikey" || p.id === "relay" || isCustomId(p.id)) return null;
  return p.provider === "claude"
    ? quotaReading(p.id)
    : p.id === "plan"
      ? chatGPTUsage(Date.now(), fetch, since)
      : chatGPTUsageIn(accountHome(p.id), Date.now(), fetch, false, since);
}
async function known(p: Profile, model: string, since = 0): Promise<Reading> {
  return readingOf(await profileUsage(p, since), model);
}
function readingOf(q: SubscriptionUsage | null, model: string): Reading {
  const until = exhaustedUntil(q, model);
  return until || !q ? { until } : { until, leftAt: q.at };
}
/** A newer reading with quota left ends a kept limit early, such as after a reset the owner asked for. */
const usedUpUntil = (read: Reading, mark: { until: number; at: number }) =>
  Math.max((read.leftAt ?? 0) > mark.at ? 0 : mark.until, read.until);
/** Until when this subscription has no quota for the model, as far as the board knows; 0 when nothing says so. */
export async function quotaUntil(p: Profile, model: string) {
  return limitFromUsage(p, model, await profileUsage(p));
}
export function limitFromUsage(
  p: Profile,
  model: string,
  q: SubscriptionUsage | null,
) {
  const until = usedUpUntil(
    readingOf(q, model),
    cachedLimit(limitOf(p, model)),
  );
  return until > Date.now() ? until : 0;
}
function failure(error: unknown) {
  for (let e: any = error, n = 0; e && n < 6; e = e.cause, n++) {
    if (
      e.status === 429 ||
      /^(?:rate_limit(?:_error)?|usage_limit_reached)$/i.test(e.code) ||
      /rate.limit(?:ed|_error| exceeded)|(?:reached|hit) (?:your|its|the) usage limit|usage.limit.reached|quota exceeded|too many requests|insufficient_quota/i.test(
        e.message,
      )
    ) {
      const reset = Number(e.resetAt) || 0;
      // "Too many requests" alone is a slowdown; a used-up quota is named, or resets later than a short wait.
      return {
        quota: true,
        reset,
        reported:
          reset - Date.now() > SHORT_WAIT ||
          /usage.limit|quota exceeded|out of quota|insufficient_quota/i.test(
            e.code + " " + e.message,
          ),
      };
    }
    if (
      e.unavailable ||
      e.status === 401 ||
      e.status === 403 ||
      /declined this model|not (?:logged|signed) in|local sign-in|Claude (?:Code )?could not reply|model (?:is not supported|not found)/i.test(
        e.message,
      )
    )
      return { quota: false, reset: 0, reported: false };
  }
}

/** What a model that does not work said; empty when the request itself was refused or something else went wrong. */
function notAnswering(error: unknown): string {
  if (refusedRequest(error)) return "";
  for (let e: any = error, n = 0; e && n < 6; e = e.cause, n++) {
    const status = Number(e.status) || 0;
    if (status >= 400 && status < 500 && status !== 404 && status !== 408)
      return "";
    if (
      status >= 400 ||
      e instanceof ModelCallError ||
      e instanceof Interrupted ||
      /Claude stopped before returning a reply|Claude could not start|Claude returned an incomplete response|ended before completion|ended this response before it was complete(?! .(?:max_output|content))|sent no data for|AI model sent nothing for|could not be reached/i.test(
        e.message,
      )
    )
      return String(e.message);
  }
  return "";
}

/** A refusal the router itself waits out or takes to another subscription. */
export const quotaRefused = (error: unknown) => !!failure(error)?.quota;

/** The queue checks the same grants, pins, model list and limits as the next turn.
 * Never send a prompt as a probe, or treat a custom URL as offering every model. */
export function accepts(p: Profile, want: HarnessConfig) {
  return (
    p.provider === want.provider &&
    (p.auth === want.auth ||
      (want.auth === "chatgpt-plan" && p.auth === "oauth") ||
      (want.auth === "oauth" && p.auth === "chatgpt-plan")) &&
    (!isCustomId(p.id) ||
      !!customModel(customUrl(p.id) ?? { models: [] }, want.model))
  );
}

export type Asked = {
  id: string;
  provider: Profile["provider"];
  state: "answers" | "next" | "used-up";
  until?: number;
};
/** The subscriptions that can answer with this model, in the order the next turn asks them. While a reply runs, the one
 * it runs on answers. */
export async function askedSubscriptions(
  root: string,
  ray: string,
  cfg: HarnessConfig,
  configured: boolean,
  previous?: RouteState,
  running = false,
): Promise<Asked[]> {
  const rows = (await turnProfiles(ray, cfg, configured, root)).filter((p) =>
    accepts(p, cfg),
  );
  const last = previous?.affinity,
    first = (p: Profile) => Number(keyOf(p) === last);
  if (running || !(cfg.provider === "codex" || rows.some((p) => p.preferred)))
    rows.sort((a, b) => first(b) - first(a));
  const limits = await Promise.all(
    rows.map((p) =>
      Promise.race([
        quotaUntil(p, cfg.model).catch(() => 0),
        sleep(4000, 0, { ref: false }),
      ]),
    ),
  );
  const answers =
    running && rows[0] && keyOf(rows[0]) === last
      ? 0
      : limits.findIndex((until) => !until);
  return rows.map((p, i) => ({
    id: p.id,
    provider: p.provider,
    ...(i === answers
      ? { state: "answers" as const }
      : limits[i]
        ? { state: "used-up" as const, until: limits[i] }
        : { state: "next" as const }),
  }));
}

export async function availableForTurn(
  root: string,
  ray: string,
  saved: HarnessConfig,
  cfg: HarnessConfig,
  keepModel = false,
) {
  const available = async (want: HarnessConfig) => {
    const configured =
      want.provider === saved.provider && want.auth === saved.auth;
    for (const p of await turnProfiles(ray, want, configured, root))
      if (accepts(p, want) && !(await quotaUntil(p, want.model))) return true;
    return false;
  };
  if (await available(cfg)) return true;
  if (keepModel) return false;
  for (const other of await comparableModels(root, ray, saved, cfg))
    if (await available(other.cfg)) return true;
  return false;
}

/** Retry only the unanswered model call. jsx-ai retains the entire tool history; no tool is run inside invoke.
 * Owner 24 Dec: with `other`, a turn whose model is out of quota goes on with the next model of the same
 * provider that has some, and throws QuotaOut when none has, so it never holds its chat for hours. */
export function turnRouter(
  ray: string,
  cfg: HarnessConfig,
  configured: boolean,
  previous: RouteState | undefined,
  report: (next: RouteUpdate) => void,
  opts: {
    pool?: () => Promise<Profile[]>;
    usage?: (
      p: Profile,
      model: string,
      since?: number,
    ) => Promise<Reading | number>;
    slowdown?: number[];
    pause?: (paused: boolean) => void;
    active?: () => boolean;
    /** A personal order may change subscriptions, never its requested model. */
    keepModel?: boolean;
    other?: () => Promise<OtherRoute[]>;
    /** The independent check review is not a branch task. */
    independentReview?: boolean;
  } = {},
) {
  // Keep the queue and retry logic (including QuotaOut), without ever
  // looking up alternatives on failure, refusal, or a confirmed limit.
  if (opts.keepModel) opts = { ...opts, other: async () => [] };
  // Even a stale or mixed backup list may never move a task to the other provider.
  const backups = async () => {
    try {
      const routes = await opts.other!();
      return opts.independentReview
        ? routes
        : routes.filter((r) => r.cfg.provider === cfg.provider);
    } catch (error) {
      console.error("Could not look for another model:", error);
      return [];
    }
  };
  const main: Route = {
      cfg,
      pool: opts.pool ?? (() => turnProfiles(ray, cfg, configured)),
    },
    slowdown = opts.slowdown ?? SLOWDOWN;
  const reading = async (
    p: Profile,
    model: string,
    since?: number,
  ): Promise<Reading> => {
    const read = await (opts.usage ?? known)(p, model, since);
    return typeof read === "number" ? { until: read } : read;
  };
  let started = false;
  let preferred = previous?.affinity,
    reason: string | undefined,
    others: OtherRoute[] | undefined,
    running: Route = main,
    own = { ...NONE, limited: 0 };
  const refused = new Set<string>(),
    /** Subscription and model that did not work in this turn. */ down =
      new Set<string>(),
    twice = new Set<string>();
  /** Asked by a teammate: when the chosen model does not work, the turn looks for one that does. */
  let broken: string | undefined;
  /** A ChatGPT call broke off after its short wait; when no model works it is asked again with the long ones. */
  let cut = false,
    patient = false;
  let said: Error | undefined,
    slow = 0,
    worked = false,
    declined: { by?: string; why: string } | undefined;
  /** Asks each subscription of one provider that still has quota; answers when the first is free again if none did. */
  async function through<T>(
    route: Route,
    invoke: (
      profile: Profile,
      cfg: HarnessConfig,
      /** Nothing else works: long waits between tries are right. */ patient: boolean,
    ) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<{ value: T } | { limit: Limit; found: boolean; again: number }> {
    const want = route.cfg,
      rows = await route.pool();
    // The first call follows the workspace's choice, subsequent calls stay on the
    // working account. When neither the workspace choice nor
    // the board default can answer, retain chat affinity as before.
    const useOrder =
      !started && (want.provider === "codex" || rows.some((p) => p.preferred));
    const candidates = rows
      .filter(
        (p) =>
          !refused.has(keyOf(p)) &&
          !refused.has(keyOf(p) + want.model) &&
          !down.has(keyOf(p) + want.model) &&
          accepts(p, want),
      )
      .sort((a, b) =>
        useOrder
          ? 0
          : Number(keyOf(b) === preferred) - Number(keyOf(a) === preferred),
      );
    let limit = NONE,
      limited = 0,
      again = Infinity;
    for (const p of candidates) {
      const key = keyOf(p);
      if (refused.has(key)) continue;
      const read = await reading(p, want.model),
        mark = cachedLimit(limitOf(p, want.model));
      const until = usedUpUntil(read, mark);
      if (until > Date.now()) {
        limited++;
        limit = soonest(limit, { until, guessed: false });
        continue;
      }
      signal?.throwIfAborted();
      // Saved oauth is not a runtime. Report the actual profile even when the model stays the same.
      const actual = want.auth === p.auth ? want : { ...want, auth: p.auth };
      let change: RouteUpdate = { auth: p.auth };
      if (route !== running) {
        running = route;
        const other = route === main ? undefined : (route as OtherRoute);
        reason = other
          ? declined
            ? "Model changed · request refused"
            : broken && !own.limited
              ? "Model changed · not working"
              : "Model changed · quota reached"
          : "Resumed requested model · quota available";
        change = {
          model: want.model,
          effort: want.effort,
          provider: want.provider,
          auth: p.auth,
          switched: other && {
            from: { model: cfg.model, effort: cfg.effort },
            fromName: other.fromName,
            toName: other.toName,
            ...(declined
              ? {
                  until: 0,
                  refused: {
                    by: declined.by ?? other.fromName,
                    why: declined.why,
                  },
                }
              : broken && !own.limited
                ? { until: 0, down: { by: other.fromName, why: broken } }
                : {
                    limited: own.limited,
                    until: own.until,
                    ...(own.guessed ? { guessed: true } : {}),
                  }),
          },
        };
      } else {
        if (preferred && preferred !== key && !reason)
          reason =
            !started &&
            want.provider === "codex" &&
            preferred.startsWith("codex-")
              ? "Subscription changed · selected default"
              : !started && p.preferred && preferred.startsWith("claude-")
                ? p.preferred === "default"
                  ? "Subscription changed · selected default"
                  : "Subscription changed · workspace preference"
                : preferred.startsWith(want.provider + "-")
                  ? "Subscription changed · previous unavailable"
                  : "Provider changed for selected model";
        if (limit.until < Infinity)
          reason = "Subscription changed · quota reached";
      }
      preferred = key;
      started = true;
      report({
        ...change,
        transport: transportOf(p),
        affinity: key,
        switchReason: reason,
        waitUntil: undefined,
      });
      const asked = Date.now();
      try {
        const value = await invoke(p, actual, patient || !opts.other);
        slow = 0;
        cut = patient = false;
        return { value };
      } catch (error) {
        signal?.throwIfAborted();
        const issue = failure(error),
          why = issue ? "" : opts.other ? notAnswering(error) : "";
        if (why) {
          // A program that broke off once is asked again before another model is; a refused call was already sent twice.
          if (
            /^(?:The )?(?:Claude|ChatGPT) /.test(why) &&
            !/sent no data for|returned HTTP/.test(why) &&
            !twice.has(key + want.model)
          ) {
            twice.add(key + want.model);
            candidates.splice(candidates.indexOf(p) + 1, 0, p);
            continue;
          }
          down.add(key + want.model);
          if (want.provider === "codex" && !/sent no data for/.test(why))
            cut = true;
          if (route === main) broken = why;
          if ((route === main || !said) && error instanceof Error) said = error;
          reason = "Subscription changed · not working";
          continue;
        }
        if (!issue) throw error;
        if (!issue.quota) {
          // A sign-in that must be renewed answers no model. A declined call names one: the same sign-in may run a backup.
          refused.add(
            (error as { unavailable?: boolean }).unavailable
              ? key
              : key + want.model,
          );
          if (route === main && opts.other)
            broken = (error as Error).message || "sign-in refused";
          if (error instanceof ModelCallError) said = error;
          reason = "Subscription changed · model or sign-in unavailable";
          continue;
        }
        const now = await reading(p, want.model, asked),
          until = Math.max(issue.reset, now.until);
        if (
          now.until <= Date.now() &&
          (!issue.reported || (now.leftAt ?? 0) >= asked)
        ) {
          const wait =
            issue.reset > Date.now()
              ? Math.min(issue.reset - Date.now(), SHORT_WAIT)
              : (slowdown[Math.min(slow, slowdown.length - 1)] ?? 0);
          again = Math.min(again, Date.now() + wait);
          reason = "Subscription changed · asked to wait";
          continue;
        }
        const blocked: Limit =
          until > Date.now()
            ? { until, guessed: false }
            : { until: Date.now() + RECHECK, guessed: true };
        if (now.until <= Date.now() && !blocked.guessed)
          rememberLimit(limitOf(p, want.model), until);
        limited++;
        limit = soonest(limit, blocked);
        reason = "Subscription changed · quota reached";
      }
    }
    if (route === main) own = { ...limit, limited };
    return { limit, found: !!candidates.length, again };
  }
  async function hold(
    until: number,
    most: number,
    why: string,
    then: string,
    signal?: AbortSignal,
  ) {
    report({ waitUntil: until, switchReason: why });
    opts.pause?.(true);
    try {
      await sleep(Math.max(1, Math.min(most, until - Date.now())), undefined, {
        signal,
      });
    } finally {
      opts.pause?.(false);
    }
    reason = then;
  }
  async function slowDown(again: number, signal?: AbortSignal) {
    if (slow++ >= slowdown.length)
      throw new QuotaOut(
        { until: Date.now() + SLOW_RECHECK, guessed: true },
        true,
      );
    await hold(
      again,
      SHORT_WAIT,
      "The provider asked to wait",
      "Resumed after a short wait",
      signal,
    );
  }
  async function ask<T>(
    invoke: (
      profile: Profile,
      cfg: HarnessConfig,
      /** Nothing else works: long waits between tries are right. */ patient: boolean,
    ) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    for (;;) {
      signal?.throwIfAborted();
      if (opts.active && !opts.active()) throw Error("Access changed.");
      let limit = NONE,
        found = false,
        again = Infinity;
      const first = declined || running === main ? [running] : [running, main];
      for (const route of first) {
        const tried = await through(route, invoke, signal);
        if ("value" in tried) return tried.value;
        limit = soonest(limit, tried.limit);
        found ||= tried.found;
        again = Math.min(again, tried.again);
      }
      if (!found && !broken && !opts.independentReview)
        throw (
          said ??
          Error(
            "No authorized subscription can run " +
              cfg.model +
              ". Check the workspace connection.",
          )
        );
      if (again < Infinity) {
        await slowDown(again, signal);
        continue;
      }
      const long = () =>
        Number.isFinite(limit.until) && limit.until - Date.now() > SHORT_WAIT;
      // The check review has a shorter deadline than an in-turn quota wait.
      if (
        opts.other &&
        (opts.independentReview ||
          long() ||
          (broken && !Number.isFinite(limit.until)))
      ) {
        others ??= await backups();
        for (const route of others) {
          if (first.includes(route)) continue;
          const tried = await through(route, invoke, signal);
          if ("value" in tried) return tried.value;
          limit = soonest(limit, tried.limit);
          again = Math.min(again, tried.again);
        }
        if (again < Infinity) {
          await slowDown(again, signal);
          continue;
        }
      }
      const nothing =
        !Number.isFinite(limit.until) || (broken && !own.limited && long());
      if (nothing && cut && !patient) {
        patient = true;
        down.clear();
        twice.clear();
        continue;
      }
      // Nothing works: the chosen model's own failure is told, not a backup's quota.
      if (nothing)
        throw (
          said ??
          Error(
            "No authorized subscription accepted " +
              cfg.model +
              ". Check the workspace connection.",
          )
        );
      if (opts.other && (opts.independentReview || long())) {
        // A backup which failed for a non-quota reason looks free to a quota
        // probe. Do not restart its worker on every minute tick.
        const later =
          down.size || refused.size ? Date.now() + SLOW_RECHECK : undefined;
        throw new QuotaOut(limit, false, later);
      }
      await hold(
        limit.until,
        30_000,
        "All eligible subscriptions at quota",
        "Resumed after quota wait",
        signal,
      );
    }
  }
  /** Owner 27 Dec: a request refused before this turn did anything is asked once on another model with quota. A turn
   * that already worked stops and keeps its work, and refused content is never taken to another model. */
  return async function request<T>(
    invoke: (
      profile: Profile,
      cfg: HarnessConfig,
      /** Nothing else works: long waits between tries are right. */ patient: boolean,
    ) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    try {
      const value = await ask(invoke, signal);
      worked = true;
      return value;
    } catch (error) {
      signal?.throwIfAborted();
      const refused = refusedRequest(error);
      if (!refused || refused.content || worked || declined || !opts.other)
        throw error;
      const by = running;
      declined = {
        why: refused.why,
        ...(by === main ? {} : { by: (by as OtherRoute).toName }),
      };
      others ??= await backups();
      for (const route of others) {
        if (route === by) continue;
        const tried = await through(route, invoke, signal);
        if ("value" in tried) {
          worked = true;
          return tried.value;
        }
      }
      throw error;
    }
  };
}

/** The step and active-work budgets still apply, but waiting for a subscription and sleep of the computer are not work. */
export function activeDeadline(ms?: number) {
  const controller = new AbortController();
  let remaining = ms,
    since = clock.awake(),
    cancel: (() => void) | undefined;
  function pause(paused: boolean) {
    if (remaining === undefined) return;
    if (cancel) {
      cancel();
      cancel = undefined;
      remaining -= clock.awake() - since;
    }
    if (!paused) {
      since = clock.awake();
      cancel = awakeTimeout(
        () => controller.abort(),
        Math.max(1, remaining),
        true,
      );
    }
  }
  pause(false);
  return { signal: controller.signal, pause };
}
