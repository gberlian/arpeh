/** Owner 23 Dec: a subscription can also be an address and a key, so another machine uses the subscriptions signed in
 * there. One custom URL serves Claude models, GPT models or both. The key stays in this file (0600) on this machine. */
import { payingWorkspace } from "./personal-login.ts";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { installDir } from "../config.ts";
import type { ThinkingEffort } from "./provider.ts";

export type CustomModel = {
  id: string;
  name: string;
  efforts?: ThinkingEffort[];
  adaptive?: boolean;
};
export type CustomUrl = {
  id: string;
  name: string;
  url: string;
  key: string;
  /** Set when a Full access teammate added it: only this workspace uses it. */ workspace?: string;
  addedAt: string;
  checkedAt: number;
  models: CustomModel[];
};
const file = () => path.join(installDir(), "subscriptions", "custom-urls.json");
export const isCustomId = (id: unknown): id is string =>
  typeof id === "string" && /^url-[a-f0-9]{8}$/.test(id);
export const newCustomId = () => "url-" + randomUUID().slice(0, 8);

export function readCustomUrls(): CustomUrl[] {
  try {
    const rows = JSON.parse(readFileSync(file(), "utf8"));
    return Array.isArray(rows)
      ? rows.filter(
          (r) =>
            isCustomId(r?.id) &&
            typeof r.url === "string" &&
            typeof r.key === "string" &&
            Array.isArray(r.models),
        )
      : [];
  } catch {
    return [];
  }
}
export function saveCustomUrls(rows: CustomUrl[]) {
  mkdirSync(path.dirname(file()), { recursive: true, mode: 0o700 });
  const tmp = file() + "." + randomUUID();
  writeFileSync(tmp, JSON.stringify(rows, null, 2), { mode: 0o600 });
  renameSync(tmp, file());
}
export const customUrl = (id: unknown) =>
  isCustomId(id) ? readCustomUrls().find((row) => row.id === id) : undefined;
/** The owner's URLs, and with a workspace also the ones added inside it. */
export const visibleCustomUrls = (workspace?: string) =>
  readCustomUrls().filter(
    (row) =>
      !Object.hasOwn(row, "workspace") ||
      (!!workspace && row.workspace === payingWorkspace(workspace)),
  );

export const customModels = (
  row: Pick<CustomUrl, "models">,
  provider: "claude" | "codex",
) =>
  row.models.filter((model) =>
    provider === "claude"
      ? /^claude-/i.test(model.id)
      : /^gpt-/i.test(model.id) && !/^gpt-5[.]6(?:[-.]|$)/i.test(model.id),
  );
export const customProviders = (row: Pick<CustomUrl, "models">) =>
  (["claude", "codex"] as const).filter(
    (provider) => customModels(row, provider).length,
  );
/** The listed model a wanted id means: the same id, or the same model with or without its date. */
export function customModel(row: Pick<CustomUrl, "models">, model: string) {
  const plain = (id: string) => id.replace(/-[0-9]{8}$/, "");
  return (
    row.models.find((item) => item.id === model) ??
    row.models.find((item) => plain(item.id) === plain(model))
  );
}

const loopback = (host: string) =>
  host === "localhost" ||
  host === "[::1]" ||
  /^127(?:[.][0-9]{1,3}){3}$/.test(host);
/** The address without a trailing slash or /v1. Only this machine itself may be reached without https. */
export function customAddress(value: unknown): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) throw Error("Enter the address.");
  let url: URL;
  try {
    url = new URL(text.includes("://") ? text : "https://" + text);
  } catch {
    throw Error("This is not a valid address.");
  }
  if (url.username || url.password || url.search || url.hash)
    throw Error(
      "Enter only the address, without a sign-in, a question mark or a hash.",
    );
  if (
    url.protocol !== "https:" &&
    !(url.protocol === "http:" && loopback(url.hostname))
  )
    throw Error("The address must start with https://.");
  return url.origin + url.pathname.replace(/[/]+$/, "").replace(/[/]v1$/, "");
}
export function customKey(value: unknown): string {
  const key = typeof value === "string" ? value.trim() : "";
  if (!key) throw Error("Enter the key.");
  if (key.length > 1000 || !/^[!-~]+$/.test(key))
    throw Error("The key has a space or a character a key cannot have.");
  return key;
}
export function customName(value: unknown, url: string): string {
  const name = typeof value === "string" ? value.trim().slice(0, 80) : "";
  return name || new URL(url).host;
}
