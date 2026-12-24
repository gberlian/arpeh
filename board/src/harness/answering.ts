/** Owner 25 Dec: the model menu names the subscriptions behind the Claude and GPT models of a workspace. */
import { chatConnection, turnProfiles } from './chat-models.ts';
import { customProviders, customUrl, isCustomId } from './custom-urls.ts';
import { newWorkspaceModel } from './model-defaults.ts';
import type { HarnessConfig } from './provider.ts';
import { listSubscriptions, type SubscriptionProvider } from './subscriptions.ts';
import { quotaUntil } from './turn-routing.ts';

export type Answering = { provider:SubscriptionProvider; label:string; state:'in-use'|'next'|'used-up'|'unused'; until?:number };
const NAMES:Record<string,string> = { plan:'ChatGPT', apikey:'API key', relay:'Relay' };
/** A quota reading that takes long must not hold up the model list. */
const soon = (until:Promise<number>) => Promise.race([until.catch(() => 0),Bun.sleep(2000).then(() => 0)]);

/** Per provider the subscriptions a turn asks, in its order, then the connected ones this workspace does not use. A teammate
 * sees the names of this workspace's own subscriptions only. */
export async function answeringSubscriptions(ray:string, cfg:HarnessConfig, teammate = false):Promise<Answering[]> {
  const {accounts,customUrls} = await listSubscriptions(ray);
  const groups = await Promise.all((['claude','codex'] as const).map(async provider => {
    const configured = cfg.provider === provider, want = chatConnection(cfg,configured ? undefined : newWorkspaceModel(provider).model,ray);
    const pool = await turnProfiles(ray,want,configured), limits = await Promise.all(pool.map(p => soon(quotaUntil(p,want.model))));
    const account = (id:string) => accounts.find(a => a.provider === provider && a.id === id);
    const own = (id:string) => isCustomId(id) ? !!customUrl(id)?.workspace : !!(account(id) as {workspace?:string}|undefined)?.workspace;
    const named = (id:string, label:string) => teammate && !own(id) ? "The board's subscription" : label;
    const first = limits.findIndex(until => !until);
    const rows:Answering[] = pool.map((p,i) => ({provider,label:named(p.id,customUrl(p.id)?.name ?? p.email ?? account(p.id)?.label ?? NAMES[p.id] ?? p.id),
      ...(limits[i] ? {state:'used-up' as const,until:limits[i]} : {state:i === first ? 'in-use' as const : 'next' as const})}));
    const asked = (id:string, email?:string) => pool.some(p => p.id === id || !!email && p.email === email);
    for (const a of accounts) if (a.provider === provider && a.signedIn && !asked(a.id,a.email) && (!teammate || own(a.id))) rows.push({provider,label:a.label,state:'unused'});
    for (const u of customUrls) if (customProviders(customUrl(u.id) ?? {models:[]}).includes(provider) && !asked(u.id) && (!teammate || own(u.id))) rows.push({provider,label:u.label,state:'unused'});
    return rows.filter((row,i) => rows.findIndex(x => x.label === row.label && x.state === row.state) === i);
  }));
  return groups.flat();
}
