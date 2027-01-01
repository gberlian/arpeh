/** @jsxImportSource tradjs/client */
import { render as tradRender } from "tradjs/client";
import {
  CustomUrlForm,
  customAbout,
  providerNames,
  usageLines,
} from "./subscription-usage";
import type {
  CustomUrlDraft,
  CustomUrlRow,
  SubAccount,
  UsageReading,
} from "./subscription-usage";

type Account = SubAccount & { active?: boolean };
type Subscriptions = {
  signIn?: string[];
  accounts?: Account[];
  customUrls?: CustomUrlRow[];
};
type SignIn = {
  attempt: string;
  provider: string;
  requested?: string;
  url: string;
  until: number;
  deviceCode?: string;
  copied?: string;
  ended?: string;
  renewing?: boolean;
  cancelled?: boolean;
  opensHere?: boolean;
  takesCode?: boolean;
};
type CustomValues = { url?: string; key: string; name?: string };
type Options = {
  workspace?: string;
  withPageToken: (
    url: string,
    body: string,
    signal?: AbortSignal,
  ) => Promise<Response>;
  onDraw?: (signingIn: boolean) => void;
  onNote?: (text: string, error: boolean) => void;
  onChange?: () => void;
  onCustom?: () => void;
};
const byId = (id: string) => document.getElementById(id) as HTMLElement;

// Tells the New workspace form, on this page or in another tab, to look for an AI account again.
function announce() {
  const channel = new BroadcastChannel("board-subscriptions");
  channel.postMessage("changed");
  channel.close();
}

/** Owner 24 Dec: ChatGPT's page for a one-time code talks about Codex, so a teammate looked for a key in a program they did not have. */
export function ChatGPTCodeSignIn(
  signIn: SignIn,
  {
    onCopy,
    onNew,
    onCancel,
  }: { onCopy: (e: Event) => void; onNew: () => void; onCancel: () => void },
) {
  const off = signIn.renewing ? true : undefined;
  if (signIn.ended)
    return (
      <div
        key="signin"
        class="subscription-signin code-signin"
        data-code-ended="1"
      >
        <p key="why" role="alert">
          {signIn.ended}
        </p>
        <div key="actions" class="code-signin-actions">
          <button
            key="new"
            type="button"
            class="primary-action"
            disabled={off}
            data-new-code="1"
            onClick={onNew}
          >
            Get a new code
          </button>
          <button
            key="close"
            type="button"
            class="quiet"
            disabled={off}
            onClick={onCancel}
          >
            Close
          </button>
        </div>
      </div>
    );
  return (
    <div key="signin" class="subscription-signin code-signin">
      <div key="code" class="code-signin-code">
        <code key="text" data-device-code="1" data-no-translate="">
          {signIn.deviceCode}
        </code>
        <button key="copy" type="button" data-copy-code="1" onClick={onCopy}>
          {signIn.copied || "Copy"}
        </button>
      </div>
      <p key="until">
        <span key="words">The code expires at</span>{" "}
        <strong key="time" data-no-translate="">
          {new Date(signIn.until).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </strong>
      </p>
      <ol key="steps">
        <li key="1">Copy the code.</li>
        <li key="2">
          <a key="link" href={signIn.url} target="_blank" rel="noopener">
            Open the ChatGPT sign-in page
          </a>
        </li>
        <li key="3">Sign in to your own ChatGPT account.</li>
        <li key="4">
          Paste the code. Enter only this one, never a code someone sent you.
        </li>
      </ol>
      <p key="codex">
        The page mentions Codex because ChatGPT uses that name for this sign-in.
        Codex does not need to be installed.
      </p>
      <p key="off">
        If ChatGPT says code sign-in is turned off: in ChatGPT open Settings,
        Security and turn on device code authorization for Codex. For a work
        account, its ChatGPT admin allows device code login in the workspace
        permissions. Then get a new code.
      </p>
      <div key="actions" class="code-signin-actions">
        <button
          key="new"
          type="button"
          class="quiet"
          disabled={off}
          data-new-code="1"
          onClick={onNew}
        >
          Get a new code
        </button>
        <button
          key="cancel"
          type="button"
          class="quiet"
          disabled={off}
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

export function mountSubscriptions({
  workspace,
  withPageToken,
  onDraw,
  onNote,
  onChange,
  onCustom,
}: Options) {
  // Owner 10 Dec: sign in to Claude or ChatGPT subscriptions from the board (no terminal), keep several side by side,
  // and choose the one the agents use. Drawn with the TradJS renderer.
  const endpoint =
    "/api/board/subscriptions" +
    (workspace ? "?workspace=" + encodeURIComponent(workspace) : "");
  const subscriptionsBox = byId("board-subscriptions");
  const subscriptionsStatus = byId("board-subscriptions-status");
  const subscriptionNames: Record<string, string> = {
    claude: "Claude",
    codex: "ChatGPT",
  };
  let subscriptions: Subscriptions | null = null,
    subscriptionSignIn: SignIn | null = null,
    subscriptionBusy = false;
  let subscriptionPoll: ReturnType<typeof setInterval> | undefined;
  // Owner 18 Dec: each subscription's 5-hour and weekly use and when each resets; Refresh usage reads them again.
  const usage = new Map<string, UsageReading>();
  let usageBusy = false,
    usageAsked = false;
  function usageNodes(a: Account) {
    return a.signedIn ? usageLines(usage.get(a.provider + ":" + a.id)) : null;
  }
  /** Every row with a use to read: the signed-in subscriptions and the custom URLs. */
  function usageRows() {
    return [
      ...(subscriptions?.accounts || [])
        .filter((a) => a.signedIn)
        .map((a) => ({
          key: a.provider + ":" + a.id,
          provider: a.provider,
          id: a.id,
        })),
      ...(subscriptions?.customUrls || []).map((u) => ({
        key: "custom:" + u.id,
        provider: u.providers[0] || "claude",
        id: u.id,
      })),
    ];
  }
  function usageHead() {
    if (!usageRows().length) return null;
    return (
      <p key="usage-head" class="subscription-usage-head">
        <button
          type="button"
          class="quiet"
          data-usage-refresh="1"
          disabled={usageBusy ? true : undefined}
          onClick={() => loadUsage(true)}
        >
          {usageBusy ? "Reading usage…" : "Refresh usage"}
        </button>
      </p>
    );
  }
  async function loadUsage(refresh: boolean) {
    const rows = usageRows();
    if (!rows.length || usageBusy) return;
    usageBusy = true;
    for (const a of rows) {
      const k = a.key;
      usage.set(k, {
        ...(usage.get(k) || {}),
        loading: true,
        error: undefined,
      });
    }
    drawSubscriptions();
    await Promise.all(
      rows.map(async (a) => {
        const k = a.key;
        try {
          const r = await fetch(
            "/api/board/subscription-usage?" +
              new URLSearchParams({
                provider: a.provider,
                account: a.id,
                ...(refresh ? { refresh: "1" } : {}),
              }),
            { cache: "no-store" },
          );
          const d = await r.json();
          usage.set(k, d.error ? { error: d.error } : d);
        } catch {
          usage.set(k, { error: "Could not read the usage." });
        }
        drawSubscriptions();
      }),
    );
    usageBusy = false;
    drawSubscriptions();
  }
  function subscriptionsNote(text: string, error = false) {
    onNote?.(text, error);
    subscriptionsStatus.textContent = text;
    subscriptionsStatus.classList.toggle("bad", error);
  }
  async function subscriptionPost(body: Record<string, unknown>) {
    const r = await withPageToken(
      endpoint,
      JSON.stringify(workspace ? { ...body, workspace } : body),
      AbortSignal.timeout(120000),
    );
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Error(data.error || "Could not update the subscriptions.");
    return data;
  }
  function endSignIn(signIn: SignIn) {
    if (signIn.ended) {
      subscriptionSignIn = null;
      subscriptionsNote("");
      drawSubscriptions();
      return;
    }
    signIn.cancelled = true;
    void subscriptionPost({ action: "cancel", attempt: signIn.attempt }).catch(
      () => {},
    );
  }
  async function copyDeviceCode(signIn: SignIn, button: Element) {
    try {
      await navigator.clipboard.writeText(signIn.deviceCode!);
      signIn.copied = "Copied";
    } catch {
      getSelection()!.selectAllChildren(
        button.parentElement!.querySelector("code")!,
      );
      signIn.copied = "Copy failed";
    }
    drawSubscriptions();
  }
  function subscriptionSignInNode(signIn: SignIn, name: string) {
    if (signIn.deviceCode)
      return ChatGPTCodeSignIn(signIn, {
        onCopy: (e) =>
          void copyDeviceCode(signIn, (e.target as Element).closest("button")!),
        onNew: () =>
          void beginSubscriptionSignIn(signIn.provider, signIn.requested),
        onCancel: () => endSignIn(signIn),
      });
    return (
      <div key="signin" class="subscription-signin">
        <p key="how">
          {signIn.opensHere
            ? "The " +
              name +
              " sign-in page opened in the browser on this computer. Finish there; this window follows along."
            : "Open the " +
              name +
              " sign-in page, approve, then paste the code it shows."}
        </p>
        <a key="link" href={signIn.url} target="_blank" rel="noopener">
          Open the sign-in page
        </a>
        {signIn.takesCode ? (
          <form
            key="code"
            onSubmit={(e: Event) => {
              e.preventDefault();
              void sendSubscriptionCode(
                (e.target as Element).closest("form")!.querySelector("input")!,
              );
            }}
          >
            <input
              key="input"
              name="code"
              autocomplete="off"
              placeholder={
                signIn.opensHere
                  ? "Only if the page shows a code"
                  : "Code from the sign-in page"
              }
              aria-label="Code from the sign-in page"
            />
            <button key="send" type="submit">
              Submit code
            </button>
          </form>
        ) : null}
        <button
          key="cancel"
          type="button"
          class="quiet"
          onClick={() => {
            void subscriptionPost({
              action: "cancel",
              attempt: signIn.attempt,
            }).catch(() => {});
          }}
        >
          Cancel
        </button>
      </div>
    );
  }
  // Owner 23 Dec: a custom URL (an address and a key) is a subscription too; it is tested before it is saved.
  let customDraft: CustomUrlDraft | null = null;
  function openCustom(row?: { id: string; label: string }) {
    customDraft = {
      account: row?.id,
      label: row?.label,
      busy: false,
      error: "",
    };
    subscriptionsNote("");
    drawSubscriptions();
  }
  function closeCustom() {
    if (customDraft) {
      customDraft = null;
      drawSubscriptions();
    }
  }
  function customView(workspace?: string) {
    return customDraft
      ? CustomUrlForm({
          draft: customDraft,
          onCancel: closeCustom,
          onSubmit: (values) => void submitCustom(values, workspace),
        })
      : null;
  }
  async function submitCustom(values: CustomValues, workspace?: string) {
    const draft = customDraft;
    if (!draft || draft.busy) return;
    customDraft = { ...draft, busy: true, error: "" };
    drawSubscriptions();
    try {
      const data = await subscriptionPost({
        action: draft.account ? "custom-key" : "custom-add",
        account: draft.account,
        workspace,
        ...values,
      });
      customDraft = null;
      if (!workspace) {
        subscriptions = data;
        void loadUsage(false);
      }
      subscriptionsNote(data.note);
      announce();
      onCustom?.();
      onChange?.();
    } catch (error) {
      customDraft = { ...draft, busy: false, error: (error as Error).message };
    }
    drawSubscriptions();
  }
  function customGroup(off: true | undefined) {
    return (
      <div key="custom" class="subscription-group">
        <strong key="name">Custom URL</strong>
        {(subscriptions!.customUrls || []).map((row) => {
          const all = row.providers.every((p) => row.activeFor.includes(p)),
            some = row.activeFor.length > 0;
          return (
            <div
              key={"custom:" + row.id}
              class={"subscription-row custom" + (some ? " active" : "")}
            >
              <span key="label" class="subscription-label" data-no-translate="">
                <strong key="name">{row.label}</strong>
                <small key="url">{row.url}</small>
                <small key="about">{customAbout(row)}</small>
                {usageLines(usage.get("custom:" + row.id))}
              </span>
              {some ? (
                <span key="use" class="subscription-in-use">
                  {all
                    ? "Board default"
                    : "Board default for " + providerNames(row.activeFor)}
                </span>
              ) : null}
              {all ? null : (
                <button
                  key="default"
                  type="button"
                  class="quiet"
                  disabled={off}
                  onClick={() =>
                    subscriptionAction(
                      { action: "use", account: row.id },
                      row.label + " is now the board default.",
                    )
                  }
                >
                  Make default
                </button>
              )}
              <button
                key="key"
                type="button"
                class="quiet"
                disabled={off}
                onClick={() => openCustom(row)}
              >
                Change key
              </button>
              <button
                key="remove"
                type="button"
                class="quiet"
                disabled={off}
                onClick={() => {
                  closeCustom();
                  void subscriptionAction(
                    { action: "remove", account: row.id },
                    "Removed " + row.label + ".",
                  );
                }}
              >
                Remove
              </button>
            </div>
          );
        })}
        {customDraft ? null : (
          <button
            key="add"
            type="button"
            class="quiet"
            disabled={off}
            data-add-custom="1"
            onClick={() => openCustom()}
          >
            Add a custom URL
          </button>
        )}
        {customView()}
      </div>
    );
  }
  function drawSubscriptions() {
    onDraw?.(!!subscriptionSignIn);
    if (!subscriptions) {
      tradRender(<p class="mute">Loading subscriptions…</p>, subscriptionsBox);
      return;
    }
    const signIn = subscriptionSignIn,
      off = subscriptionBusy || signIn ? true : undefined;
    tradRender(
      <div class="subscription-groups">
        {usageHead()}
        {(subscriptions.signIn || []).map((provider) => {
          const name = subscriptionNames[provider] || provider;
          const rows = (subscriptions!.accounts || []).filter(
            (a) => a.provider === provider,
          );
          return (
            <div key={provider} class="subscription-group">
              <strong key="name">{name}</strong>
              {rows.map((a) => (
                <div
                  key={"account:" + a.id}
                  class={"subscription-row" + (a.active ? " active" : "")}
                >
                  <span
                    key="label"
                    class="subscription-label"
                    data-no-translate=""
                  >
                    <strong key="name">{a.label}</strong>
                    <small key="plan">
                      {[a.plan, a.signedIn ? "" : "signed out"]
                        .filter(Boolean)
                        .join(" · ") || name}
                    </small>
                    {usageNodes(a)}
                  </span>
                  {!a.signedIn ? (
                    <button
                      key="signin"
                      type="button"
                      class="quiet"
                      disabled={off}
                      onClick={() => beginSubscriptionSignIn(provider, a.id)}
                    >
                      Sign in
                    </button>
                  ) : a.active ? (
                    <span key="use" class="subscription-in-use">
                      Board default
                    </span>
                  ) : (
                    <button
                      key="use"
                      type="button"
                      class="quiet"
                      disabled={off}
                      onClick={() =>
                        subscriptionAction(
                          { action: "use", provider, account: a.id },
                          a.label + " is now the board default.",
                        )
                      }
                    >
                      Make default
                    </button>
                  )}
                  {a.own ? null : (
                    <button
                      key="remove"
                      type="button"
                      class="quiet"
                      disabled={off}
                      onClick={() =>
                        subscriptionAction(
                          { action: "remove", provider, account: a.id },
                          "Removed " + a.label + ".",
                        )
                      }
                    >
                      Remove
                    </button>
                  )}
                </div>
              ))}
              <button
                key="add"
                type="button"
                class="quiet"
                disabled={off}
                onClick={() => beginSubscriptionSignIn(provider, "")}
              >
                {"Add a " + name + " subscription"}
              </button>
              {signIn && signIn.provider === provider
                ? subscriptionSignInNode(signIn, name)
                : null}
            </div>
          );
        })}
        {customGroup(off)}
      </div>,
      subscriptionsBox,
    );
  }
  async function loadSubscriptions() {
    try {
      const r = await fetch("/api/board/subscriptions", { cache: "no-store" });
      if (!r.ok) throw Error("Could not load the subscriptions.");
      subscriptions = await r.json();
      if (!usageAsked) {
        usageAsked = true;
        void loadUsage(false);
      }
      drawSubscriptions();
    } catch (error) {
      tradRender(null, subscriptionsBox);
      subscriptionsNote("Could not load the subscriptions.", true);
    }
  }
  async function subscriptionAction(
    body: Record<string, unknown>,
    done: string,
  ) {
    subscriptionBusy = true;
    drawSubscriptions();
    subscriptionsNote("Saving…");
    try {
      subscriptions = await subscriptionPost(body);
      subscriptionsNote(done);
      announce();
      onChange?.();
    } catch (error) {
      subscriptionsNote((error as Error).message, true);
    } finally {
      subscriptionBusy = false;
      drawSubscriptions();
    }
  }
  async function sendSubscriptionCode(input: HTMLInputElement) {
    const current = subscriptionSignIn;
    if (!current || !input.value.trim()) return;
    try {
      await subscriptionPost({
        action: "code",
        attempt: current.attempt,
        code: input.value,
      });
      input.value = "";
      subscriptionsNote("Code sent. Waiting for the sign-in to finish…");
    } catch (error) {
      subscriptionsNote((error as Error).message, true);
    }
  }
  async function beginSubscriptionSignIn(provider: string, account = "") {
    const before = subscriptionSignIn;
    if (before) before.renewing = true;
    subscriptionBusy = true;
    drawSubscriptions();
    subscriptionsNote(
      "Opening the " +
        (subscriptionNames[provider] || provider) +
        " sign-in… The first time can take a minute.",
    );
    try {
      const opened = await subscriptionPost({
        action: "signin",
        provider,
        account,
      });
      subscriptionSignIn = {
        ...opened,
        requested: account,
        until: Date.now() + (opened.leftMs || 0),
      };
      // With a one-time code the person copies it first and opens the page from the steps.
      if (!opened.opensHere && !opened.deviceCode)
        window.open(opened.url, "_blank", "noopener");
      subscriptionsNote("Waiting for the sign-in to finish…");
      watchSubscriptionSignIn();
    } catch (error) {
      if (before) {
        clearInterval(subscriptionPoll);
        before.renewing = false;
        before.ended = (error as Error).message;
        subscriptionsNote("");
      } else subscriptionsNote((error as Error).message, true);
    } finally {
      subscriptionBusy = false;
      drawSubscriptions();
    }
  }
  function watchSubscriptionSignIn() {
    clearInterval(subscriptionPoll);
    subscriptionPoll = setInterval(async () => {
      const current = subscriptionSignIn;
      if (!current) {
        clearInterval(subscriptionPoll);
        return;
      }
      try {
        const state = await (
          await fetch(
            endpoint +
              (workspace ? "&attempt=" : "?attempt=") +
              encodeURIComponent(current.attempt),
            { cache: "no-store" },
          )
        ).json();
        if (!state.done || subscriptionSignIn !== current || current.renewing)
          return;
        clearInterval(subscriptionPoll);
        if (current.deviceCode && !state.ok && !current.cancelled) {
          current.ended = state.detail || "The sign-in did not finish.";
          subscriptionsNote("");
          drawSubscriptions();
          return;
        }
        subscriptionSignIn = null;
        subscriptionsNote(
          state.detail ||
            (state.ok ? "Signed in." : "The sign-in did not finish."),
          !state.ok,
        );
        announce();
        if (workspace) drawSubscriptions();
        else await loadSubscriptions();
      } catch (error) {}
    }, 2000);
  }

  function open() {
    usageAsked = false;
    customDraft = null;
    subscriptions = null;
    drawSubscriptions();
    subscriptionsNote("");
    void loadSubscriptions();
  }
  // Owner 19 Dec: workspace Settings adds a subscription itself and shows its sign-in in place.
  return {
    open,
    openCustom,
    closeCustom,
    customView,
    load: loadSubscriptions,
    post: subscriptionPost,
    signIn: beginSubscriptionSignIn,
    signingIn: () => subscriptionSignIn,
    signInView: (provider: string) =>
      subscriptionSignIn && subscriptionSignIn.provider === provider
        ? subscriptionSignInNode(
            subscriptionSignIn,
            subscriptionNames[provider] || provider,
          )
        : null,
  };
}
