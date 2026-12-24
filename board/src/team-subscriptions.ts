/** The team listener has no route to the owner's sign-ins, custom keys or board defaults. */
import { cancelSubscriptionSignIn, listSubscriptions, removeSubscription, startSubscriptionSignIn, submitSubscriptionCode,
  subscriptionSignInState, useSubscription, workspaceAccount, type SignInScope } from './harness/subscriptions.ts';
import { CLAUDE_DEFAULT, currentGPTModel, readConfig } from './harness/provider.ts';
import { atomicWrite } from './harness/tasks.ts';
import { harnessFile } from './harness-routes.ts';
import { workspacePool } from './harness/chat-models.ts';

export async function teamSubscriptions(req:Request, root:string, scope:SignInScope, trusted:boolean) {
  const {workspace} = scope;
  const query = new URL(req.url).searchParams;
  const json = (value:unknown, status=200) => Response.json(value,{status, headers:{'cache-control':'no-store'}});
  const denied = () => json({error:'Only subscriptions added in this workspace can be managed here.'},403);
  if (query.get('workspace') !== workspace || !scope.valid()) return denied();
  const view = async () => {
    const { accounts } = await listSubscriptions(workspace);
    if (!scope.valid()) return denied();
    return json({workspace, provider:readConfig(root, workspace)?.provider,
      accounts:accounts.filter(a => a.workspace === workspace), customUrls:[]});
  };
  if (req.method === 'GET') return query.has('attempt') ? json(subscriptionSignInState(query.get('attempt'),scope)) : view();
  if (req.method !== 'POST' || !trusted) return denied();
  const b = await req.json().catch(()=>null);
  if (!b || b.workspace !== workspace || !scope.valid()) return denied();
  try {
    switch (b.action) {
      case 'signin':
        if (b.account || !['claude','codex'].includes(b.provider)) return denied();
        return json(await startSubscriptionSignIn(b.provider,undefined,false,scope));
      case 'code': submitSubscriptionCode(b.attempt,b.code,scope); return json({ok:true});
      case 'cancel': cancelSubscriptionSignIn(b.attempt,scope); return json({ok:true});
      case 'remove':
        if (!workspaceAccount(workspace,b.provider,b.account)) return denied();
        removeSubscription(b.provider,b.account,workspace);
        return view();
      case 'use': {
        const provider = b.provider;
        if (!workspaceAccount(workspace,provider,b.account)) return denied();
        const grant = workspacePool(workspace,provider);
        if (grant && !grant.includes(b.account)) return denied();
        const {accounts} = await listSubscriptions(workspace);
        if (!scope.valid() || !accounts.some(a=>a.workspace===workspace && a.provider===provider && a.id===b.account && a.signedIn)) return denied();
        const cfg = readConfig(root,workspace);
        if (!cfg) return json({error:'Ask the owner to connect this workspace first.'},409);
        useSubscription(provider,b.account,workspace);
        const model = provider === cfg.provider ? cfg.model : provider === 'claude' ? CLAUDE_DEFAULT : currentGPTModel(cfg.codexModelBeforePlan);
        atomicWrite(harnessFile(root,workspace),JSON.stringify({...cfg,provider,auth:'oauth',model,effort:provider===cfg.provider?cfg.effort:undefined},null,2)+'\n');
        return view();
      }
      default: return denied();
    }
  } catch { return json({error:'Could not complete the subscription change. Check the sign-in and try again.'},400); }
}
