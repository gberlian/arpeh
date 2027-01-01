/** Owner 1 Jan: a relay row shows the actual emails and use of the subscriptions behind it. Our relay lists them at
 * /v1/accounts, for its key only; another address may not offer that. */
import { stay } from "./custom-url-call.ts";
import type { CustomUrl } from "./custom-urls.ts";

type Used = { percent: number; resetsAt: number | null };
export type CustomAccount = {
  provider: "claude" | "codex";
  email: string;
  fiveHour: Used | null;
  weekly: Used | null;
  error?: string;
};
export type CustomUsage =
  { at: number; accounts: CustomAccount[] } | { error: string };
/** This computer's own reading of the same account, for a sign-in whose limits the relay cannot read. */
type SameAccount = (
  provider: "claude" | "codex",
  email: string,
) => Promise<{ fiveHour: Used | null; weekly: Used | null } | null>;

const used = (w: any): Used | null =>
  w && typeof w.percent === "number" && Number.isFinite(w.percent)
    ? {
        percent: Math.max(0, Math.min(100, w.percent)),
        resetsAt: typeof w.resetsAt === "number" ? w.resetsAt : null,
      }
    : null;

export async function customUsage(
  row: Pick<CustomUrl, "url" | "key">,
  same?: SameAccount,
): Promise<CustomUsage> {
  let response: Response, body: any;
  try {
    response = await stay(row.url + "/v1/accounts", {
      headers: { "x-api-key": row.key },
      signal: AbortSignal.timeout(30_000),
    });
    body = await response.json().catch(() => null);
  } catch {
    return { error: "This address did not answer, so its usage is unknown." };
  }
  if (response.status === 401) return { error: "The key is wrong." };
  if (!response.ok || !Array.isArray(body?.accounts))
    return { error: "Usage is not available from this address." };
  const accounts = await Promise.all(
    body.accounts.slice(0, 50).map(async (a: any): Promise<CustomAccount> => {
      const provider = a?.provider === "claude" ? "claude" : "codex",
        email = typeof a?.email === "string" ? a.email.slice(0, 200) : "";
      const here =
        a?.unreported && email
          ? await same?.(provider, email).catch(() => null)
          : null;
      if (here)
        return {
          provider,
          email,
          fiveHour: used(here.fiveHour),
          weekly: used(here.weekly),
        };
      return {
        provider,
        email,
        fiveHour: used(a?.fiveHour),
        weekly: used(a?.weekly),
        ...(typeof a?.error === "string"
          ? { error: a.error.replaceAll(row.key, "[key]").slice(0, 300) }
          : {}),
      };
    }),
  );
  return { at: Date.now(), accounts };
}

/** The address does not say which of its subscriptions answers. Our relay tries them in the order it lists them and
 * passes over one that is used up or refused, so this is the first that reports room. With none left, it is the one
 * that frees up first. */
export function answeringAccount(
  accounts: CustomAccount[],
): CustomAccount | undefined {
  const windows = (a: CustomAccount) =>
      [a.fiveHour, a.weekly].filter((w) => w !== null),
    read = accounts.filter((a) => !a.error && windows(a).length),
    freeAt = (a: CustomAccount) =>
      Math.max(
        ...windows(a).map((w) =>
          w.percent < 100 ? 0 : (w.resetsAt ?? Infinity),
        ),
      );
  return read.sort((a, b) => freeAt(a) - freeAt(b))[0];
}

/** ChatGPT's limits for an email, when a sign-in on this computer is the same account. */
export const usageHere =
  (refresh: boolean): SameAccount =>
  async (provider, email) => {
    if (provider !== "codex") return null;
    const { listSubscriptions, subscriptionHome } =
        await import("./subscriptions.ts"),
      { chatGPTUsageIn } = await import("./chatgpt-usage.ts"),
      { accountHome } = await import("./chatgpt-account.ts");
    const want = email.toLowerCase();
    const mine = (await listSubscriptions()).accounts.find(
      (a) =>
        a.provider === "codex" && a.signedIn && a.label.toLowerCase() === want,
    );
    return mine
      ? chatGPTUsageIn(
          subscriptionHome("codex", mine.id) || accountHome("own"),
          Date.now(),
          fetch,
          refresh,
          0,
          want,
        )
      : null;
  };
