import { test,expect } from 'bun:test';
import { runAgent } from 'jsx-ai';
import { jsx } from 'jsx-ai/jsx-runtime';
import { mkdtempSync,rmSync,mkdirSync,writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { QuotaOut, turnRouter,exhaustedUntil,type RouteState } from './turn-routing.ts';
import { comparableModels, chatConnection, profiles, type Profile } from './chat-models.ts';
import { parseQuota } from './subscription-usage.ts';
import { createChatGPTPlanCall } from './chatgpt-responses.ts';
const cfg={provider:'claude',auth:'oauth',model:'claude-opus-5-6'} as const;
const pool=async()=>['one','two'].map(id=>({...cfg,id}));
async function sandbox(check:(dir:string)=>Promise<void>) {
  const old=process.env.APETOWN_HOME,dir=mkdtempSync(path.join(tmpdir(),'route-test-'));
  process.env.APETOWN_HOME=dir;
  try { await check(dir); } finally { if(old)process.env.APETOWN_HOME=old; else delete process.env.APETOWN_HOME; rmSync(dir,{recursive:true,force:true}); }
}
test('quota exhaustion after a tool retries only the unanswered step, then sticks to the working profile',()=>sandbox(async()=>{
  const state:RouteState={},used:string[]=[],prompts:number[]=[];
  const route=turnRouter('team',cfg,true,undefined,s=>Object.assign(state,s),{pool,usage:async()=>0});
  let writes=0;
  const result=await runAgent({history:[{role:'user',content:'Save once'}], buildPrompt:messages=>{
    prompts.push(messages.length); return jsx('message',{role:'user',children:'Save once'});
  }, call:()=>route(async p=>{
    used.push(p.id);
    if (!writes) return {raw:{},text:'',toolCalls:[{id:'once',name:'save',args:{}}]};
    if(p.id==='one') throw Error('The Claude subscription reached its usage limit.');
    return {raw:{},text:'saved',toolCalls:[]};
  }), executeTool:async()=>{writes++;return 'written';},maxSteps:3,maxDurationMs:3000});
  expect(result.steps.at(-1)?.response.text).toBe('saved');expect(writes).toBe(1);expect(prompts).toEqual([1,3]);
  expect(used).toEqual(['one','one','two']);expect(state.switchReason).toContain('quota');
  const next=turnRouter('team',cfg,true,state,()=>{},{pool,usage:async()=>0});
  rmSync(path.join(process.env.APETOWN_HOME!,'subscriptions','limits'),{recursive:true});
  expect(await next(async p=>p.id)).toBe('two');
}));
test('quota known before starting, visible wait and real ChatGPT HTTP 429 reset resume without changing model',()=>sandbox(async()=>{
  const states:RouteState[]=[];
  const route=turnRouter('team',cfg,true,undefined,s=>states.push(s),{pool,usage:async p=>p.id==='one'?Date.now()+60000:0});
  expect(await route(async p=>p.id)).toBe('two');
  const gpt={provider:'codex',auth:'chatgpt-plan',model:'gpt-6.3-astra'} as const;
  const response=createChatGPTPlanCall({credential:async()=>'',fetcher:(async()=>new Response('{}',{status:429,headers:{'retry-after':'0.08'}})) as unknown as typeof fetch});
  const ask=turnRouter('team',gpt,true,undefined,s=>states.push(s),{pool:async()=>[{...gpt,id:'plan'}],usage:async()=>0});
  let attempts=0;
  await ask(async p=>{expect(p.id).toBe('plan'); if(++attempts===1)await response(jsx('message',{role:'user',children:'test'}),{model:gpt.model});});
  expect(attempts).toBe(2);expect(states.some(s=>!!s.waitUntil)).toBe(true);expect(states.at(-1)?.waitUntil).toBeUndefined();
  const until=Math.round(Date.now()/1000)+30;
  const q=parseQuota(JSON.stringify({type:'rate_limit_event',rate_limit_info:{unifiedWindows:{seven_day_opus:{utilization:1,resetsAt:until}}}}));
  expect(exhaustedUntil(q,cfg.model)).toBe(until*1000); expect(exhaustedUntil(q,'claude-sonnet-5-6')).toBe(0);
}));
test('quota never escapes a workspace grant or pin and a provider change keeps the exact model',()=>sandbox(async dir=>{
  const sub=path.join(dir,'subscriptions');mkdirSync(sub);
  writeFileSync(path.join(sub,'routing.json'),JSON.stringify({team:{claude:[]}}));
  expect(await profiles('team',cfg,true)).toEqual([]);
  const other=chatConnection(cfg,'gpt-6.3-astra');expect(other.provider).toBe('codex');expect(other.model).toBe('gpt-6.3-astra');
  expect(chatConnection(other,cfg.model)).toMatchObject(cfg);
  const pinned: Profile={id:'pinned',provider:'claude',auth:'oauth'};
  let calls=0;
  const route=turnRouter('team',cfg,true,undefined,()=>{},{pool:async()=>[pinned],usage:async()=>Date.now()+10000});
  await expect(route(async()=>++calls,AbortSignal.timeout(25))).rejects.toThrow();expect(calls).toBe(0);
}));

test('quota queue preserves two authors, one-shot model, saved choice and subsequent IDs in order',()=>sandbox(async root=>{
  const {createNewProject}=await import('../new-project.ts');
  const {createDeliveryProject}=await import('../delivery-projects.ts');
  const {enableDeliveryAgent,startQueuedTurn,queueProjectChat,updateProjectChatModel,projectChatView}=await import('./project-chats.ts');
  await createNewProject(root,{name:'team',mission:'Test',provider:'codex'},{testConnection:async()=>({ok:true,model:'test',detail:''})});
  const project=createDeliveryProject(root,'team',{id:crypto.randomUUID(),title:'Shared'});
  const chat=await enableDeliveryAgent(root,'team',project);
  const running=crypto.randomUUID(),first=crypto.randomUUID(),second=crypto.randomUUID(),saved='gpt-6.3-astra';
  const file=path.join(root,'team','.board','harness','chats',chat.id,'turns',running+'.json');
  const busy={id:running,text:'first',at:new Date().toISOString(),pid:process.pid,waitUntil:Date.now()+10000};
  writeFileSync(file,JSON.stringify(busy));
  updateProjectChatModel(root,'team',chat.id,saved,'high');
  queueProjectChat(root,'team',chat.id,{id:first,queue:true,text:'override',author:'A',by:'Ann',model:cfg.model,effort:'low'});
  await Bun.sleep(5);
  queueProjectChat(root,'team',chat.id,{id:second,queue:true,text:'normal',author:'B',by:'Bob'});
  updateProjectChatModel(root,'team',chat.id,'gpt-6.2-sol','medium');
  const view=await projectChatView(root,'team',chat.id);
  expect(view.turns.at(-1)?.waitUntil).toBe(busy.waitUntil);expect(view.waiting.map(t=>t.id)).toEqual([first,second]);
  writeFileSync(file,JSON.stringify({...busy,answer:'done'}));
  const seen:unknown[]=[];
  for (const i of [1,2]) expect(startQueuedTurn(root,'team',chat.id,((_r:string,_w:string,_id:string,t:unknown)=>{seen.push(t);return {id:String(i)};}) as any)).toBe(true);
  expect(seen[0]).toMatchObject({id:first,author:'A',model:cfg.model,effort:'low'});
  expect(seen[1]).toMatchObject({id:second,author:'B',model:saved,effort:'high'});
}));

// Owner 24 Dec: a turn out of quota never holds its chat for hours.
test('a model out of quota goes on with the next model that has some, returns to its own, and leaves the chat when none has any',()=>sandbox(async dir=>{
  const far=Date.now()+3*86_400_000, out=new Set<string>([cfg.model]), states:any[]=[], asked:string[]=[];
  const gpt={provider:'codex',auth:'chatgpt-plan',model:'gpt-6.3-astra'} as const, sonnet={...cfg,model:'claude-sonnet-5-6'};
  const poolOf=(want:{provider:string;auth:string})=>async():Promise<Profile[]>=>[{id:want.provider==='codex'?'plan':'own',provider:want.provider,auth:want.auth} as Profile];
  const route=turnRouter('team',cfg,true,undefined,s=>states.push(s),{pool:poolOf(cfg),usage:async(_p,model)=>out.has(model)?far:0,
    other:async()=>[{cfg:gpt,fromName:'Opus',toName:'Astra',pool:poolOf(gpt)},{cfg:sonnet,fromName:'Opus',toName:'Sonnet',pool:poolOf(sonnet)}]});
  const ask=()=>route(async(_p,want)=>{asked.push(want.model);return want.model;});
  expect(await ask()).toBe(gpt.model);
  expect(states.at(-1)).toMatchObject({model:gpt.model,switched:{from:{model:cfg.model},fromName:'Opus',toName:'Astra',until:far}});
  out.add(gpt.model); expect(await ask()).toBe(sonnet.model); expect(states.at(-1).switched.toName).toBe('Sonnet');
  out.add(sonnet.model);
  const error=await ask().catch(e=>e); expect(error).toBeInstanceOf(QuotaOut); expect(error.until).toBe(far);
  expect(states.some(s=>s.waitUntil)).toBe(false);
  out.delete(cfg.model); expect(await ask()).toBe(cfg.model); expect(states.at(-1).switched).toBeUndefined();
  expect(asked).toEqual([gpt.model,sonnet.model,cfg.model]);
  // A workspace without a grant for the other provider is never moved onto it.
  const sub=path.join(dir,'subscriptions'); mkdirSync(sub,{recursive:true});
  writeFileSync(path.join(sub,'routing.json'),JSON.stringify({team:{claude:[],codex:[]}}));
  expect(await comparableModels(dir,'team',cfg,cfg)).toEqual([]);
}));
