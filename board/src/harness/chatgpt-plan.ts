import {
  createHash,
  createPublicKey,
  randomBytes,
  randomUUID,
  verify,
} from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import path from "node:path";
import { installDir } from "../config.ts";

export const OPENAI_RESOURCE = "https://api.openai.com/v1";
const ISSUER = "https://auth.openai.com";
const ACCOUNT = ISSUER + "/api/accounts";
const PLAN_SCOPE = "chatgpt.tokens.use.direct";
const SIGN_IN = "Connect your ChatGPT plan from workspace settings.";
const files = () => {
  const dir = path.join(installDir(), "chatgpt-plan");
  return {
    dir,
    host: path.join(dir, "host.json"),
    profile: path.join(dir, "profile.json"),
    lock: path.join(dir, "refresh.lock"),
  };
};
type Profile = {
  client: string;
  subject: string;
  email?: string;
  idToken: string;
  access: string;
  refresh: string;
  expiry: number;
  scope: string;
};
type Tokens = {
  access_token?: string;
  refresh_token?: string;
  id_token?: string;
  expires_in?: number;
  scope?: string;
};
type Attempt = {
  ray: string;
  redirect: string;
  verifier: string;
  nonce: string;
  expires: number;
  prior?: Profile;
};
let attempt: { state: string; data: Attempt } | undefined;
const random = () => randomBytes(32).toString("base64url");

function read<T>(file: string): T | undefined {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}
function save(file: string, value: unknown) {
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = file + "." + randomUUID();
  try {
    writeFileSync(tmp, JSON.stringify(value), { flag: "wx", mode: 0o600 });
    renameSync(tmp, file);
  } finally {
    rmSync(tmp, { force: true });
  }
}
export function chatGPTPlanProfile() {
  const profile = read<Profile>(files().profile);
  return profile
    ? {
        email: profile.email,
        connected: profile.scope.split(/\s+/).includes(PLAN_SCOPE),
      }
    : null;
}

export function startChatGPTSignIn(ray: string, port: number) {
  const { host, profile } = files();
  const hostId = read<string>(host) || "urn:uuid:" + randomUUID();
  if (!read<string>(host)) save(host, hostId);
  const prior = read<Profile>(profile),
    state = random();
  const data = {
    ray,
    redirect: "http://127.0.0.1:" + port + "/auth/chatgpt/callback",
    verifier: random(),
    nonce: random(),
    expires: Date.now() + 600_000,
    prior,
  };
  attempt = { state, data };
  const query = new URLSearchParams({
    client_id: prior?.client ?? "dynamic_agent_client",
    ...(prior
      ? { id_token_hint: prior.idToken }
      : { agent_name_hint: "Apetown" }),
    ext_agent_host_id: hostId,
    response_type: "code",
    redirect_uri: data.redirect,
    scope: "openid profile email offline_access resource.invoke " + PLAN_SCOPE,
    resource: OPENAI_RESOURCE,
    state,
    nonce: data.nonce,
    code_challenge_method: "S256",
    code_challenge: createHash("sha256")
      .update(data.verifier)
      .digest("base64url"),
  });
  return ACCOUNT + "/authorize?" + query;
}

async function exchange(fields: Record<string, string>, fetcher: typeof fetch) {
  const response = await fetcher(ACCOUNT + "/oauth/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ...fields, resource: OPENAI_RESOURCE }),
    signal: AbortSignal.timeout(10_000),
    redirect: "error",
  });
  if (!response.ok)
    throw Error("ChatGPT authorization could not be completed. " + SIGN_IN);
  return (await response.json()) as Tokens;
}
async function identity(
  token: string,
  client: string,
  nonce: string,
  fetcher: typeof fetch,
) {
  const parts = token.split(".");
  if (parts.length !== 3)
    throw Error("ChatGPT supplied an invalid identity token.");
  const [h, p, s] = parts as [string, string, string];
  const header = JSON.parse(Buffer.from(h, "base64url").toString("utf8"));
  const claims = JSON.parse(Buffer.from(p, "base64url").toString("utf8"));
  const jwks = await fetcher(ISSUER + "/.well-known/jwks.json", {
    signal: AbortSignal.timeout(10_000),
    redirect: "error",
  });
  const { keys } = jwks.ok ? await jwks.json() : { keys: [] };
  const key = Array.isArray(keys)
    ? keys.find(
        (k) =>
          k.kid === header.kid &&
          k.kty === "RSA" &&
          (!k.alg || k.alg === "RS256"),
      )
    : undefined;
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (
    header.alg !== "RS256" ||
    typeof header.kid !== "string" ||
    !key ||
    !verify(
      "sha256",
      Buffer.from(h + "." + p),
      createPublicKey({ key, format: "jwk" }),
      Buffer.from(s, "base64url"),
    ) ||
    claims.iss !== ISSUER ||
    !aud.includes(client) ||
    (aud.length > 1 && claims.azp !== client) ||
    typeof claims.exp !== "number" ||
    claims.exp * 1000 <= Date.now() ||
    claims.nonce !== nonce ||
    typeof claims.sub !== "string" ||
    !claims.sub
  ) {
    throw Error("ChatGPT identity verification failed.");
  }
  return {
    subject: claims.sub as string,
    email: typeof claims.email === "string" ? claims.email : undefined,
  };
}

export async function lockProfile<T>(
  action: () => Promise<T>,
  folder?: string,
): Promise<T> {
  const { dir, lock } = files();
  if (!folder) mkdirSync(dir, { recursive: true, mode: 0o700 });
  const target = folder ? path.join(folder, "arpeh-refresh.lock") : lock;
  const start = Date.now();
  for (;;) {
    try {
      writeFileSync(target, "", { flag: "wx", mode: 0o600 });
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      try {
        if (Date.now() - statSync(target).mtimeMs > 30_000)
          rmSync(target, { force: true });
      } catch (statError) {
        if ((statError as NodeJS.ErrnoException).code !== "ENOENT")
          throw statError;
      }
      if (Date.now() - start > 12_000)
        throw Error("ChatGPT is still renewing its connection. Try again.");
      await delay(100);
    }
  }
  try {
    return await action();
  } finally {
    rmSync(target, { force: true });
  }
}

function updatedTokens(tokens: Tokens, scope?: string, refresh?: string) {
  const granted = tokens.scope ?? scope ?? "";
  const renewable = tokens.refresh_token || refresh;
  if (
    !tokens.access_token ||
    !renewable ||
    typeof tokens.expires_in !== "number" ||
    !Number.isFinite(tokens.expires_in) ||
    tokens.expires_in <= 0 ||
    !granted.split(/\s+/).includes(PLAN_SCOPE)
  )
    throw Error("ChatGPT plan usage was unavailable or not granted.");
  return {
    access: tokens.access_token,
    refresh: renewable,
    expiry: Date.now() + tokens.expires_in * 1000,
    scope: granted,
  };
}

export async function finishChatGPTSignIn(
  query: URLSearchParams,
  fetcher = fetch,
) {
  if (
    !attempt ||
    query.get("state") !== attempt.state ||
    attempt.data.expires < Date.now()
  )
    throw Error("The ChatGPT sign-in expired. " + SIGN_IN);
  const { prior, ray, redirect, verifier, nonce } = attempt.data;
  attempt = undefined;
  if (query.has("error"))
    throw Error("ChatGPT sign-in was declined. " + SIGN_IN);
  const supplied = query.get("client_id"),
    client = prior?.client ?? supplied,
    code = query.get("code");
  if (
    !client ||
    client === "dynamic_agent_client" ||
    !code ||
    (supplied && supplied !== client)
  )
    throw Error("ChatGPT returned incomplete authorization.");
  const tokens = await exchange(
    {
      grant_type: "authorization_code",
      client_id: client,
      code,
      redirect_uri: redirect,
      code_verifier: verifier,
    },
    fetcher,
  );
  if (!tokens.id_token) throw Error("ChatGPT did not verify your account.");
  const account = await identity(tokens.id_token, client, nonce, fetcher);
  if (prior && account.subject !== prior.subject)
    throw Error("ChatGPT returned a different account.");
  const profile: Profile = {
    ...account,
    ...updatedTokens(tokens),
    client,
    idToken: tokens.id_token,
  };
  await lockProfile(async () => save(files().profile, profile));
  return ray;
}

export async function chatGPTAccessToken(fetcher = fetch) {
  const file = files().profile,
    current = read<Profile>(file);
  if (!current) throw Error(SIGN_IN);
  if (current.expiry > Date.now() + 60_000) return current.access;
  return lockProfile(async () => {
    const profile = read<Profile>(file);
    if (!profile) throw Error(SIGN_IN);
    if (profile.expiry > Date.now() + 60_000) return profile.access;
    const tokens = await exchange(
      {
        grant_type: "refresh_token",
        client_id: profile.client,
        refresh_token: profile.refresh,
      },
      fetcher,
    );
    const next = {
      ...profile,
      ...updatedTokens(tokens, profile.scope, profile.refresh),
    };
    save(file, next);
    return next.access;
  });
}

export async function chatGPTPlanModels(fetcher = fetch) {
  const token = await chatGPTAccessToken(fetcher);
  const response = await fetcher(OPENAI_RESOURCE + "/models", {
    headers: { Authorization: "Bearer " + token },
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
  if (!response.ok) throw Error("Could not read models for this ChatGPT plan.");
  const { models } = (await response.json()) as {
    models?: { slug?: unknown; display_name?: unknown; visibility?: unknown }[];
  };
  const options = (models ?? []).flatMap((m) =>
    typeof m.slug === "string" && m.visibility === "list"
      ? [
          {
            id: m.slug,
            name: typeof m.display_name === "string" ? m.display_name : m.slug,
          },
        ]
      : [],
  );
  if (!options.length)
    throw Error("This ChatGPT account returned no available models.");
  return options;
}
