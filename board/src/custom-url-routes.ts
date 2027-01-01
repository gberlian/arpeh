/** Owner 23 Dec: adding a custom URL, changing its key and using it in a workspace. Nothing is saved before the address answers. */
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { chatGPTPlanProfile } from "./harness/chatgpt-plan.ts";
import { testCustomUrl } from "./harness/custom-url-call.ts";
import {
  customAddress,
  customKey,
  customModel,
  customModels,
  customName,
  customProviders,
  customUrl,
  newCustomId,
  readCustomUrls,
  saveCustomUrls,
  visibleCustomUrls,
} from "./harness/custom-urls.ts";
import { newWorkspaceModel } from "./harness/model-defaults.ts";
import { readConfig, RELAY, type HarnessConfig } from "./harness/provider.ts";
import { listSubscriptions, useSubscription } from "./harness/subscriptions.ts";
import { atomicWrite } from "./harness/tasks.ts";
import { forgetCustomLimits } from "./harness/turn-routing.ts";
import { harnessFile } from "./harness-routes.ts";

/** Gives the workspace a model this address serves; what already fits stays as it is. An address that serves only the other
 * provider leaves the workspace's own model alone, unless it is all the workspace has (`start`). */
export function connectCustomUrl(
  root: string,
  ray: string,
  id: unknown,
  start = false,
) {
  const row = customUrl(id);
  if (!row) throw Error("Subscription not found.");
  const cfg = readConfig(root, ray),
    file = harnessFile(root, ray),
    served = customProviders(row);
  if (!cfg && existsSync(file))
    throw Error(
      "The workspace AI settings could not be read. Repair them before reconnecting.",
    );
  if (cfg && served.length && !served.includes(cfg.provider) && !start) return;
  const provider =
    cfg && served.includes(cfg.provider) ? cfg.provider : served[0];
  if (!provider) throw Error(row.name + " offers no Claude or GPT models.");
  const same = cfg?.provider === provider ? cfg : undefined;
  const model = (
    customModel(row, same?.model ?? newWorkspaceModel(provider).model) ??
    customModels(row, provider)[0]!
  ).id;
  if (same?.model === model) return;
  const next: HarnessConfig = {
    ...(cfg ?? { workflow: "delivery" as const }),
    provider,
    auth: same?.auth ?? "oauth",
    model,
    effort: undefined,
  };
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  atomicWrite(file, JSON.stringify(next, null, 2) + "\n");
}

/** `team`: a Full access teammate adds it for `workspace` alone. Only a public https address: never a service on this computer. */
export async function saveCustomUrl(
  root: string,
  body: Record<string, unknown>,
  workspace?: string,
  team = false,
) {
  const key = customKey(body.key);
  if (body.action === "custom-key") {
    const row = customUrl(body.account);
    if (!row || (team && row.workspace !== workspace))
      throw Error("Subscription not found.");
    const models = await testCustomUrl({ ...row, key });
    saveCustomUrls(
      readCustomUrls().map((item) =>
        item.id === row.id
          ? { ...item, key, models, checkedAt: Date.now() }
          : item,
      ),
    );
    forgetCustomLimits(row.id);
    return {
      ...(await listSubscriptions(workspace)),
      note: "The new key works and is saved.",
    };
  }
  const url = customAddress(body.url),
    name = customName(body.name, url);
  if (
    team &&
    !/^https:[/][/](?!localhost(?:[:/]|$))[a-z0-9-]+([.][a-z0-9-]+)*[.][a-z][a-z0-9-]*(?:[:/]|$)/i.test(
      url,
    )
  )
    throw Error(
      "Enter a public https address, such as https://relay.example.com.",
    );
  if (
    visibleCustomUrls(workspace).some(
      (row) =>
        (!team || row.workspace === workspace) &&
        row.url === url &&
        row.key === key,
    )
  )
    throw Error("This address and key are already in the list.");
  const models = await testCustomUrl({ name, url, key }),
    before = readCustomUrls(),
    id = newCustomId();
  const only =
    !team &&
    !before.length &&
    !RELAY &&
    !chatGPTPlanProfile()?.connected &&
    !(await listSubscriptions()).accounts.some((account) => account.signedIn);
  saveCustomUrls([
    ...before,
    {
      id,
      name,
      url,
      key,
      ...(team ? { workspace } : {}),
      addedAt: new Date().toISOString(),
      checkedAt: Date.now(),
      models,
    },
  ]);
  // The first subscription of a machine is used at once; next to others the owner chooses when to use it.
  if (only) useSubscription("", id);
  const empty = !!workspace && !readConfig(root, workspace);
  if (empty && !only) useSubscription("", id, workspace);
  if (workspace && (only || empty)) connectCustomUrl(root, workspace, id, true);
  return {
    ...(await listSubscriptions(workspace)),
    note:
      name +
      (only || empty
        ? " is connected and in use."
        : workspace
          ? " is connected. The board uses it automatically for the models it has."
          : " is connected. Make it the default to use it in every workspace."),
  };
}
