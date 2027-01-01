import { listSubscriptions } from "./harness/subscriptions.ts";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import {
  chatGPTPlanModels,
  chatGPTPlanProfile,
  finishChatGPTSignIn,
  startChatGPTSignIn,
} from "./harness/chatgpt-plan.ts";
import {
  CLAUDE_DEFAULT,
  currentGPTModel,
  legacyGPT,
  readConfig,
  usesChatGPTPlan,
  RELAY,
  type HarnessConfig,
} from "./harness/provider.ts";
import { atomicWrite } from "./harness/tasks.ts";
import { workspacePool } from "./harness/chat-models.ts";
import {
  applySubscriptionEnv,
  subscriptionInUse,
  useSubscription,
} from "./harness/subscriptions.ts";
import { fileURLToPath } from "node:url";
import { type Connection } from "./harness/provider.ts";
import { harnessFile } from "./harness-routes.ts";

export const CHATGPT_PLAN_ROUTE =
  /^\/api\/rays\/([a-z0-9][a-z0-9-]{0,63})\/chatgpt-plan$/;

function status(root: string, ray: string, local: boolean) {
  const cfg = readConfig(root, ray);
  const allowed = workspacePool(ray, "codex")?.includes("own") ?? true;
  const plan = allowed ? chatGPTPlanProfile() : null;
  return {
    provider: cfg?.provider,
    available: !!cfg,
    active:
      !!plan?.connected &&
      cfg?.provider === "codex" &&
      subscriptionInUse("codex", ray) === "own",
    local: local && allowed,
    ...plan,
  };
}
type ClaudeCheck = (
  cfg: HarnessConfig,
  root: string,
  ray: string,
) => Promise<Connection>;
async function checkSelectedClaude(
  cfg: HarnessConfig,
  root: string,
  ray: string,
): Promise<Connection> {
  // Select the same credentials as a turn, without changing the server's shared environment.
  const child = Bun.spawn(
    [
      process.execPath,
      fileURLToPath(new URL("./harness/check-connection.ts", import.meta.url)),
      JSON.stringify(cfg),
      ray,
    ],
    {
      env: applySubscriptionEnv(
        {
          ...process.env,
          APETOWN_PIN_SUBSCRIPTIONS: "1",
          APETOWN_CLAUDE_SUBSCRIPTION: subscriptionInUse("claude", ray),
        },
        ray,
      ),
      cwd: process.cwd(),
      stdin: "ignore",
      stdout: "pipe",
      stderr: "ignore",
      signal: AbortSignal.timeout(25000),
    },
  );
  return JSON.parse(await new Response(child.stdout).text());
}
async function setMode(
  root: string,
  ray: string,
  mode: "claude" | "direct",
  check: ClaudeCheck = checkSelectedClaude,
) {
  if (
    mode === "direct" &&
    workspacePool(ray, "codex")?.includes("own") === false
  )
    throw Error("This workspace cannot use the board's ChatGPT subscription.");
  const models =
    mode === "direct"
      ? (await chatGPTPlanModels()).filter((model) => !legacyGPT(model.id))
      : [];
  if (mode === "direct" && !models.length)
    throw Error("This ChatGPT plan did not offer a current GPT model.");
  const cfg = readConfig(root, ray);
  const file = harnessFile(root, ray);
  if (!cfg && existsSync(file))
    throw Error(
      "The workspace AI settings could not be read. Repair them before reconnecting.",
    );
  const current = !cfg
    ? null
    : cfg.provider === "claude"
      ? "claude"
      : usesChatGPTPlan(cfg)
        ? "direct"
        : "codex";
  if (current === mode) {
    if (mode === "direct" && subscriptionInUse("codex", ray) !== "own")
      useSubscription("codex", "own", ray);
    return;
  }
  const fields = cfg ?? { workflow: "delivery" as const };
  const codexModel = currentGPTModel(
    cfg && current === "codex" && !/^claude/i.test(cfg.model)
      ? cfg.model
      : cfg?.codexModelBeforePlan,
  );
  let next: HarnessConfig;
  if (mode === "claude") {
    next = {
      ...fields,
      provider: "claude",
      auth: RELAY ? "relay" : "oauth",
      model: CLAUDE_DEFAULT,
      effort: undefined,
      codexModelBeforePlan: codexModel,
    };
    const connection = await check({ ...next, effort: "low" }, root, ray);
    if (!connection.ok)
      throw Error(
        "Could not use the selected Claude subscription. " + connection.detail,
      );
    if (JSON.stringify(readConfig(root, ray)) !== JSON.stringify(cfg))
      throw Error(
        "The workspace connection changed while Claude was connecting. Try again.",
      );
  } else if (mode === "direct") {
    next = {
      ...fields,
      provider: "codex",
      auth: "chatgpt-plan",
      effort: undefined,
      codexModelBeforePlan: codexModel,
      model:
        models.find((model) => model.id === codexModel)?.id ?? models[0]!.id,
    };
  } else {
    throw Error("Unknown connection.");
  }
  if (!cfg) {
    const dir = path.dirname(file);
    if (!existsSync(dir)) mkdirSync(dir, { mode: 0o700 });
    if (existsSync(file))
      throw Error("The workspace connection changed. Try again.");
  }
  atomicWrite(file, JSON.stringify(next, null, 2) + "\n");
  if (mode === "direct" && subscriptionInUse("codex", ray) !== "own")
    useSubscription("codex", "own", ray);
}

export async function handleChatGPTPlan(
  req: Request,
  root: string,
  names: string[],
  port: number,
  trusted: boolean,
  local = true,
  check: ClaudeCheck = checkSelectedClaude,
) {
  const ray = CHATGPT_PLAN_ROUTE.exec(new URL(req.url).pathname)?.[1];
  if (!ray || !names.includes(ray))
    return Response.json({ error: "Workspace not found." }, { status: 404 });
  if (req.method === "GET") return Response.json(status(root, ray, local));
  if (req.method !== "POST")
    return new Response("Method not allowed", { status: 405 });
  if (!trusted) return Response.json({ error: "Forbidden" }, { status: 403 });
  const body = await req.json().catch(() => null);
  try {
    if (body?.action === "connect") {
      if (workspacePool(ray, "codex")?.includes("own") === false)
        return Response.json(
          { error: "The board subscription is not shared here." },
          { status: 403 },
        );
      if (!local)
        return Response.json(
          {
            error: "Open the private board on 127.0.0.1 to authorize ChatGPT.",
          },
          { status: 403 },
        );
      return Response.json({ url: startChatGPTSignIn(ray, port) });
    }
    // Owner 10 Dec: the Codex program is no longer an option for running GPT.
    if (body?.action === "codex")
      return Response.json(
        { error: "The Codex connection is no longer offered. Choose ChatGPT." },
        { status: 400 },
      );
    if (body?.action !== "direct" && body?.action !== "claude")
      return Response.json(
        { error: "Unknown connection action." },
        { status: 400 },
      );
    await setMode(root, ray, body.action, check);
    return Response.json(status(root, ray, local));
  } catch (error) {
    return Response.json({ error: (error as Error).message }, { status: 409 });
  }
}

export async function chatGPTPlanCallback(
  query: URLSearchParams,
  root: string,
  names: string[],
) {
  const headers = { "referrer-policy": "no-referrer" };
  let ray: string;
  try {
    ray = await finishChatGPTSignIn(query);
  } catch (error) {
    return new Response((error as Error).message, { status: 400, headers });
  }
  let mode = "connected";
  // Owner 1 Jan: signing in adds a subscription. A workspace that runs on Claude stays on Claude, unless nothing can
  // answer it there: a new installation starts on Claude before anyone has signed in.
  const keepsClaude = async () => {
    if (readConfig(root, ray)?.provider !== "claude") return false;
    if (RELAY) return true;
    const { accounts, customUrls } = await listSubscriptions(ray);
    return (
      accounts.some((a) => a.provider === "claude" && a.signedIn) ||
      customUrls.some((u) => u.providers.includes("claude"))
    );
  };
  if (names.includes(ray) && !(await keepsClaude())) {
    try {
      await setMode(root, ray, "direct");
      mode = "direct";
    } catch {
      /* The account is connected. Enabling it can be retried in Settings. */
    }
  }
  return new Response(null, {
    status: 303,
    headers: {
      ...headers,
      location:
        "/board/p/" +
        encodeURIComponent(ray) +
        "?" +
        new URLSearchParams({ workspaceSettings: "1", gpt: mode }),
    },
  });
}
