/** People a workspace is shared with (owner 10 Dec): the owner adds a person by name and gives them a personal link.
 * Opening the link on the board's Tailscale address signs that browser in as that person, for that workspace only:
 * they see its board, write to its agents and answer its decisions, and their messages carry their name. */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { LOOPBACK } from "./project-port.ts";

export type Person = { id: string; name: string; token: string; at: string };
export type Member = { workspace: string; person: Person };
type Store = Record<string, Person[]>;

export const MEMBER_COOKIE = "arpeh_member";
/** Set by the server only, after it recognised the person's cookie; a header of this name sent by a client is dropped. */
export const MEMBER_HEADER = "x-arpeh-member";
export const JOIN_ROUTE = /^\/join\/([A-Za-z0-9_-]{32})$/;
export const PEOPLE_ROUTE = /^\/api\/rays\/([a-z0-9][a-z0-9-]{0,63})\/people$/;
const TS_HOST = /^(?:[a-z0-9-]+\.)+ts\.net$/i;

const file = (dir: string) => path.join(dir, "people.json");
function read(dir: string): Store {
  try { const v = JSON.parse(readFileSync(file(dir), "utf8")); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; }
}
function write(dir: string, store: Store) {
  mkdirSync(dir, { recursive: true });
  const tmp = file(dir) + "." + process.pid + ".tmp";
  writeFileSync(tmp, JSON.stringify(store, null, 2) + "\n", { mode: 0o600 });
  renameSync(tmp, file(dir));
}

export const listPeople = (dir: string, workspace: string): Person[] => read(dir)[workspace] ?? [];

export function addPerson(dir: string, workspace: string, name: unknown): Person {
  const clean = typeof name === "string" ? name.replace(/[\u0000-\u001f\u007f]/g, " ").trim() : "";
  if (!clean || clean.length > 60) throw Error("Enter a name of up to 60 characters.");
  const store = read(dir), people = store[workspace] ?? [];
  if (people.some(p => p.name.toLowerCase() === clean.toLowerCase())) throw Error(clean + " is already in this workspace.");
  if (people.length >= 50) throw Error("A workspace holds up to 50 people.");
  const person: Person = { id: randomBytes(6).toString("hex"), name: clean, token: randomBytes(24).toString("base64url"), at: new Date().toISOString() };
  store[workspace] = [...people, person];
  write(dir, store);
  return person;
}

export function removePerson(dir: string, workspace: string, id: unknown) {
  const store = read(dir), people = store[workspace] ?? [];
  if (!people.some(p => p.id === id)) throw Error("This person is not in the workspace.");
  store[workspace] = people.filter(p => p.id !== id);
  write(dir, store);
}

const digest = (value: string) => createHash("sha256").update(value).digest();
export function personByToken(dir: string, token: string): Member | null {
  if (!/^[A-Za-z0-9_-]{32}$/.test(token)) return null;
  const asked = digest(token);
  let found: Member | null = null;
  for (const [workspace, people] of Object.entries(read(dir))) for (const person of people)
    if (timingSafeEqual(asked, digest(person.token))) found = { workspace, person };
  return found;
}

/** Owner 10 Dec: links that open from any network. Tailscale Funnel publishes the board on this port; the server lets a
 * request from the public internet in only as a person of a workspace whose owner switched public links on. */
export const PUBLIC_PORT = 8443;
const publicFile = (dir: string) => path.join(dir, "people-public.json");
function readPublic(dir: string): Record<string, boolean> {
  try { const v = JSON.parse(readFileSync(publicFile(dir), "utf8")); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; }
}
export const publicLinks = (dir: string, workspace: string) => readPublic(dir)[workspace] === true;
/** Returns how many workspaces have public links on afterwards. */
export function setPublicLinks(dir: string, workspace: string, on: boolean) {
  const all = readPublic(dir);
  if (on) all[workspace] = true; else delete all[workspace];
  mkdirSync(dir, { recursive: true });
  const tmp = publicFile(dir) + "." + process.pid + ".tmp";
  writeFileSync(tmp, JSON.stringify(all, null, 2) + "\n", { mode: 0o600 });
  renameSync(tmp, publicFile(dir));
  return Object.keys(all).length;
}
/** A request that came from the public internet is let in only for a workspace with public links on. */
export const linkAllowed = (dir: string, workspace: string, fromInternet: boolean) => !fromInternet || publicLinks(dir, workspace);

async function switchPublicLinks(dir: string, workspace: string, on: boolean, port: number) {
  const ts = (args: string[]) => new Promise<{ ok: boolean; out: string }>(resolve => execFile(process.env.TAILSCALE_BIN || "tailscale", args,
    { timeout: 15000, encoding: "utf8", windowsHide: true }, (error, stdout, stderr) => resolve({ ok: !error, out: (String(stdout ?? "") + String(stderr ?? "")).trim() })));
  if (on) {
    const r = await ts(["funnel", "--bg", "--https=" + PUBLIC_PORT, "http://" + LOOPBACK + ":" + port]);
    if (!r.ok) throw Error("Tailscale did not open the board to the internet: " + (r.out.slice(0, 300) || "no answer within 15 seconds"));
    setPublicLinks(dir, workspace, true);
  } else if (setPublicLinks(dir, workspace, false) === 0) await ts(["funnel", "--https=" + PUBLIC_PORT, "off"]);
  tailscale = undefined;
}

/** A person's link works only through the board's Tailscale address: Tailscale forwards from this computer itself. */
export function throughTailscale(host: string | undefined, peer: string | undefined) {
  return !!host && TS_HOST.test(host.replace(/:\d+$/, "")) && !!peer && [LOOPBACK, "::1", "::ffff:" + LOOPBACK].includes(peer);
}

export function memberOfRequest(dir: string, host: string | undefined, cookie: string | undefined, peer: string | undefined): Member | null {
  if (!throughTailscale(host, peer)) return null;
  const token = cookie?.split(/;\s*/).find(part => part.startsWith(MEMBER_COOKIE + "="))?.slice(MEMBER_COOKIE.length + 1) ?? "";
  return token ? personByToken(dir, token) : null;
}

export const joinCookie = (token: string) => MEMBER_COOKIE + "=" + token + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=31536000";

/** What a person may ask for: their own workspace's pages and data, a message to its agents, an answer to its decisions.
 * Everything else (other workspaces, settings, subscriptions, the people list itself) stays the owner's. */
export function memberMay(workspace: string, method: string, p: string, query: URLSearchParams): boolean {
  const own = (prefix: string) => p === prefix + workspace || p.startsWith(prefix + workspace + "/");
  if (PEOPLE_ROUTE.test(p)) return false;
  if (method === "GET" || method === "HEAD") {
    if (own("/board/p/") || own("/api/rays/") || own("/api/board/project/")) return true;
    if (p.startsWith("/board/vendor/") || ["/board/notifications.js", "/board/sw.js", "/board/manifest.webmanifest", "/board/icon.svg", "/api/board/themes", "/api/board/projects"].includes(p)) return true;
    if (p === "/api/board/subscription-usage") return query.get("workspace") === workspace;
    if (p === "/api/decisions/image") return query.get("ray") === workspace;
    return false;
  }
  if (method !== "POST") return false;
  if (p === "/api/board/page-token" || p === "/api/decisions/answer") return true; // the answer's workspace is checked on its body
  return new RegExp("^/api/rays/" + workspace + "/(?:projects/[a-z0-9-]+/chat|chats/[a-z0-9-]+)$").test(p);
}

export const memberName = (req: Request) => { try { return decodeURIComponent(req.headers.get(MEMBER_HEADER) ?? "").slice(0, 60) || undefined; } catch { return undefined; } };

let tailscale: { at: number; host: string | null; served: boolean; funnel: boolean } | undefined;
/** This computer's Tailscale name, and whether Tailscale already serves the board there. */
export function tailscaleAddress(port: number): Promise<{ host: string | null; served: boolean; funnel: boolean }> {
  if (tailscale && Date.now() - tailscale.at < 60_000) return Promise.resolve(tailscale);
  const run = (args: string[]) => new Promise<string>(resolve => execFile(process.env.TAILSCALE_BIN || "tailscale", args,
    { timeout: 8000, encoding: "utf8", windowsHide: true }, (error, stdout) => resolve(error ? "" : String(stdout))));
  return Promise.all([run(["status", "--json"]), run(["serve", "status", "--json"])]).then(([status, serve]) => {
    let host: string | null = null, served = false, funnel = false;
    try { host = String(JSON.parse(status).Self.DNSName).replace(/\.$/, "") || null; } catch {}
    try { served = !!host && String(JSON.parse(serve).Web?.[host + ":443"]?.Handlers?.["/"]?.Proxy ?? "").replace(/\/$/, "").endsWith(":" + port); } catch {}
    try { const s = JSON.parse(serve), key = host + ":" + PUBLIC_PORT; funnel = !!host && s.AllowFunnel?.[key] === true && String(s.Web?.[key]?.Handlers?.["/"]?.Proxy ?? "").replace(/\/$/, "").endsWith(":" + port); } catch {}
    return tailscale = { at: Date.now(), host, served, funnel };
  });
}

/** The owner's people list for one workspace: GET lists with links, POST adds or removes. Never answered to a person. */
export async function handlePeople(req: Request, dir: string, workspace: string, port: number, trusted: boolean): Promise<Response> {
  const answer = async () => {
    const { host, served, funnel } = await tailscaleAddress(port), open = publicLinks(dir, workspace);
    return Response.json({ host, served, public: { on: open, reachable: funnel, port: PUBLIC_PORT }, people: listPeople(dir, workspace).map(p => ({ id: p.id, name: p.name, at: p.at,
      path: "/join/" + p.token, link: host ? "https://" + host + (open ? ":" + PUBLIC_PORT : "") + "/join/" + p.token : null })) }, { headers: { "cache-control": "no-store" } });
  };
  if (req.method === "GET") return answer();
  if (req.method !== "POST" || !trusted) return Response.json({ error: "Forbidden" }, { status: 403 });
  try {
    const body = await req.json().catch(() => null) as { action?: unknown; name?: unknown; id?: unknown; on?: unknown } | null;
    if (body?.action === "add") addPerson(dir, workspace, body.name);
    else if (body?.action === "remove") removePerson(dir, workspace, body.id);
    else if (body?.action === "public") await switchPublicLinks(dir, workspace, body.on === true, port);
    else throw Error("Unknown action.");
    return answer();
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 400 }); }
}
