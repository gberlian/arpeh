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

/** One subscription that can answer with the branch's model, in the order the board asks them. */
export type Asked = {
  id: string;
  provider: string;
  state: "answers" | "next" | "used-up";
  until?: number;
};
const STATE = { answers: "Answers now", next: "Backup", "used-up": "Used up" };

/** Owner 1 Jan: the branch's model decides between Claude and GPT, and the board chooses among the subscriptions that have
 * that model. Those come first, in the order they are asked; the other provider's stand apart. */
export function WorkspaceSubscriptionList(p: {
  team?: boolean;
  /** The provider and name of the model this branch runs on. */
  provider: string;
  model: string;
  /** Unknown until the board has answered, and for a teammate who does not see the quota. */
  asked?: Asked[];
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
  onFirst: (key: string) => void;
  onConnect: () => void;
  onRefresh: () => void;
  onRemove: (a: SubAccount | CustomUrlRow) => void;
}) {
  const c = p.connection,
    disabled = p.off ? true : undefined;
  const keyOf = (a: Asked) =>
    p.customUrls.some((u) => u.id === a.id)
      ? "custom:" + a.id
      : a.provider === "codex" && a.id === "plan"
        ? "chatgpt"
        : a.provider + ":" + a.id;
  const order = p.asked?.map(keyOf);
  // Nothing is connected to this workspace yet: the person chooses what it starts with.
  const start = !p.team && !c.provider;
  const button = (
    key: string,
    text: string,
    run: () => void,
    data: Record<string, string> = {},
  ) => (
    <button
      key={key}
      type="button"
      class="quiet"
      disabled={disabled}
      onClick={run}
      {...data}
    >
      {text}
    </button>
  );
  const rows: { key: string; here: boolean; at: number; node: JSX.Element }[] =
    [];
  const add = (r: {
    key: string;
    providers: string[];
    label: string;
    kind: string;
    signedIn: boolean;
    first: boolean;
    tools?: JSX.Element[];
  }) => {
    const here = start || r.providers.includes(p.provider),
      at = order ? order.indexOf(r.key) : -1,
      state = here && at >= 0 ? p.asked![at]!.state : undefined;
    const badge = state
      ? STATE[state]
      : start || !here || !r.signedIn
        ? ""
        : order
          ? "Not used for this model"
          : r.first
            ? "Asked first"
            : "";
    const canLead =
      here && r.signedIn && (start || (order ? at > 0 : !r.first));
    const tools = [
      ...(canLead && !p.locked
        ? [
            button(
              "first",
              start ? "Start with this" : "Ask first",
              () => p.onFirst(r.key),
              {
                "data-ask-first": r.key,
              },
            ),
          ]
        : []),
      ...(p.locked ? [] : (r.tools ?? [])),
    ];
    rows.push({
      key: r.key,
      here,
      at: at < 0 ? 1000 + rows.length : at,
      node: (
        <div
          key={r.key}
          data-subscription={r.key}
          data-state={state}
          class={
            "subscription-row" +
            (state === "answers" ? " active" : "") +
            (r.signedIn ? "" : " signed-out")
          }
        >
          <span key="label" class="subscription-label" data-no-translate="">
            <strong key="name">{r.label}</strong>
            <small key="kind">{r.kind}</small>
            {r.signedIn ? usageLines(p.usage.get(r.key)) : null}
          </span>
          {badge ? (
            <span key="use" class="subscription-in-use">
              {badge}
            </span>
          ) : null}
          {tools.length ? (
            <span key="tools" class="subscription-tools">
              {tools}
            </span>
          ) : null}
        </div>
      ),
    });
  };
  for (const a of p.accounts) {
    if (
      a.provider !== "claude" &&
      !a.workspace &&
      a.own &&
      (c.connected || !a.signedIn)
    )
      continue;
    const note = !a.signedIn
      ? "signed out"
      : a.workspace
        ? "This workspace only"
        : a.plan;
    add({
      key: a.provider + ":" + a.id,
      providers: [a.provider],
      label: a.label,
      kind:
        (a.provider === "codex" ? "ChatGPT" : "Claude") +
        (note ? " · " + note : ""),
      signedIn: !!a.signedIn,
      first: !!a.inUse,
      tools:
        a.own || !a.signedIn
          ? []
          : [button("remove", "Remove", () => p.onRemove(a))],
    });
  }
  if (!p.team && (c.connected || c.local))
    add({
      key: "chatgpt",
      providers: ["codex"],
      label: c.email || "ChatGPT",
      kind: "ChatGPT" + (c.connected ? " · Direct" : " · signed out"),
      signedIn: !!c.connected,
      first: !!c.active,
      tools: c.connected ? [] : [button("connect", "Sign in", p.onConnect)],
    });
  for (const u of p.customUrls)
    add({
      key: "custom:" + u.id,
      providers: u.providers,
      label: u.label,
      kind:
        u.url +
        " · " +
        (u.workspace ? "This workspace only · " : "") +
        customAbout(u),
      signedIn: true,
      first: u.usedFor.includes(p.provider),
      tools: [
        button("key", "Change key", () => p.onCustomKey(u)),
        button("remove", "Remove", () => p.onRemove(u)),
      ],
    });
  const mine = rows.filter((r) => r.here).sort((a, b) => a.at - b.at),
    others = rows.filter((r) => !r.here);
  return (
    <div class="workspace-subscription-list">
      {p.team ? (
        <p key="team" class="mute">
          Only subscriptions added here are shown. Other workspaces cannot use
          them.
        </p>
      ) : null}
      <h3 key="mine">
        {start
          ? "Choose what this workspace starts with"
          : "Chosen automatically for " +
            (p.model || providerNames([p.provider]) + " models")}
      </h3>
      {mine.length ? (
        mine.map((r) => r.node)
      ) : (
        <p key="none" class="mute">
          {rows.length
            ? "No connected subscription has this model."
            : "No subscription is connected yet."}
        </p>
      )}
      {others.length ? (
        <h3 key="others">
          {"Only for " +
            providerNames([p.provider === "claude" ? "codex" : "claude"]) +
            " models"}
        </h3>
      ) : null}
      {others.map((r) => r.node)}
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
