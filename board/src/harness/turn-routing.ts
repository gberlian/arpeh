import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { home, installDir } from '../config.ts';
import { profiles, type Profile } from './chat-models.ts';
import { customModel, customUrl, isCustomId } from './custom-urls.ts';
import { ModelCallError } from './model-fetch.ts';
import { subscriptionHome } from './subscriptions.ts';
import { quotaReading, type SubscriptionUsage } from './subscription-usage.ts';
import { chatGPTUsage, chatGPTUsageIn } from './chatgpt-usage.ts';
import type { HarnessConfig } from './provider.ts';

// The opaque affinity key stays in private turn storage. Only a reason and reset time go to viewers.
export type RouteState = { affinity?:string; switchReason?:string; waitUntil?:number; switched?:Switched };
/** Owner 24 Dec: the model a turn was asked to run on, kept while another provider's model answers it. */
export type Switched = { from:Pick<HarnessConfig,'model'|'effort'>; fromName:string; toName:string; until:number; guessed?:boolean };
export type RouteUpdate = RouteState & Partial<Pick<HarnessConfig,'model'|'effort'|'provider'|'auth'>>;
type Route = { cfg:HarnessConfig; pool:()=>Promise<Profile[]> };
export type OtherRoute = Route & { fromName:string; toName:string };
const keyOf = (p:Profile) => p.provider + '-' + createHash('sha256').update(p.email?.toLowerCase() || p.id).digest('hex').slice(0,24);
const file = (key:string) => path.join(installDir(),'subscriptions','limits',key+'.json');
export const RECHECK = 30*60_000;
/** A limit that ends this soon is waited out inside the turn; a longer one moves the turn or gives the chat back. */
export const SHORT_WAIT = 2*60_000;
/** When the first subscription is free again. Guessed: the provider named no time, so it is only tried again then. */
type Limit = { until:number; guessed:boolean };
const NONE:Limit = { until:Infinity, guessed:false };
const soonest = (a:Limit,b:Limit) => b.until<a.until ? b : a;

/** Nothing this turn may use has quota: it leaves the chat and waits in the queue (project-chats.ts). */
export class QuotaOut extends Error {
  readonly until:number; readonly guessed:boolean;
  constructor(limit:Limit) { super('No connected subscription has quota for this model.'); this.name='QuotaOut'; this.until=limit.until; this.guessed=limit.guessed; }
}
export function quotaOutOf(error:unknown):QuotaOut|undefined {
  for (let e:any=error,n=0; e && n<6; e=e.cause,n++) if (e instanceof QuotaOut) return e;
}
export function exhaustedUntil(q:SubscriptionUsage|null, model:string, now=Date.now()) {
  if (!q) return 0;
  const out = q.windows.filter(w => w.percent >= 100 || w.status === 'rejected');
  if (!out.length && ['rejected','limit_reached'].includes(q.status)) return q.at+RECHECK;
  return Math.max(0,...out.filter(w => !/opus|sonnet/.test(w.key) || model.includes(w.key.includes('opus')?'opus':'sonnet'))
    .map(w => w.resetsAt || q.at+RECHECK).filter(t => t>now));
}
function cachedLimit(key:string):Limit {
  try { const held=JSON.parse(readFileSync(file(key),'utf8')); return {until:Number(held.until)||0,guessed:held.guessed===true}; } catch { return {until:0,guessed:false}; }
}
function rememberLimit(key:string,{until,guessed}:Limit) {
  const target = file(key), tmp=target+'.'+randomUUID();
  mkdirSync(path.dirname(target),{recursive:true,mode:0o700});
  writeFileSync(tmp,JSON.stringify({until,...(guessed?{guessed}:{})}),{mode:0o600}); renameSync(tmp,target);
}
// A custom URL reports its limit per model, and only when it refuses a call.
const limitOf = (p:Profile,model:string) => keyOf(p)+(isCustomId(p.id) ? '-'+model.replace(/[^a-z0-9.-]/gi,'') : '');
/** A changed key may reach other subscriptions, so what the address refused before no longer counts. */
export function forgetCustomLimits(id:string) {
  const dir=path.dirname(file('x')), keys=(['claude','codex'] as const).map(provider => keyOf({id,provider,auth:'oauth'}));
  try { for (const name of readdirSync(dir)) if (keys.some(key => name.startsWith(key))) rmSync(path.join(dir,name),{force:true}); } catch { /* Nothing was refused yet. */ }
}
async function known(p:Profile,model:string) {
  if (p.auth==='apikey'||p.id==='relay'||isCustomId(p.id)) return 0;
  if (p.provider==='claude') return exhaustedUntil(quotaReading(p.id),model);
  const q = p.auth==='chatgpt-plan' ? await chatGPTUsage() : await chatGPTUsageIn(subscriptionHome('codex',p.id) ?? path.join(home(),'.codex'));
  return exhaustedUntil(q,model);
}
function failure(error:unknown) {
  for(let e:any=error, n=0; e && n<6; e=e.cause,n++) {
    if (e.status===429 || /^(?:rate_limit(?:_error)?|usage_limit_reached)$/i.test(e.code) || /rate.limit(?:ed|_error| exceeded)|(?:reached|hit) (?:your|its|the) usage limit|usage.limit.reached|quota exceeded|too many requests|insufficient_quota/i.test(e.message))
      return {quota:true, reset:Number(e.resetAt)||0};
    if (e.unavailable || e.status===401 || e.status===403 || /declined this model|not (?:logged|signed) in|local sign-in|Claude Code could not reply|model (?:is not supported|not found)/i.test(e.message)) return {quota:false,reset:0};
  }
}

/** Retry only the unanswered model call. jsx-ai retains the entire tool history; no tool is run inside invoke.
 * Owner 24 Dec: with `other`, a turn whose model is out of quota goes on with the next model that has some, the other
 * provider's comparable one first, and throws QuotaOut when none has, so it never holds its chat for hours. */
export function turnRouter(ray:string,cfg:HarnessConfig,configured:boolean,previous:RouteState|undefined,
  report:(next:RouteUpdate)=>void, opts:{ pool?:()=>Promise<Profile[]>; usage?:typeof known; pause?:(paused:boolean)=>void; active?:()=>boolean; other?:()=>Promise<OtherRoute[]> }={}) {
  const main:Route={cfg,pool:opts.pool ?? (()=>profiles(ray,cfg,configured))}, usage=opts.usage??known;
  let preferred=previous?.affinity, reason:string|undefined, others:OtherRoute[]|undefined, running:Route=main, own=NONE;
  const refused=new Set<string>(); let said:Error|undefined;
  /** Asks each subscription of one provider that still has quota; answers when the first is free again if none did. */
  async function through<T>(route:Route, invoke:(profile:Profile,cfg:HarnessConfig)=>Promise<T>, signal?:AbortSignal):Promise<{value:T}|{limit:Limit;found:boolean}> {
    const want=route.cfg, rows=await route.pool();
    const candidates=rows.filter(p=>p.provider===want.provider && (p.auth===want.auth || want.auth==='chatgpt-plan' && p.auth==='oauth' || want.auth==='oauth' && p.auth==='chatgpt-plan') && !refused.has(keyOf(p))
        && (!isCustomId(p.id) || !!customModel(customUrl(p.id) ?? {models:[]},want.model)))
      .sort((a,b)=>Number(keyOf(b)===preferred)-Number(keyOf(a)===preferred));
    let limit=NONE;
    for(const p of candidates) {
      const key=keyOf(p);
      if (refused.has(key)) continue;
      const held=cachedLimit(limitOf(p,want.model)), until=Math.max(held.until,await usage(p,want.model));
      if (until>Date.now()) { limit=soonest(limit,{until,guessed:held.guessed && held.until===until}); continue; }
      signal?.throwIfAborted();
      let change:RouteUpdate={};
      if (route!==running) {
        running=route;
        const other=route===main ? undefined : route as OtherRoute;
        reason=other ? 'Model changed · quota reached' : undefined;
        change={model:want.model,effort:want.effort,provider:want.provider,auth:want.auth,
          switched:other && {from:{model:cfg.model,effort:cfg.effort},fromName:other.fromName,toName:other.toName,until:own.until,...(own.guessed?{guessed:true}:{})}};
      } else {
        if (preferred && preferred!==key && !reason) reason=preferred.startsWith(want.provider+'-') ? 'Subscription changed · previous unavailable' : 'Provider changed for selected model';
        if (limit.until<Infinity) reason='Subscription changed · quota reached';
      }
      preferred=key;
      report({...change,affinity:key,switchReason:reason,waitUntil:undefined});
      try { return {value:await invoke(p,want)}; }
      catch(error) {
        signal?.throwIfAborted();
        const issue=failure(error);
        if (!issue) throw error;
        if (!issue.quota) { refused.add(key); if (error instanceof ModelCallError) said=error; reason='Subscription changed · model or sign-in unavailable'; continue; }
        const read=await usage(p,want.model), next=Math.max(issue.reset,read), now=Date.now();
        const blocked:Limit=next>now ? {until:next,guessed:false} : {until:now+RECHECK,guessed:true};
        if (read<=now) rememberLimit(limitOf(p,want.model),blocked);
        limit=soonest(limit,blocked);
        reason='Subscription changed · quota reached';
      }
    }
    if (route===main) own=limit;
    return {limit,found:!!candidates.length};
  }
  return async function request<T>(invoke:(profile:Profile,cfg:HarnessConfig)=>Promise<T>, signal?:AbortSignal):Promise<T> {
    for (;;) {
      signal?.throwIfAborted();
      if (opts.active && !opts.active()) throw Error('Access changed.');
      let limit=NONE, found=false;
      const first=running===main ? [main] : [running,main];
      for (const route of first) {
        const tried=await through(route,invoke,signal);
        if ('value' in tried) return tried.value;
        limit=soonest(limit,tried.limit); found||=tried.found;
      }
      if (!found) throw said ?? Error('No authorized subscription can run '+cfg.model+'. Check the workspace connection.');
      const long=()=>Number.isFinite(limit.until) && limit.until-Date.now()>SHORT_WAIT;
      if (opts.other && long()) {
        others??=await opts.other().catch(error=>{ console.error('Could not look for another model:',error); return []; });
        for (const route of others) {
          if (first.includes(route)) continue;
          const tried=await through(route,invoke,signal);
          if ('value' in tried) return tried.value;
          limit=soonest(limit,tried.limit);
        }
      }
      if (!Number.isFinite(limit.until)) throw said ?? Error('No authorized subscription accepted '+cfg.model+'. Check the workspace connection.');
      if (opts.other && long()) throw new QuotaOut(limit);
      report({waitUntil:limit.until,switchReason:'All eligible subscriptions at quota'});
      opts.pause?.(true);
      try { await sleep(Math.max(1,Math.min(30_000,limit.until-Date.now())),undefined,{signal}); }
      finally { opts.pause?.(false); }
      reason='Resumed after quota wait';
    }
  };
}

/** The step and active-work budgets still apply, but waiting for a subscription is not work. */
export function activeDeadline(ms?:number) {
  const controller=new AbortController(); let remaining=ms, since=Date.now(), timer:ReturnType<typeof setTimeout>|undefined;
  function pause(paused:boolean) {
    if (remaining===undefined) return;
    if (timer) { clearTimeout(timer); timer=undefined; remaining-=Date.now()-since; }
    if (!paused) { since=Date.now(); timer=setTimeout(()=>controller.abort(),Math.max(1,remaining)); timer.unref(); }
  }
  pause(false); return {signal:controller.signal,pause};
}
