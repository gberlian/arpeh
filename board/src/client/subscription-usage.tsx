/** @jsxImportSource tradjs/client */
import type { JSX } from "tradjs/client/jsx-runtime";

/** Owner 18-19 Dec: each subscription's own 5-hour and weekly use and when each resets, in workspace Settings and in the Subscriptions window. */
export type UsageWindow = { percent: number; resetsAt: number | null };
export type UsageReading = { loading?: boolean; error?: string; fiveHour?: UsageWindow | null; weekly?: UsageWindow | null; windows?: unknown[] };
export type SubAccount = { id: string; provider: string; own?: boolean; signedIn?: boolean; label: string; plan?: string; inUse?: boolean };
export type Connection = { provider?: string; active?: boolean; connected?: boolean; local?: boolean; email?: string };

export function resetText(ms: number | null | undefined, now = Date.now()) {
  if (!ms) return "";
  const mins = Math.round((ms - now) / 60000);
  if (mins <= 0) return "has reset";
  const d = Math.floor(mins / 1440), hr = Math.floor(mins % 1440 / 60), m = mins % 60;
  const when = new Date(ms).toLocaleString([], d ? { weekday:"short", hour:"2-digit", minute:"2-digit" } : { hour:"2-digit", minute:"2-digit" });
  return "resets " + when + " (in " + (d ? d + " d " + hr + " h" : hr ? hr + " h " + m + " min" : m + " min") + ")";
}

/** The 5h and week lines of one reading. */
export function usageLines(u: UsageReading | undefined): JSX.Element[] {
  if (!u) return [];
  if (u.loading && !u.windows) return [<small key="usage" class="subscription-usage">Reading usage…</small>];
  if (u.error) return [<small key="usage" class="subscription-usage">{u.error}</small>];
  const line = (name: string, w: UsageWindow | null | undefined) => w ? <small key={"usage:" + name} class="subscription-usage">{name + " " + Math.round(w.resetsAt && w.resetsAt <= Date.now() ? 0 : w.percent) + "% used · " + resetText(w.resetsAt)}</small> : null;
  const lines = [line("5h", u.fiveHour), line("Week", u.weekly)].filter((x): x is JSX.Element => !!x);
  return lines.length ? lines : [<small key="usage" class="subscription-usage">No limits reported</small>];
}

/** One subscription's reading; refresh asks the provider again. ChatGPT without an account is the board's own connection. */
export async function readUsage(provider: string, account: string | null, refresh: boolean): Promise<UsageReading> {
  const query = new URLSearchParams({ provider });
  if (account) query.set("account", account);
  if (refresh) query.set("refresh", "1");
  try {
    const d = await (await fetch("/api/board/subscription-usage?" + query, { cache:"no-store" })).json();
    return d && !d.error ? d : { error:d?.error || "Could not read the usage." };
  } catch { return { error:"Could not read the usage." }; }
}

export const loadingSubscriptions = () => <p class="mute">Loading subscriptions…</p>;

/** The Subscriptions tab of workspace Settings: pick the one this workspace uses, see each one's usage, add or remove one. */
export function WorkspaceSubscriptionList(p: { accounts: SubAccount[]; connection: Connection; usage: Map<string, UsageReading>; locked: boolean; off: boolean;
  adding: boolean; refreshing: boolean; signIn: JSX.Element | null; onRefresh: () => void; onMove: () => void; onRemove: (a: SubAccount) => void }) {
  const c = p.connection, disabled = p.off ? true : undefined;
  const pick = (value: string, label: string, kind: string, note: string, on: boolean, extra: JSX.Element | null) =>
    <label key={value} class={"subscription-row subscription-pick" + (on ? " active" : "")}>
      <input key="pick" type="radio" name="workspace-subscription" value={value} data-on={on ? "1" : "0"} disabled={disabled} aria-label={label + ", " + kind} />
      <span key="label" class="subscription-label" data-no-translate=""><strong key="name">{label}</strong><small key="kind">{kind + (note ? " · " + note : "")}</small>{usageLines(p.usage.get(value))}</span>
      {on ? <span key="use" class="subscription-in-use">In use</span> : null}
      {extra}
    </label>;
  const rows = p.accounts.filter(a => a.provider === "claude").map(a => {
    if (!a.signedIn) return <div key={"claude:" + a.id} class="subscription-row signed-out"><span key="label" class="subscription-label" data-no-translate=""><strong key="name">{a.label}</strong><small key="kind">Claude · signed out</small></span></div>;
    const remove = a.own || p.locked ? null : <button key="remove" type="button" class="quiet" disabled={disabled} onClick={(e: Event) => { e.preventDefault(); p.onRemove(a); }}>Remove</button>;
    return pick("claude:" + a.id, a.label, "Claude", a.plan ?? "", c.provider === "claude" && !!a.inUse, remove);
  });
  const legacy = c.provider === "codex" && !c.active;
  if (c.connected || c.local || legacy) rows.push(pick("chatgpt", c.email || "ChatGPT", "ChatGPT", legacy ? "through the Codex program" : c.connected ? "" : "Sign in", c.provider === "codex",
    legacy && c.local ? <button key="move" type="button" class="quiet" disabled={disabled} onClick={(e: Event) => { e.preventDefault(); p.onMove(); }}>Move to the board's own connection</button> : null));
  return <div class="workspace-subscription-list">
    {rows.length ? rows : <p key="none" class="mute">No subscription is connected yet.</p>}
    {p.signIn}
    {p.locked ? null : <div key="actions" class="subscription-actions">
      {p.adding ? [
        <button key="claude" type="button" data-add-provider="claude" disabled={disabled}>Claude</button>,
        <button key="chatgpt" type="button" data-add-provider="chatgpt" disabled={disabled}>ChatGPT</button>,
        <button key="cancel" type="button" class="quiet" data-add-cancel="1">Cancel</button>,
      ] : <button key="add" type="button" id="workspace-add-subscription" disabled={disabled}>+ Add subscription</button>}
      <button key="refresh" type="button" class="quiet" disabled={p.refreshing ? true : undefined} onClick={p.onRefresh}>{p.refreshing ? "Reading usage…" : "Refresh usage"}</button>
    </div>}
  </div>;
}
