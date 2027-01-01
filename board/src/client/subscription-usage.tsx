/** @jsxImportSource tradjs/client */
import type { JSX } from "tradjs/client/jsx-runtime";

/** Owner 18-19 Dec: each subscription's own 5-hour and weekly use and when each resets, in the workspace and board subscription lists. */
export type UsageWindow = { percent: number; resetsAt: number | null };
export type UsageReading = {
  loading?: boolean;
  error?: string;
  at?: number;
  /** Asked again without an answer: this is the last reading, made at `at`. */
  failed?: boolean;
  fiveHour?: UsageWindow | null;
  weekly?: UsageWindow | null;
  windows?: unknown[];
  /** The subscriptions behind a custom URL, each with its own use. */
  accounts?: (UsageReading & { provider: string; email: string })[];
};
export type SubAccount = {
  workspace?: string;
  id: string;
  provider: string;
  own?: boolean;
  signedIn?: boolean;
  label: string;
  plan?: string;
  inUse?: boolean;
};
export type Connection = {
  provider?: string;
  active?: boolean;
  connected?: boolean;
  local?: boolean;
  email?: string;
};

export function resetText(ms: number | null | undefined, now = Date.now()) {
  if (!ms) return "";
  const mins = Math.round((ms - now) / 60000);
  if (mins <= 0) return "has reset";
  const d = Math.floor(mins / 1440),
    hr = Math.floor((mins % 1440) / 60),
    m = mins % 60;
  const when = new Date(ms).toLocaleString(
    [],
    d
      ? { weekday: "short", hour: "2-digit", minute: "2-digit" }
      : { hour: "2-digit", minute: "2-digit" },
  );
  return (
    "resets " +
    when +
    " (in " +
    (d ? d + " d " + hr + " h" : hr ? hr + " h " + m + " min" : m + " min") +
    ")"
  );
}

export const readTime = (ms: number) =>
  new Date(ms).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

/** The 5h and week lines of one reading. */
export function usageLines(
  u: UsageReading | undefined,
  of = "",
): JSX.Element[] {
  if (!u) return [];
  if (u.accounts && !u.error) {
    const mixed = new Set(u.accounts.map((a) => a.provider)).size > 1;
    return u.accounts.length
      ? u.accounts.flatMap((a, i) => [
          <small key={"account:" + i} class="subscription-account">
            {(a.email || "Email not saved") +
              (mixed
                ? " · " + (a.provider === "claude" ? "Claude" : "ChatGPT")
                : "")}
          </small>,
          ...usageLines(a, i + ":"),
        ])
      : [
          <small key="usage" class="subscription-usage">
            No subscription is signed in there
          </small>,
        ];
  }
  if (u.loading && !u.windows)
    return [
      <small key="usage" class="subscription-usage">
        Reading usage…
      </small>,
    ];
  if (u.error)
    return [
      <small key={of + "usage"} class="subscription-usage">
        {u.error}
      </small>,
    ];
  const line = (name: string, w: UsageWindow | null | undefined) =>
    w ? (
      <small key={of + "usage:" + name} class="subscription-usage">
        {name +
          " " +
          Math.round(w.resetsAt && w.resetsAt <= Date.now() ? 0 : w.percent) +
          "% used" +
          (w.resetsAt ? " · " + resetText(w.resetsAt) : "")}
      </small>
    ) : null;
  const lines = [line("5h", u.fiveHour), line("Week", u.weekly)].filter(
    (x): x is JSX.Element => !!x,
  );
  if (lines.length && u.failed && u.at)
    lines.push(
      <small key={of + "failed"} class="subscription-usage">
        {"Could not read it again · last read " + readTime(u.at)}
      </small>,
    );
  return lines.length
    ? lines
    : [
        <small key={of + "usage"} class="subscription-usage">
          No limits reported
        </small>,
      ];
}

/** One subscription's reading; refresh asks the provider again. ChatGPT without an account is the board's own connection. */
export async function readUsage(
  provider: string,
  account: string | null,
  refresh: boolean,
  workspace?: string,
): Promise<UsageReading> {
  const query = new URLSearchParams({ provider });
  if (account) query.set("account", account);
  if (account && workspace) query.set("workspace", workspace);
  if (refresh) query.set("refresh", "1");
  try {
    const d = await (
      await fetch("/api/board/subscription-usage?" + query, {
        cache: "no-store",
      })
    ).json();
    return d && !d.error
      ? d
      : { error: d?.error || "Could not read the usage." };
  } catch {
    return { error: "Could not read the usage." };
  }
}

export const loadingSubscriptions = () => (
  <p class="mute">Loading subscriptions…</p>
);

/** The workspace subscriptions window: pick the one this workspace uses, see each one's usage, add or remove one. */
export function WorkspaceSubscriptionList(p: {
  team?: boolean;
  accounts: SubAccount[];
  connection: Connection;
  usage: Map<string, UsageReading>;
  locked: boolean;
  off: boolean;
  adding: boolean;
  refreshing: boolean;
  signIn: JSX.Element | null;
  customUrls: CustomUrlRow[];
  customForm: JSX.Element | null;
  onCustomKey: (a: CustomUrlRow) => void;
  onUse: (a: CustomUrlRow, on: boolean) => void;
  onRefresh: () => void;
  onRemove: (a: SubAccount | CustomUrlRow) => void;
}) {
  const c = p.connection,
    disabled = p.off ? true : undefined;
  const pick = (
    value: string,
    label: string,
    kind: string,
    note: string,
    on: boolean,
    extra: JSX.Element | null,
  ) => (
    <label
      key={value}
      class={"subscription-row subscription-pick" + (on ? " active" : "")}
    >
      <input
        key="pick"
        type="radio"
        name="workspace-subscription"
        value={value}
        data-on={on ? "1" : "0"}
        disabled={disabled}
        aria-label={label + ", " + kind}
      />
      <span key="label" class="subscription-label" data-no-translate="">
        <strong key="name">{label}</strong>
        <small key="kind">{kind + (note ? " · " + note : "")}</small>
        {usageLines(p.usage.get(value))}
      </span>
      {on ? (
        <span key="use" class="subscription-in-use">
          In use
        </span>
      ) : null}
      {extra}
    </label>
  );
  const rows = p.accounts
    .filter(
      (a) =>
        a.provider === "claude" ||
        a.workspace ||
        !a.own ||
        (!c.connected && a.signedIn),
    )
    .map((a) => {
      const kind = a.provider === "codex" ? "ChatGPT" : "Claude";
      if (!a.signedIn)
        return (
          <div
            key={a.provider + ":" + a.id}
            class="subscription-row signed-out"
          >
            <span key="label" class="subscription-label" data-no-translate="">
              <strong key="name">{a.label}</strong>
              <small key="kind">{kind} · signed out</small>
            </span>
          </div>
        );
      const remove =
        a.own || p.locked ? null : (
          <button
            key="remove"
            type="button"
            class="quiet"
            disabled={disabled}
            onClick={(e: Event) => {
              e.preventDefault();
              p.onRemove(a);
            }}
          >
            Remove
          </button>
        );
      const note = [
        a.workspace ? "This workspace only" : a.plan,
        a.provider === "codex" && a.inUse && c.provider !== a.provider
          ? "Selected for GPT"
          : "",
      ]
        .filter(Boolean)
        .join(" · ");
      return pick(
        a.provider + ":" + a.id,
        a.label,
        kind,
        note,
        c.provider === a.provider && !!a.inUse,
        remove,
      );
    });
  const urlInUse = p.customUrls.some((u) =>
    u.usedFor.includes(c.provider ?? ""),
  );
  if (!p.team && (c.connected || c.local))
    rows.push(
      pick(
        "chatgpt",
        c.email || "ChatGPT",
        "ChatGPT",
        c.connected ? "Direct" : "Sign in",
        !!c.active && !urlInUse,
        null,
      ),
    );
  const tools = (u: CustomUrlRow, use: JSX.Element | null = null) =>
    p.locked ? null : (
      <span key="tools" class="subscription-tools">
        {use}
        <button
          key="key"
          type="button"
          class="quiet"
          disabled={disabled}
          onClick={(e: Event) => {
            e.preventDefault();
            p.onCustomKey(u);
          }}
        >
          Change key
        </button>
        <button
          key="remove"
          type="button"
          class="quiet"
          disabled={disabled}
          onClick={(e: Event) => {
            e.preventDefault();
            p.onRemove(u);
          }}
        >
          Remove
        </button>
      </span>
    );
  for (const u of p.customUrls) {
    const about =
      (u.workspace ? "This workspace only · " : "") + customAbout(u);
    // One that serves only the other provider works next to the subscription picked above.
    const other =
      c.provider && u.providers.length === 1 && u.providers[0] !== c.provider
        ? u.providers[0]!
        : "";
    if (!other) {
      rows.push(
        pick(
          "custom:" + u.id,
          u.label,
          u.url,
          about,
          u.usedFor.includes(c.provider ?? ""),
          tools(u),
        ),
      );
      continue;
    }
    const on = u.usedFor.includes(other),
      name = providerNames([other]);
    rows.push(
      <div
        key={"custom:" + u.id}
        data-custom={u.id}
        class={"subscription-row" + (on ? " active" : "")}
      >
        <span key="label" class="subscription-label" data-no-translate="">
          <strong key="name">{u.label}</strong>
          <small key="kind">{u.url + " · " + about}</small>
          {usageLines(p.usage.get("custom:" + u.id))}
        </span>
        {on ? (
          <span key="use" class="subscription-in-use">
            {"In use for " + name}
          </span>
        ) : null}
        {tools(
          u,
          on && u.activeFor.includes(other) ? null : (
            <button
              key="other"
              type="button"
              class="quiet"
              data-use-for={other}
              disabled={disabled}
              onClick={() => p.onUse(u, !on)}
            >
              {on ? "Stop using" : "Use for " + name}
            </button>
          ),
        )}
      </div>,
    );
  }
  return (
    <div class="workspace-subscription-list">
      {p.team ? (
        <p class="mute">
          Only subscriptions added here are shown. Other workspaces cannot use
          them.
        </p>
      ) : null}
      {rows.length ? (
        rows
      ) : (
        <p key="none" class="mute">
          No subscription is connected yet.
        </p>
      )}
      {p.signIn}
      {p.customForm}
      {p.locked ? null : (
        <div key="actions" class="subscription-actions">
          {p.customForm ? null : p.adding ? (
            [
              <button
                key="claude"
                type="button"
                data-add-provider="claude"
                disabled={disabled}
              >
                Claude
              </button>,
              <button
                key="chatgpt"
                type="button"
                data-add-provider="chatgpt"
                disabled={disabled}
              >
                ChatGPT
              </button>,
              <button
                key="custom"
                type="button"
                data-add-provider="custom"
                disabled={disabled}
              >
                Custom URL
              </button>,
              <button
                key="cancel"
                type="button"
                class="quiet"
                data-add-cancel="1"
              >
                Cancel
              </button>,
            ]
          ) : (
            <button
              key="add"
              type="button"
              id="workspace-add-subscription"
              disabled={disabled}
            >
              + Add subscription
            </button>
          )}
          {p.team && !p.accounts.length && !p.customUrls.length ? null : (
            <button
              key="refresh"
              type="button"
              class="quiet"
              disabled={p.refreshing ? true : undefined}
              onClick={p.onRefresh}
            >
              {p.refreshing ? "Reading usage…" : "Refresh usage"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Owner 23 Dec: a subscription reached through an address and a key. The key itself never comes back to the page. */
export type CustomUrlRow = {
  workspace?: string;
  id: string;
  label: string;
  url: string;
  providers: string[];
  models: number;
  activeFor: string[];
  usedFor: string[];
};
export const providerNames = (providers: string[]) =>
  providers.map((p) => (p === "claude" ? "Claude" : "GPT")).join(" and ");
export const customAbout = (row: CustomUrlRow) =>
  providerNames(row.providers) + " models";
export type CustomUrlDraft = {
  account?: string;
  label?: string;
  busy: boolean;
  error: string;
};

export function CustomUrlForm(p: {
  draft: CustomUrlDraft;
  onSubmit: (values: { url?: string; key: string; name?: string }) => void;
  onCancel: () => void;
}) {
  const d = p.draft,
    off = d.busy ? true : undefined;
  const submit = (e: Event) => {
    e.preventDefault();
    const form = (e.target as Element).closest("form")!,
      value = (name: string) =>
        (form.elements.namedItem(name) as HTMLInputElement | null)?.value;
    p.onSubmit({
      url: value("url"),
      key: value("key") ?? "",
      name: value("name"),
    });
  };
  return (
    <form
      key={"custom-url:" + (d.account ?? "new")}
      class="subscription-signin custom-url-form"
      noValidate
      onSubmit={submit}
    >
      {d.account ? (
        <p key="who">New key for {d.label}</p>
      ) : (
        <label key="url">
          <span key="t">Address</span>
          <input
            key="i"
            name="url"
            type="text"
            inputMode="url"
            autocomplete="off"
            autocapitalize="none"
            spellcheck="false"
            placeholder="https://relay.example.com"
          />
        </label>
      )}
      <label key="key">
        <span key="t">Key</span>
        <input key="i" name="key" type="password" autocomplete="new-password" />
      </label>
      {d.account ? null : (
        <label key="name">
          <span key="t">Name (optional)</span>
          <input
            key="i"
            name="name"
            type="text"
            autocomplete="off"
            maxLength={80}
          />
        </label>
      )}
      {d.error ? (
        <p key="error" class="custom-url-error" role="alert">
          {d.error}
        </p>
      ) : null}
      <div key="actions" class="custom-url-actions">
        <button key="ok" type="submit" disabled={off}>
          {d.busy ? "Testing…" : d.account ? "Save key" : "Connect"}
        </button>
        <button
          key="cancel"
          type="button"
          class="quiet"
          disabled={off}
          onClick={p.onCancel}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
