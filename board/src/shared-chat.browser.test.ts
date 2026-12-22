import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

async function freePorts() {
  const servers = [createServer(), createServer()];
  try {
    return await Promise.all(servers.map(server => new Promise<number>((resolve, reject) =>
      server.once("error", reject).listen(0, "127.0.0.1", () => resolve((server.address() as { port: number }).port)))));
  } finally {
    await Promise.all(servers.map(server => new Promise(resolve => server.close(resolve))));
  }
}

// Only the AI subscriptions are fixtures. Use real HTTPS sessions, worker processes, Git and chat persistence.
test('Mine and Everyone in workspace and project chats with Claude and GPT', async()=>{
 const [port,teamPort]=await freePorts(), dir=mkdtempSync(path.join(tmpdir(),'team-chat-'));
 const root=path.join(dir,'workspaces'),data=path.join(dir,'data'),home=path.join(dir,'home'),bin=path.join(dir,'bin'),code=path.join(dir,'code');
 const board=path.join(root,'team','.board'),host='board.example.test',origin='https://'+host,owner='http://127.0.0.1:'+port,ws='/api/rays/team';
 const write=(f:string,v:unknown)=>writeFileSync(f,JSON.stringify(v));
 for(const folder of [board,home,bin,code,path.join(data,'chatgpt-plan'),path.join(data,'subscriptions','claude-backup')]) mkdirSync(folder,{recursive:true});
 writeFileSync(path.join(root,'team','GOALS.md'),'# Team');
 write(path.join(data,'settings.json'),{root,codeRoot:code,port,publicBoard:{port:teamPort,host,teamAccounts:true},token:randomUUID(),runtime:process.execPath,runtimeArgs:[],ownsRoot:true,agent:'claude-code',scheduledChecks:false});
 write(path.join(data,'subscriptions','state.json'),{accounts:[{provider:'claude',id:'backup'}],active:{}});
 for(const profile of [path.join(home,'.claude'),path.join(data,'subscriptions','claude-backup')]) {
   mkdirSync(profile,{recursive:true});
   if(process.platform==='linux')write(path.join(profile,'.credentials.json'),{claudeAiOauth:{refreshToken:'fixture'}});
 }
 write(path.join(data,'chatgpt-plan','profile.json'),{scope:'chatgpt.tokens.use.direct',expiry:Date.now()+3600000,access:'test-not-for-browser'});
 write(path.join(board,'harness.json'),{provider:'codex',auth:'chatgpt-plan',model:'gpt-6.3-astra',workflow:'delivery'});
 const claude='claude-opus-5-6',gpt='gpt-6.3-astra';
 const entry=(id:string)=>({at:Date.now(),models:[{id,name:id}]});
 write(path.join(board,'model-catalog.json'),{claude:entry(claude),'claude-code':entry(claude),'chatgpt-plan':entry(gpt)});
 writeFileSync(path.join(bin,'claude'),`#!/bin/sh
if [ "$1" = auth ]; then echo '{"loggedIn":true}'; exit; fi
cat >/dev/null
if [ -z "$CLAUDE_CONFIG_DIR" ]; then echo '{"type":"result","is_error":true,"result":"usage limit reached"}'; exit 1; fi
echo '{"type":"result","is_error":false,"result":"answered","structured_output":{"text":"answered by backup","calls":[]}}'
`,{mode:0o755});
 const child=Bun.spawn([process.execPath,new URL('./server.ts',import.meta.url).pathname],{env:{NODE_ENV:'test',HOME:home,USERPROFILE:home,PATH:bin+path.delimiter+process.env.PATH,APETOWN_HOME:data,GIT_AUTHOR_NAME:'Test',GIT_AUTHOR_EMAIL:'t@local',GIT_COMMITTER_NAME:'Test',GIT_COMMITTER_EMAIL:'t@local'},stdout:'ignore',stderr:'inherit'});
 const req=(url:string,init?:RequestInit)=>fetch('http://127.0.0.1:'+teamPort+url,{...init,redirect:'manual',headers:{host,'x-forwarded-proto':'https',...init?.headers}});
 try {
  for(let i=0;i<80;i++){if(await fetch(owner+'/health').then(r=>r.ok,()=>false))break;await Bun.sleep(50);}
  const html=await fetch(owner+'/board/p/team').then(r=>r.text()),token=JSON.parse(/id="board-page-data">([^<]+)/.exec(html)![1]!).token;
  const post=(route:string,body:object)=>fetch(owner+ws+route,{method:'POST',headers:{origin:owner,'x-decision-token':token,'content-type':'application/json'},body:JSON.stringify(body)});
  const project=randomUUID();expect((await post('/projects',{id:project,title:'Demo',repository:{kind:'new'}})).status).toBe(201);
  async function login(name:string){
   const temp='temporary-one',password='strong-fixture-password';
   expect((await post('/people',{action:'add',name,username:name.toLowerCase(),password:temp})).status).toBe(200);
   const form=(url:string,body:Record<string,string>,cookie='')=>req(url,{method:'POST',headers:{origin,cookie},body:new URLSearchParams(body)}).then(r=>r.headers.get('set-cookie')!.split(';')[0]!);
   const cookie=await form('/account/password',{current:temp,password,confirmation:password},await form('/sign-in',{username:name.toLowerCase(),password:temp}));
   const page=await req('/api/board/page-token',{method:'POST',headers:{cookie,origin,'sec-fetch-site':'same-origin'}}).then(r=>r.json());
   const ask=(route:string,body?:object)=>req(ws+route,{headers:{cookie,origin,'x-decision-token':page.token,'content-type':'application/json'},...(body?{method:'POST',body:JSON.stringify(body)}:{})});
   return {cookie,ask};
  }
  const ann=await login('Ann'),bob=await login('Bob');
  expect((await req('/api/board/subscriptions',{headers:{cookie:ann.cookie}})).status).toBe(403);
  const agent=await ann.ask('/agent').then(r=>r.json());expect(agent.id).toBeTruthy();
  const first=randomUUID(),next=randomUUID();
  const sent=await ann.ask('/projects/'+project+'/chat',{text:'Ann project question',id:first,once:true,model:claude,effort:'high'});
  expect(sent.status).toBe(202);const chat=(await sent.json()).id;
  const ask=async(user:typeof ann,id:string,text:string,turn=randomUUID())=>expect((await user.ask('/chats/'+id,{id:turn,text,once:true,model:claude,effort:'high'})).status).toBe(202);
  await ask(bob,chat,'Bob project question',next);
  await ask(ann,agent.id,'Ann workspace question');await ask(bob,agent.id,'Bob workspace question');
  for(const id of [chat,agent.id]){
   let d:any;
   for(let i=0;i<160;i++) {d=await ann.ask('/chats/'+id).then(r=>r.json());if(!d.busy && d.turns.length===2)break;await Bun.sleep(75);}
   expect(d.turns.map((t:any)=>t.answer||t.error)).toEqual(['answered by backup','answered by backup']);
   if(id===chat)expect(d.turns.map((t:any)=>t.id)).toEqual([first,next]);
   expect(d.turns.map((t:any)=>t.by)).toEqual(['Ann','Bob']);expect(d.turns[0].switchReason).toContain('quota');
   expect(d.turns[0].model).toBe(claude);expect(d.turns[0].effort).toBe('high');expect(d.model).toBe(gpt);
   expect(JSON.stringify(d)).not.toMatch(/test-not-for-browser|affinity|claude-backup/);
  }
  const key=path.join(dir,'key'),cert=path.join(dir,'cert');
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-days','1','-subj','/CN='+host],{stdio:'ignore'});
  let cookie=ann.cookie;
  const proxy=Bun.serve({hostname:'127.0.0.1',port:0,tls:{key:Bun.file(key),cert:Bun.file(cert)},async fetch(request){
   const u=new URL(request.url); if(u.host!==host)return new Response(null,{status:404});
   const headers=new Headers(request.headers);headers.delete('accept-encoding');headers.delete('content-length');headers.set('cookie',cookie);
   return req(u.pathname+u.search,{headers:Object.fromEntries(headers),method:request.method,body:request.method==='POST'?await request.arrayBuffer():undefined});
  }});
  const browser=await (await import('puppeteer-core')).default.launch({executablePath:process.env.HARNESS_CHROME||(process.platform==='darwin'?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':'/usr/bin/chromium'),args:['--no-sandbox','--ignore-certificate-errors','--no-proxy-server',`--host-resolver-rules=MAP ${host} 127.0.0.1:${proxy.port}, MAP * ~NOTFOUND`]});
  try {
   for(const name of ['Ann','Bob']){
    cookie=name==='Ann'?ann.cookie:bob.cookie;
    const tab=await browser.newPage();tab.setDefaultTimeout(5500);tab.on('pageerror',e=>console.error(String(e)));
    await tab.setViewport({width:1320,height:820});
    for (const kind of ['workspace','project']) {
     await tab.goto(origin+'/board/p/team'+(kind==='project'?'?project='+project:''),{waitUntil:'domcontentloaded'});
     await tab.waitForSelector('#chat-audience button[aria-pressed=true]',{visible:true});
     await tab.waitForFunction(q=>document.querySelector('#parallel-log')?.textContent?.includes(q),{},name+' '+kind+' question');
     const log=()=>tab.$eval('#parallel-log',el=>el.textContent);
     expect(await log()).not.toContain((name==='Ann'?'Bob':'Ann')+' '+kind+' question');
     expect(await tab.$$eval('#parallel-log .ex',els=>els.length)).toBe(1);
     await tab.click('#chat-audience button:last-child');expect(await tab.$$eval('#parallel-log .ex',els=>els.length)).toBe(2);
     expect(await tab.$$eval('#parallel-log .turn-by',els=>els.map(e=>e.textContent))).toEqual(['Ann','Bob']);
     await tab.waitForSelector('#parallel-model:not(:disabled)');
     expect(await tab.$$eval('#parallel-model optgroup',els=>els.map(e=>e.label))).toEqual(['Claude','GPT']);
     if(kind==='project') {
      const target=name==='Ann'?claude:gpt;
      const saved=tab.waitForResponse(r=>r.url().endsWith('/chats/'+chat+'/model'));
      await tab.select('#parallel-model',target);expect((await saved).status()).toBe(200);
      expect((await ann.ask('/chats/'+chat).then(r=>r.json())).model).toBe(target);
      expect((await ann.ask('/chats/'+agent.id).then(r=>r.json())).model).toBe(gpt);
      if(process.env.CHAT_SHOT)await tab.screenshot({path:process.env.CHAT_SHOT as `${string}.png`});
     }
    }
    if(name==='Bob'){
     await tab.goto(origin+'/board/p/team?project='+project+'#turn-'+first,{waitUntil:'domcontentloaded'});
     await tab.reload({waitUntil:'domcontentloaded'});
     await tab.waitForSelector('#turn-'+first,{visible:true});
     expect(await tab.$eval('#chat-audience button[aria-pressed=true]',e=>e.textContent)).toBe('Everyone');
    }
    await tab.close();
   }
  } finally {await browser.close();proxy.stop(true);}
 } finally {child.kill();await child.exited;rmSync(dir,{recursive:true,force:true});}
},35000);
