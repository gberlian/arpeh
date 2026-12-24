/** GET /api/rays/<ray>/roles: the project's roles and the models a role can use. POST {role, model} (or
 * {role, provider:"chatgpt"}, or {role, remove:true}) sets one, owner only. The model list comes from the relay's
 * catalog when it answers, else a short built-in list, so the page works without the relay too. */
import path from "node:path";
import { existsSync } from "node:fs";
import { readRoles, setRole, type RoleSpec } from "./roles.ts";
import { CODEX_DEFAULT, legacyGPT } from "./provider.ts";

export type RoleModel = { id: string; name: string; provider: "claude" | "codex" | "chatgpt" };
const FALLBACK: RoleModel[] = [
  { id: "claude-opus-5-5", name: "Claude Opus 5.5", provider: "claude" },
  { id: "claude-sonnet-5-6", name: "Claude Sonnet 5.6", provider: "claude" },
  { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", provider: "claude" },
  { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", provider: "claude" },
  { id:"codex:" + CODEX_DEFAULT, name:CODEX_DEFAULT + " (Codex)", provider:"codex" },
];
let cache: { at: number; models: RoleModel[] } | null = null;
export async function catalog(url: string): Promise<RoleModel[]> {
  if (cache && Date.now() - cache.at < 10 * 60_000) return cache.models;
  let models = FALLBACK;
  if (url) try {
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const rows = ((await r.json()) as any)?.models;
    if (Array.isArray(rows)) {
      const got = rows.flatMap((m: any): RoleModel[] => typeof m?.id !== "string" ? [] : /^claude-/.test(m.id) ? [{ id: m.id, name: String(m.name ?? m.id), provider: "claude" as const }]
        : m.id.startsWith("codex:") && !legacyGPT(m.id.slice(6)) ? [{ id: m.id, name: String(m.name ?? m.id) + " (Codex)", provider: "codex" as const }] : []);
      if (got.length) models = got;
    }
  } catch {}
  cache = { at: Date.now(), models };
  return models;
}
export const roleView = (roles: Record<string, RoleSpec>) => Object.entries(roles).map(([role, s]) => s.provider === "external"
  ? { role, provider: "chatgpt", model: "chatgpt", builtIn: false, workers: s.workers }
  : { role, provider: s.provider, model: s.provider === "codex" ? "codex:" + s.model : s.model, builtIn: true });

export async function handleRolesApi(req: Request, root: string, owner: () => boolean, modelsUrl = process.env.RAY_BOARD_MODELS_URL ?? ""): Promise<Response | null> {
  const m = /^\/api\/rays\/([\w-]+)\/roles$/.exec(new URL(req.url).pathname);
  if (!m) return null;
  const json = (d: unknown, status = 200) => Response.json(d, { status, headers: { "cache-control": "no-store" } });
  const dir = path.join(root, m[1]!);
  if (!existsSync(dir)) return json({ error: "no such project" }, 404);
  try {
    if (req.method === "POST" || req.method === "PUT") {
      if (!owner()) return json({ error: "owner only" }, 403);
      const b = await req.json().catch(() => null) as any;
      // One role: {role, model} | {role, provider:"chatgpt"} | {role, remove:true}. Several: {roles:{name: {model} | null}}.
      const changes: [string, any][] = b && b.roles && typeof b.roles === "object" && !Array.isArray(b.roles) ? Object.entries(b.roles) : b && typeof b.role === "string" ? [[b.role, b.remove ? null : b]] : [];
      if (!changes.length) return json({ error: "role required" }, 400);
      const models = await catalog(modelsUrl);
      for (const [, c] of changes) {
        if (c === null) continue;
        if (Array.isArray(c) || c.model === "chatgpt") continue;
        if (c.provider !== "chatgpt" && !models.some((x) => x.id === c.model || x.id === "codex:" + c.model && c.provider === "codex")) return json({ error: `model is not in the list: ${c.model}` }, 400);
      }
      for (const [role, c] of changes) setRole(dir, role, c === null ? null : Array.isArray(c) || c.model === "chatgpt" ? { provider: "chatgpt" } : { provider: c.provider, model: c.model });
    } else if (req.method !== "GET") return json({ error: "method not allowed" }, 405);
    return json({ roles: roleView(readRoles(dir)), models: await catalog(modelsUrl) });
  } catch (e) { return json({ error: e instanceof Error ? e.message : String(e) }, 400); }
}
