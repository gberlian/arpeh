import { chatGPTPlanModels, chatGPTPlanProfile, finishChatGPTSignIn, startChatGPTSignIn } from "./harness/chatgpt-plan.ts";
import { CLAUDE_DEFAULT, currentGPTModel, legacyGPT, readConfig, testConnection, usesChatGPTPlan, RELAY, type HarnessConfig } from "./harness/provider.ts";
import { atomicWrite } from "./harness/tasks.ts";
import { runningTurns } from "./harness/project-chats.ts";
import { harnessFile } from "./harness-routes.ts";

export const CHATGPT_PLAN_ROUTE = /^\/api\/rays\/([a-z0-9][a-z0-9-]{0,63})\/chatgpt-plan$/;

function status(root: string, ray: string, local: boolean) {
  const cfg = readConfig(root, ray);
  return {
    provider:cfg?.provider, available:!!cfg, active:!!cfg && usesChatGPTPlan(cfg),
    local, ...chatGPTPlanProfile(),
  };
}
async function setMode(root: string, ray: string, mode: "claude" | "direct" | "codex", check = testConnection) {
  const models = mode === "direct" ? (await chatGPTPlanModels()).filter(model => !legacyGPT(model.id)) : [];
  if (mode === "direct" && !models.length) throw Error("This ChatGPT plan did not offer a current GPT model.");
  const cfg = readConfig(root, ray);
  if (!cfg) throw Error("Connect an AI account to this workspace first.");
  const direct = usesChatGPTPlan(cfg);
  const current = cfg.provider === "claude" ? "claude" : direct ? "direct" : "codex";
  if (current === mode) return;
  if (runningTurns(root, ray).length) throw Error("Wait for the current replies to finish before switching.");
  const { codexModelBeforePlan, ...fields } = cfg;
  const codexModel = currentGPTModel(current === "codex" && !/^claude/i.test(cfg.model) ? cfg.model : codexModelBeforePlan);
  let next: HarnessConfig;
  if (mode === "claude") {
    next = { ...fields, provider:"claude", auth:RELAY ? "relay" : "oauth", model:CLAUDE_DEFAULT, effort:undefined, codexModelBeforePlan:codexModel };
    const connection = await check(next, 20_000);
    if (!connection.ok) throw Error("Could not use the local Claude subscription. " + connection.detail);
    if (runningTurns(root, ray).length || JSON.stringify(readConfig(root, ray)) !== JSON.stringify(cfg))
      throw Error("The workspace changed while Claude was connecting. Try again when it is idle.");
  } else if (mode === "direct") {
    next = { ...fields, provider:"codex", auth:"chatgpt-plan", effort:undefined, codexModelBeforePlan:codexModel,
      model:models.find(model => model.id === codexModel)?.id ?? models[0]!.id };
  } else {
    next = { ...fields, provider:"codex", auth:"oauth", effort:undefined, model:codexModel };
  }
  atomicWrite(harnessFile(root, ray), JSON.stringify(next, null, 2) + "\n");
}

export async function handleChatGPTPlan(req: Request, root: string, names: string[], port: number, trusted: boolean, local = true, check = testConnection) {
  const ray = CHATGPT_PLAN_ROUTE.exec(new URL(req.url).pathname)?.[1];
  if (!ray || !names.includes(ray)) return Response.json({ error:"Workspace not found." }, { status:404 });
  if (req.method === "GET") return Response.json(status(root, ray, local));
  if (req.method !== "POST") return new Response("Method not allowed", { status:405 });
  if (!trusted) return Response.json({ error:"Forbidden" }, { status:403 });
  const body = await req.json().catch(() => null);
  try {
    if (body?.action === "connect") {
      if (!local) return Response.json({ error:"Open the board on the Mac to authorize ChatGPT." }, { status:403 });
      return Response.json({ url:startChatGPTSignIn(ray, port) });
    }
    // Owner 10 Dec: the board's own ChatGPT connection is the only ChatGPT option; the Codex program is no longer offered.
    if (body?.action === "codex") return Response.json({ error:"The Codex connection is no longer offered. Choose ChatGPT." }, { status:400 });
    if (body?.action !== "direct" && body?.action !== "claude") return Response.json({ error:"Unknown connection action." }, { status:400 });
    await setMode(root, ray, body.action, check);
    return Response.json(status(root, ray, local));
  } catch (error) {
    return Response.json({ error:(error as Error).message }, { status:409 });
  }
}

export async function chatGPTPlanCallback(query: URLSearchParams, root: string, names: string[]) {
  const headers = { "referrer-policy":"no-referrer" };
  let ray: string;
  try { ray = await finishChatGPTSignIn(query); }
  catch (error) { return new Response((error as Error).message, { status:400, headers }); }
  let mode = "connected";
  if (names.includes(ray)) {
    try { await setMode(root, ray, "direct"); mode = "direct"; }
    catch { /* The account is connected. Enabling it can be retried in Settings. */ }
  }
  return new Response(null, {
    status:303, headers:{ ...headers, location:"/board/p/" + encodeURIComponent(ray) + "?" + new URLSearchParams({ workspaceSettings:"1", gpt:mode }) },
  });
}
