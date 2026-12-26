/** The board's plan and ChatGPT's device sign-ins have different OAuth audiences.
 * Keep each login on its own provider endpoint. A saved account never inherits
 * CODEX_HOME from a different worker, nor falls back to another login or key. */
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { home } from "../config.ts";
import { lockProfile } from "./chatgpt-plan.ts";
import { subscriptionEnv, subscriptionHome } from "./subscriptions.ts";
import { ModelCallError } from "./model-fetch.ts";

const resource = "https://chatgpt.com/backend-api/codex";
export const accountResponses = resource + "/responses";
export const accountHome = (id: string) =>
  subscriptionHome("codex", id) ??
  (subscriptionEnv("codex", "own").CODEX_HOME || path.join(home(), ".codex"));
const reconnect = () =>
  Object.assign(
    new ModelCallError(
      "Reconnect this ChatGPT subscription in workspace Settings.",
    ),
    { unavailable: true },
  );
function claims(token?: string) {
  try {
    return JSON.parse(
      Buffer.from(token?.split(".")[1] ?? "", "base64url").toString("utf8"),
    );
  } catch {
    return {};
  }
}
type Login = {
  tokens: {
    access_token: string;
    refresh_token?: string;
    id_token?: string;
    account_id?: string;
  };
  last_refresh?: string;
};
function read(file: string): Login {
  try {
    const login = JSON.parse(readFileSync(file, "utf8"));
    if (login?.tokens?.access_token) return login;
  } catch {
    /* No credentials or removed during this turn. */
  }
  throw reconnect();
}
/** Concurrent workers may all see the same expired token. Only its first reader rotates it. */
async function renew(file: string, previous: string, fetcher: typeof fetch) {
  return lockProfile(async () => {
    const login = read(file),
      { access_token, refresh_token } = login.tokens;
    if (previous !== access_token) return login;
    const client_id =
      claims(access_token).client_id ?? claims(login.tokens.id_token).aud;
    if (!refresh_token || !client_id || typeof client_id !== "string")
      throw reconnect();
    const response = await fetcher("https://auth.openai.com/oauth/token", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_id,
        grant_type: "refresh_token",
        refresh_token,
      }),
    });
    const next = response.ok && (await response.json());
    if (!next?.access_token || read(file).tokens.access_token !== previous)
      throw reconnect();
    login.tokens.access_token = next.access_token;
    if (next.refresh_token) login.tokens.refresh_token = next.refresh_token;
    if (next.id_token) login.tokens.id_token = next.id_token;
    login.last_refresh = new Date().toISOString();
    const tmp = file + "." + randomUUID();
    try {
      writeFileSync(tmp, JSON.stringify(login), { flag: "wx", mode: 0o600 });
      renameSync(tmp, file);
    } finally {
      rmSync(tmp, { force: true });
    }
    return login;
  }, path.dirname(file));
}
/** Only these fixed destinations receive a device credential, never a configurable URL. */
export async function accountRequest(
  dir: string,
  operation: "responses" | "models" | "usage",
  init: RequestInit,
  fetcher = fetch,
  expectedEmail?: string,
) {
  const file = path.join(dir, "auth.json");
  const url =
    operation === "usage"
      ? "https://chatgpt.com/backend-api/wham/usage"
      : resource + "/" + operation;
  const send = ({ tokens }: Login) => {
    if (
      expectedEmail &&
      claims(tokens.id_token).email?.toLowerCase() !== expectedEmail
    )
      throw reconnect();
    const headers = new Headers(init.headers);
    headers.set("Authorization", "Bearer " + tokens.access_token);
    if (tokens.account_id) headers.set("ChatGPT-Account-Id", tokens.account_id);
    return fetcher(url, { ...init, headers, redirect: "error" });
  };
  const login = read(file),
    response = await send(login);
  if (response.status !== 401 || !login.tokens.refresh_token) return response;
  await response.body?.cancel();
  const renewed = await renew(file, login.tokens.access_token, fetcher);
  init.signal?.throwIfAborted();
  return send(renewed);
}
