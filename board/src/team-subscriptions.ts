/** The team listener has no route to the owner's sign-ins, custom keys or board defaults. */
import { newWorkspaceModel } from "./harness/model-defaults.ts";
import {
  cancelSubscriptionSignIn,
  listSubscriptions,
  removeSubscription,
  startSubscriptionSignIn,
  submitSubscriptionCode,
  subscriptionInUse,
  subscriptionSignInState,
  useSubscription,
  workspaceAccount,
  type SignInScope,
} from "./harness/subscriptions.ts";
import { currentGPTModel, readConfig } from "./harness/provider.ts";
import { atomicWrite } from "./harness/tasks.ts";
import { chatGPTPlanProfile } from "./harness/chatgpt-plan.ts";
import { harnessFile } from "./harness-routes.ts";
import { isCustomId } from "./harness/custom-urls.ts";
import { forgetCustomLimits } from "./harness/turn-routing.ts";
import { connectCustomUrl, saveCustomUrl } from "./custom-url-routes.ts";

export async function teamSubscriptions(
  req: Request,
  root: string,
  scope: SignInScope,
  trusted: boolean,
) {
  const { workspace } = scope;
  const query = new URL(req.url).searchParams;
  const json = (value: unknown, status = 200) =>
    Response.json(value, { status, headers: { "cache-control": "no-store" } });
  const denied = () =>
    json(
      {
        error:
          "Only subscriptions added in this workspace can be managed here.",
      },
      403,
    );
  if (query.get("workspace") !== workspace || !scope.valid()) return denied();
  const view = async (note?: string) => {
    const { accounts, customUrls } = await listSubscriptions(workspace);
    if (!scope.valid()) return denied();
    return json({
      workspace,
      provider: readConfig(root, workspace)?.provider,
      accounts: accounts.filter((a) => a.workspace === workspace),
      customUrls: customUrls.filter((a) => a.workspace === workspace),
      ...(note ? { note } : {}),
    });
  };
  if (req.method === "GET")
    return query.has("attempt")
      ? json(subscriptionSignInState(query.get("attempt"), scope))
      : view();
  if (req.method !== "POST" || !trusted) return denied();
  const b = await req.json().catch(() => null);
  if (!b || b.workspace !== workspace || !scope.valid()) return denied();
  try {
    switch (b.action) {
      case "signin":
        if (b.account || !["claude", "codex"].includes(b.provider))
          return denied();
        return json(
          await startSubscriptionSignIn(b.provider, undefined, false, scope),
        );
      case "code":
        submitSubscriptionCode(b.attempt, b.code, scope);
        return json({ ok: true });
      case "cancel":
        cancelSubscriptionSignIn(b.attempt, scope);
        return json({ ok: true });
      case "custom-add":
      case "custom-key": {
        // These errors are written for the person typing and never hold the key.
        try {
          return view((await saveCustomUrl(root, b, workspace, true)).note);
        } catch (error) {
          return json({ error: (error as Error).message }, 400);
        }
      }
      case "remove":
        if (!workspaceAccount(workspace, b.provider, b.account))
          return denied();
        removeSubscription(b.provider, b.account, workspace);
        if (isCustomId(b.account)) forgetCustomLimits(b.account);
        // Without its own ChatGPT sign-in the workspace returns to the connection the owner gave it.
        const left = readConfig(root, workspace);
        if (
          left?.provider === "codex" &&
          left.auth === "oauth" &&
          subscriptionInUse("codex", workspace) === "own" &&
          chatGPTPlanProfile()?.connected
        )
          atomicWrite(
            harnessFile(root, workspace),
            JSON.stringify({ ...left, auth: "chatgpt-plan" }, null, 2) + "\n",
          );
        return view();
      case "use": {
        const provider = b.provider;
        // Ends this workspace's own custom URL for one provider; the board's subscription answers again.
        if (
          b.account === "" &&
          (provider === "claude" || provider === "codex")
        ) {
          const now = subscriptionInUse(provider, workspace);
          if (!isCustomId(now) || !workspaceAccount(workspace, provider, now))
            return denied();
          useSubscription(provider, "", workspace);
          return view();
        }
        if (!workspaceAccount(workspace, provider, b.account)) return denied();
        if (isCustomId(b.account)) {
          useSubscription("", b.account, workspace);
          connectCustomUrl(root, workspace, b.account);
          return view();
        }
        const { accounts } = await listSubscriptions(workspace);
        if (
          !scope.valid() ||
          !accounts.some(
            (a) =>
              a.workspace === workspace &&
              a.provider === provider &&
              a.id === b.account &&
              a.signedIn,
          )
        )
          return denied();
        const cfg = readConfig(root, workspace);
        if (!cfg)
          return json(
            { error: "Ask the owner to connect this workspace first." },
            409,
          );
        useSubscription(provider, b.account, workspace);
        // Another provider starts on the board's default model for it, as a new workspace does.
        const start = newWorkspaceModel(provider),
          model =
            provider === cfg.provider
              ? cfg.model
              : provider === "claude"
                ? start.model
                : currentGPTModel(cfg.codexModelBeforePlan);
        atomicWrite(
          harnessFile(root, workspace),
          JSON.stringify(
            {
              ...cfg,
              provider,
              auth: provider === "codex" ? "chatgpt-plan" : "oauth",
              model,
              effort: provider === cfg.provider ? cfg.effort : start.effort,
            },
            null,
            2,
          ) + "\n",
        );
        return view();
      }
      default:
        return denied();
    }
  } catch {
    return json(
      {
        error:
          "Could not complete the subscription change. Check the sign-in and try again.",
      },
      400,
    );
  }
}
