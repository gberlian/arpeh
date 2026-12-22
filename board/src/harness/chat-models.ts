import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { installDir } from '../config.ts';
import { catalogFile, configForModel, modelCatalog, providerOfModel, type CatalogModel } from './model-catalog.ts';
import { chatGPTPlanProfile } from './chatgpt-plan.ts';
import { listSubscriptions, subscriptionInUse, type SubscriptionProvider } from './subscriptions.ts';
import { CLAUDE_CODE_EFFORTS, RELAY, type HarnessConfig } from './provider.ts';

/** A workspace connection is the default, not a request to reinterpret a different chat model. */
export function chatConnection(cfg: HarnessConfig, model?: string, ray?:string): HarnessConfig {
  if (!model || model === 'default') model = configForModel(cfg).model;
  const provider = providerOfModel(model);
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
  const grant = workspacePool(ray,provider);
  if (auth === 'apikey' || auth === 'relay' && RELAY) return configured && (!grant || grant.includes(auth)) ? [{id:auth,provider,auth}] : [];
  const {accounts,choice} = await listSubscriptions(ray);
  const pin = choice?.[provider];
  const allowed = (id:string) => (!pin || pin === id) && (!grant || grant.includes(id));
  if (auth === 'chatgpt-plan') {
    const plan = chatGPTPlanProfile();
    return allowed('own') && (configured || plan?.connected) ? [{id:'plan',provider,auth,email:plan?.email}] : [];
  }
  const rows = accounts.filter(a => a.provider === provider && a.signedIn && allowed(a.id))
    .sort((a,b) => Number(b.inUse)-Number(a.inUse));
  // The configured provider may use a custom credential path or external CLI, not discoverable by status.
  if (!rows.length && configured && !pin && !grant) {
    const id = subscriptionInUse(provider,ray);
    return [{id,provider,auth}];
  }
  return rows.map(({id,email}) => ({id,provider,auth,email}));
}
export async function chatModels(root:string, ray:string, cfg:HarnessConfig, refresh=false):Promise<CatalogModel[]> {
  const groups = await Promise.all(['claude','codex'].map(async provider => {
    const configured = cfg.provider === provider;
    const target = configured ? chatConnection(cfg,undefined,ray) : chatConnection(cfg,provider === 'claude' ? 'claude' : 'gpt',ray);
    if (!(await profiles(ray,target,configured)).length) return [];
    const models = await modelCatalog(target,configured ? cfg.model : undefined,undefined,{file:catalogFile(root,ray),refresh});
    return models.map(m => m.provider === 'claude' && !m.efforts && target.auth === 'oauth' && Bun.which('claude')
      ? {...m,efforts:[...CLAUDE_CODE_EFFORTS]} : m);
  }));
  return groups.flat();
}
