/** Owner-only, read-only links. Both ends are selected in the installation, never by
 * repository files, process discovery, a client URL, a port or a matching project name. */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { installDir } from './config.ts';
import { remoteBoards } from './remote-boards.ts';

export type ServiceBinding = {
  workspace: string; project: string; id: string; label: string;
  host: 'server'; manager: 'arpeh' | 'bgrun'; scope: string; name: string;
  site?: string; serverOnly?: boolean; dashboardProject?: string;
};
const slug = /^[a-z0-9][a-z0-9-]{0,80}$/;
const service = /^[a-zA-Z0-9][\w.-]{0,127}$/;
const valid = (v: unknown, re: RegExp) => typeof v === 'string' && re.test(v);
export function serviceBindings(workspace: string, project?: string, dir = installDir()): ServiceBinding[] {
  let rows: ServiceBinding[];
  try { rows = JSON.parse(readFileSync(path.join(dir, 'service-bindings.json'), 'utf8')); }
  catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []; throw Error('Cannot read service bindings.'); }
  if (!Array.isArray(rows)) throw Error('Invalid service bindings.');
  const seen = new Set<string>();
  return rows.filter(b => b?.workspace === workspace && (!project || b.project === project)).map(b => {
    if (!valid(workspace, slug) || !valid(b.project, slug) || !valid(b.id, slug) || seen.has(b.id) ||
        !valid(b.scope, slug) || !valid(b.name, service) || !valid(b.label, /^[\w .&()-]{1,80}$/) ||
        b.host !== 'server' || !['arpeh','bgrun'].includes(b.manager) ||
        (b.dashboardProject !== undefined && !valid(b.dashboardProject, slug)) ||
        (b.site !== undefined && !valid(b.site, /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\/?$/))) throw Error('Invalid service binding.');
    seen.add(b.id);
    return b;
  });
}

// Refuse redirects, credentials and non-loopback hosts. No incoming headers or cookies travel to the bridge.
function bridge(dir: string) {
  const boards = remoteBoards(dir).filter(b => b.name === 'server');
  const url = boards.length === 1 ? boards[0]!.url : '';
  if (!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(url)) return null;
  try {
    const settings = JSON.parse(readFileSync(path.join(dir,'settings.json'),'utf8'));
    if ([settings.port,settings.sharePort,settings.publicBoard?.port].includes(Number(new URL(url).port))) return null;
  } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') return null; }
  return url;
}
async function read(origin: string | null, route: string) {
  if (!origin) throw Error('No private bridge.');
  const res = await fetch(origin + route, { method:'GET', redirect:'error', credentials:'omit', cache:'no-store', signal:AbortSignal.timeout(2300) });
  if (!res.ok || !res.body || !res.headers.get('content-type')?.includes('application/json')) throw Error('Server unavailable.');
  const reader = res.body.getReader(), decoder = new TextDecoder();
  let text = '', bytes = 0;
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 512 * 1024) throw Error('Oversize server response.');
      text += decoder.decode(value, {stream:true});
    }
    return JSON.parse(text + decoder.decode());
  } finally { await reader.cancel().catch(() => {}); }
}
type RemoteRow = {name:string; managed:boolean; status:string; pid?:number; address?:string; separateLogs?:boolean};
async function inventory(origin: string | null, scope: string): Promise<RemoteRow[] | null> {
  try {
    const data = await read(origin, '/api/board/shared/services?project=' + scope);
    const rows = data.projects.find((g: {ray:string}) => g.ray === scope)?.services ?? [];
    return Array.isArray(rows) ? rows : null;
  } catch { return null; }
}
function match(b: ServiceBinding, list: RemoteRow[] | null) {
  const found = list?.filter(r => r?.name === b.name);
  if (found?.length === 1 && found[0]?.managed === (b.manager === 'arpeh')) return found[0];
}
const unavailable = 'Server unavailable. Check the private bridge.';
function statusRow(b: ServiceBinding, list: RemoteRow[] | null) {
  const row = match(b,list);
  const status = row && ['running','stopped','crashed','starting'].includes(row.status) ? row.status : 'unknown';
  const port = /^http:\/\/(?:localhost|127\.0\.0\.1):(\d{1,5})\/?$/.exec(row?.address ?? '')?.[1];
  // Never send server loopback links, process arguments, environment or raw responses to the browser.
  return { host:b.host, binding:b.id, project:b.project, name:b.name, label:b.label, status, manager:b.manager,
    port:port ? Number(port) : null, pid:Number.isSafeInteger(row?.pid) ? row!.pid : null,
    separateLogs:b.manager === 'bgrun' || row?.separateLogs !== false, address:b.site ?? null,
    checkedAt:new Date().toISOString(), issue:status !== 'unknown' ? null : list ? 'Bound service not found or changed.' : unavailable };
}
export async function remoteServices(ray: string, project?: string, dir = installDir()) {
  const bindings = serviceBindings(ray,project,dir);
  if (!bindings.length) return [];
  const origin = bridge(dir), scopes = new Map<string,ReturnType<typeof inventory>>();
  return Promise.all(bindings.map(async b => {
    if (!scopes.has(b.scope)) scopes.set(b.scope,inventory(origin,b.scope));
    const row = statusRow(b,await scopes.get(b.scope)!);
    // An optional private board project, never the server's own localhost app address.
    const dashboard = b.dashboardProject && origin && !row.issue ? `${origin}/board/p/${b.scope}?project=${b.dashboardProject}` : null;
    return {...row,dashboard};
  }));
}

// Drop whole credential-bearing lines (including multiline key material), not just the first word of a value.
export function safeLogTail(text: string) {
  const cleaned = text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,'').replace(/-----BEGIN [^-]+-----[\s\S]*?(?:-----END [^-]+-----|$)/g,'[redacted]');
  const sensitive = /authorization|bearer\s|cookie|password|passwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|session[_-]?id|credential|client[_-]?id|\bBasic\s+|\b(?:pass|jwt|otp|pin)\b["']?\s*[:=]|\b(?:key|pwd|auth|signature|login)\b["']?\s*[:=]|:\/\/[^\s/]+@|[?&][^\s=]+=|\d{6,}:[\w-]{16,}|\b(?:sk-|ghp_|github_pat_|xox[baprs]-)|[\w+\/-]{32,}|\beyJ[\w-]*\./i;
  return cleaned.split(/\r\n?|\n/).slice(-100).map(line => sensitive.test(line) ? '[redacted]' : line).join('\n').slice(-32768);
}
const json = (body:unknown,status=200) => Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
export async function remoteServiceResponse(req:Request, privateOwner:boolean, dir=installDir()) {
  const url = new URL(req.url);
  if (!privateOwner || req.headers.has('x-arpeh-member') || (req.headers.has('sec-fetch-site') && req.headers.get('sec-fetch-site') !== 'same-origin') ||
      (req.headers.has('origin') && req.headers.get('origin') !== url.origin)) return json({error:'Forbidden'},403);
  if (req.method !== 'GET') return json({error:'Read only.'},405);
  const parts = /^\/api\/rays\/([a-z0-9-]+)\/remote-services(?:\/([a-z0-9-]+)\/logs)?$/.exec(url.pathname);
  if (!parts) return json({error:'Not found.'},404);
  const [,ray,id] = parts;
  try {
    if (!id && !url.search) return json({services:await remoteServices(ray!,undefined,dir)});
    const stream = url.searchParams.get('stream');
    if (!id || [...url.searchParams].length !== 1 || !['stdout','stderr','history'].includes(stream ?? '')) return json({error:'Invalid request.'},400);
    const b = serviceBindings(ray!,undefined,dir).find(x => x.id === id);
    if (!b) return json({error:'No such binding.'},404);
    const origin = bridge(dir);
    const state = statusRow(b,await inventory(origin,b.scope));
    if (state.issue) return json({error:state.issue},503);
    const data = await read(origin,`/api/rays/${b.scope}/services/${b.name}/logs?stream=${stream}`);
    if (typeof data.output !== 'string') throw Error();
    return json({output:safeLogTail(data.output),status:state,notice:data.notice ? 'Earlier output is in History.' : ''});
  } catch { return json({error:unavailable},503); }
}

export function remoteServiceHint(ray:string,project?:string,dir=installDir()) {
  try {
    const bindings = serviceBindings(ray,project,dir);
    return bindings.length ? 'Server · live: ' + bindings.map(b => `${b.label} (${b.project}, ${b.name}${b.serverOnly ? ', server only' : ''})`).join('; ') + '. Read board_status for current host status. A missing Mac process or disconnected bridge is not an outage. Never start a duplicate.' : '';
  } catch { return 'Service bindings unreadable. Do not start a duplicate.'; }
}
export async function remoteStatusText(ray:string,project?:string,dir=installDir()) {
  try {
    const rows = await remoteServices(ray,project,dir);
    return rows.map(r => `Server · live · ${r.label} (${r.project}, ${r.name}): ${r.status}${r.pid ? ' PID '+r.pid : ''}${r.issue ? ' — '+r.issue : ''}, checked ${r.checkedAt}. Never start a duplicate.\n`).join('');
  } catch { return 'Server status unknown. Check bindings; never start a duplicate.\n'; }
}
