import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { createInterface } from "node:readline";
import { isThinkingEffort, type ThinkingEffort } from "./provider.ts";

type Model = { id: string; name: string; efforts: ThinkingEffort[]; defaultEffort?: ThinkingEffort };
const require = createRequire(import.meta.url);
let cached: { until: number; models: Model[] } | undefined;
let loading: Promise<Model[]> | undefined;

/** One question to the signed-in Codex app server, which also renews its own sign-in. Nothing when it does not answer. */
export function askCodex(method: string, params: object, env: Record<string, string | undefined> = process.env, limitMs = 5000): Promise<any> {
  let command = "codex", args = ["app-server", "--stdio"];
  try {
    const entry = require.resolve("@openai/codex/bin/codex.js");
    command = process.execPath;
    args = [entry, ...args];
  } catch {}
  return new Promise(resolve => {
    const child = spawn(command, args, { stdio: ["pipe", "pipe", "ignore"], windowsHide: true, env: env as NodeJS.ProcessEnv });
    const lines = createInterface({ input: child.stdout });
    let settled = false;
    const finish = (result?: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      lines.close();
      child.stdin.end();
      child.kill();
      resolve(result);
    };
    const timeout = setTimeout(finish, limitMs);
    const send = (message: object) => child.stdin.write(JSON.stringify(message) + "\n");
    child.stdin.on("error", () => finish());
    child.once("error", () => finish());
    child.once("exit", () => finish());
    lines.on("line", line => {
      try {
        const message = JSON.parse(line);
        if (message.id === 1) {
          if (message.error) { finish(); return; }
          send({ method: "initialized", params: {} });
          send({ id: 2, method, params });
        } else if (message.id === 2) finish(message.result);
      } catch {}
    });
    send({ id: 1, method: "initialize", params: { clientInfo: { name: "apetown", title: "Apetown", version: "0.1.1" } } });
  });
}

async function readCatalog(): Promise<Model[]> {
  const result = await askCodex("model/list", { limit: 100 });
  const data = Array.isArray(result?.data) ? result.data : [];
  return data.flatMap((model: { model?: unknown; displayName?: unknown; hidden?: boolean; defaultReasoningEffort?: unknown; supportedReasoningEfforts?: { reasoningEffort?: unknown }[] }) =>
    typeof model.model === "string" && !model.hidden ? [{
      id:model.model, name:typeof model.displayName === "string" ? model.displayName : model.model,
      efforts:(model.supportedReasoningEfforts ?? []).map(entry => entry.reasoningEffort).filter(isThinkingEffort),
      defaultEffort:isThinkingEffort(model.defaultReasoningEffort) ? model.defaultReasoningEffort : undefined,
    }] : []);
}

export async function codexModels(refresh = false): Promise<Model[]> {
  if (!refresh && cached && cached.until > Date.now()) return cached.models;
  if (!loading) loading = readCatalog().then(models => {
    cached = { models, until: Date.now() + (models.length ? 300_000 : 30_000) };
    return models;
  }).finally(() => { loading = undefined; });
  return loading;
}
