import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { installDir } from '../config.ts';
import { catalogFile, configForModel, modelCatalog, providerOfModel, type CatalogModel } from './model-catalog.ts';
import { chatGPTPlanProfile } from './chatgpt-plan.ts';
import { customModels, customProviders, customUrl, isCustomId, visibleCustomUrls } from './custom-urls.ts';
import { refreshCustomModels } from './custom-url-call.ts';
import { listSubscriptions, subscriptionInUse, workspaceAccount, type SubscriptionProvider } from './subscriptions.ts';
import { CLAUDE_CODE_EFFORTS, RELAY, type HarnessConfig } from './provider.ts';

/** A workspace connection is the default, not a request to reinterpret a different chat model. */
export function chatConnection(cfg: HarnessConfig, model?: string, ray?:string): HarnessConfig {
  if (!model || model === 'default') model = configForModel(cfg).model;
  const provider = providerOfModel(model);
  if (isCustomId(subscriptionInUse(provider,ray))) return {...cfg,model,provider,auth:'oauth',effort:model===cfg.model?cfg.effort:undefined};
  if (provider==='codex' && cfg.auth!=='apikey' && ray && subscriptionInUse('codex',ray)!=='own') return {...cfg,model,provider,auth:'oauth',effort:model===cfg.model?cfg.effort:undefined};
  if (provider === cfg.provider) return { ...cfg, model, effort: model === cfg.model ? cfg.effort : undefined };
  const auth = provider === 'codex' && chatGPTPlanProfile()?.connected && subscriptionInUse('codex',ray) === 'own' ? 'chatgpt-plan' : 'oauth';
  return { ...cfg, model, provider, auth, effort: undefined };
}

// Shared hosts may grant additional subscriptions to particular workspaces only. A workspace selection
// in Settings always pins the profile; never escape it when that profile is out of quota.
export function workspacePool(ray: string, provider: SubscriptionProvider): string[] | undefined {
  const file = path.join(installDir(), 'subscriptions', 'routing.json');
  if (!existsSync(file)) return;
  try {
    const grants = JSON.parse(readFileSync(file, 'utf8'));
    const ids = grants[ray]?.[provider] ?? grants['*']?.[provider];
    return Array.isArray(ids) ? ids.filter(id => typeof id === 'string') : [];
  } catch { return []; }
}
export type Profile = { id:string; provider:SubscriptionProvider; auth:HarnessConfig['auth']; email?:string };
export async function profiles(ray:string, cfg:HarnessConfig, configured:boolean):Promise<Profile[]> {
  const {provider,auth} = cfg;
  const grant = workspacePool(ray,provider), used = subscriptionInUse(provider,ray);
  if (!isCustomId(used) && (auth === 'apikey' || auth === 'relay' && RELAY)) return configured && (!grant || grant.includes(auth)) ? [{id:auth,provider,auth}] : [];
  const {accounts,choice} = await listSubscriptions(ray);
  const pin = choice?.[provider];
  // Grants share out the owner's subscriptions; one added inside this workspace is always its own.
  const allowed = (id:string) => (!pin || pin === id) && (!grant || grant.includes(id) || workspaceAccount(ray,provider,id));
  if (auth === 'chatgpt-plan') {
    const plan = chatGPTPlanProfile();
    return allowed('own') && (configured || plan?.connected) ? [{id:'plan',provider,auth,email:plan?.email}] : [];
  }
  const rows:Profile[] = accounts.filter(a => a.provider === provider && a.signedIn && allowed(a.id)).map(({id,email}) => ({id,provider,auth,email}));
  // While a custom URL is in use, the board's own ChatGPT connection can take over from it like any signed-in account.
  const plan = provider === 'codex' && isCustomId(used) && allowed('own') ? chatGPTPlanProfile() : undefined;
  if (plan?.connected) rows.push({id:'plan',provider,auth:'chatgpt-plan',email:plan.email});
  rows.push(...customProfiles(ray,provider,allowed));
  rows.sort((a,b) => Number(b.id===used)-Number(a.id===used));
  // The configured provider may use a custom credential path or external CLI, not discoverable by status.
  if (!rows.length && configured && !pin && !grant) {
    return [{id:used,provider,auth}];
  }
  return rows;
}
/** Owner 23 Dec: custom URLs that serve this provider, under the same grants and pins as every other subscription. */
const customProfiles = (ray:string, provider:SubscriptionProvider, allowed:(id:string)=>boolean):Profile[] =>
  visibleCustomUrls(ray).filter(row => customProviders(row).includes(provider) && allowed(row.id)).map(({id}) => ({id,provider,auth:'oauth'}));
const pinnedTo = async (ray:string, provider:SubscriptionProvider) => (await listSubscriptions(ray)).choice?.[provider];
export async function chatModels(root:string, ray:string, cfg:HarnessConfig, refresh=false):Promise<CatalogModel[]> {
  const groups = await Promise.all(['claude','codex'].map(async provider => {
    const configured = cfg.provider === provider;
    const target = configured ? chatConnection(cfg,undefined,ray) : chatConnection(cfg,provider === 'claude' ? 'claude' : 'gpt',ray);
    const rows = await profiles(ray,target,configured), pin = await pinnedTo(ray,target.provider), grant = workspacePool(ray,target.provider);
    const custom = target.auth === 'oauth' || target.auth === 'chatgpt-plan' ? customProfiles(ray,target.provider,id => (!pin || pin === id) && (!grant || grant.includes(id) || workspaceAccount(ray,target.provider,id))) : [];
    if (!rows.length && !custom.length) return [];
    const stale = custom.map(p => p.id).filter(id => refresh || Date.now()-(customUrl(id)?.checkedAt ?? 0) > 3_600_000);
    if (refresh) await refreshCustomModels(stale); else if (stale.length) void refreshCustomModels(stale).catch(() => {});
    const models = !rows.some(p => !isCustomId(p.id)) ? [] : await modelCatalog(target,configured ? cfg.model : undefined,undefined,{file:catalogFile(root,ray),refresh});
    const listed = models.map(m => m.provider === 'claude' && !m.efforts && target.auth === 'oauth' && Bun.which('claude')
      ? {...m,efforts:[...CLAUDE_CODE_EFFORTS]} : m);
    for (const {id} of custom) for (const m of customModels(customUrl(id) ?? {models:[]},target.provider)) {
      const same = listed.findIndex(x => x.id === m.id), next = {id:m.id,name:m.name,provider:target.provider,...(m.efforts ? {efforts:m.efforts} : {})};
      if (same < 0) listed.push(next); else if (listed[same]!.unlisted) listed[same] = next;
    }
    if (configured && target.model && !listed.some(m => m.id === target.model)) listed.push({id:target.model,name:target.model,provider:target.provider,unlisted:true});
    return listed;
  }));
  return groups.flat();
}
