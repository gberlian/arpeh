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
export type RouteState = { affinity?:string; switchReason?:string; waitUntil?:number };
const keyOf = (p:Profile) => p.provider + '-' + createHash('sha256').update(p.email?.toLowerCase() || p.id).digest('hex').slice(0,24);
const file = (key:string) => path.join(installDir(),'subscriptions','limits',key+'.json');
const RECHECK = 30*60_000;
export function exhaustedUntil(q:SubscriptionUsage|null, model:string, now=Date.now()) {
  if (!q) return 0;
  const out = q.windows.filter(w => w.percent >= 100 || w.status === 'rejected');
  if (!out.length && ['rejected','limit_reached'].includes(q.status)) return q.at+RECHECK;
  return Math.max(0,...out.filter(w => !/opus|sonnet/.test(w.key) || model.includes(w.key.includes('opus')?'opus':'sonnet'))
    .map(w => w.resetsAt || q.at+RECHECK).filter(t => t>now));
}
function cachedLimit(key:string) {
  try { return Number(JSON.parse(readFileSync(file(key),'utf8')).until) || 0; } catch { return 0; }
}
function rememberLimit(key:string,until:number) {
  const target = file(key), tmp=target+'.'+randomUUID();
  mkdirSync(path.dirname(target),{recursive:true,mode:0o700});
  writeFileSync(tmp,JSON.stringify({until}),{mode:0o600}); renameSync(tmp,target);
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

/** Retry only the unanswered model call. jsx-ai retains the entire tool history; no tool is run inside invoke. */
export function turnRouter(ray:string,cfg:HarnessConfig,configured:boolean,previous:RouteState|undefined,
  report:(next:RouteState)=>void, opts:{ pool?:()=>Promise<Profile[]>; usage?:typeof known; pause?:(paused:boolean)=>void; active?:()=>boolean }={}) {
  let preferred=previous?.affinity, reason:string|undefined;
  const refused=new Set<string>(); let said:Error|undefined;
  return async function request<T>(invoke:(profile:Profile)=>Promise<T>, signal?:AbortSignal):Promise<T> {
    for (;;) {
      signal?.throwIfAborted();
      if (opts.active && !opts.active()) throw Error('Access changed.');
      const rows=await (opts.pool?.() ?? profiles(ray,cfg,configured));
      const candidates=rows.filter(p=>p.provider===cfg.provider && (p.auth===cfg.auth || cfg.auth==='chatgpt-plan' && p.auth==='oauth' || cfg.auth==='oauth' && p.auth==='chatgpt-plan') && !refused.has(keyOf(p))
          && (!isCustomId(p.id) || !!customModel(customUrl(p.id) ?? {models:[]},cfg.model)))
        .sort((a,b)=>Number(keyOf(b)===preferred)-Number(keyOf(a)===preferred));
      if (!candidates.length) throw said ?? Error('No authorized subscription can run '+cfg.model+'. Check the workspace connection.');
      let reset=Infinity;
      for(const p of candidates) {
        const key=keyOf(p);
        if (refused.has(key)) continue;
        const until=Math.max(cachedLimit(limitOf(p,cfg.model)),await (opts.usage??known)(p,cfg.model));
        if (until>Date.now()) { reset=Math.min(reset,until); continue; }
        signal?.throwIfAborted();
        if (preferred && preferred!==key && !reason) reason=preferred.startsWith(cfg.provider+'-') ? 'Subscription changed · previous unavailable' : 'Provider changed for selected model';
        if (reset<Infinity) reason='Subscription changed · quota reached';
        preferred=key;
        report({affinity:key,switchReason:reason,waitUntil:undefined});
        try { return await invoke(p); }
        catch(error) {
          signal?.throwIfAborted();
          const issue=failure(error);
          if (!issue) throw error;
          if (!issue.quota) { refused.add(key); if (error instanceof ModelCallError) said=error; reason='Subscription changed · model or sign-in unavailable'; continue; }
          const read=await (opts.usage??known)(p,cfg.model);
          const next=Math.max(issue.reset,read);
          const blocked=next>Date.now()?next:Date.now()+RECHECK;
          if (read<=Date.now()) rememberLimit(limitOf(p,cfg.model),blocked);
          reset=Math.min(reset,blocked);
          reason='Subscription changed · quota reached';
        }
      }
      if (!Number.isFinite(reset)) throw said ?? Error('No authorized subscription accepted '+cfg.model+'. Check the workspace connection.');
      report({waitUntil:reset,switchReason:'All eligible subscriptions at quota'});
      opts.pause?.(true);
      try { await sleep(Math.max(1,Math.min(30_000,reset-Date.now())),undefined,{signal}); }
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
