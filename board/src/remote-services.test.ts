import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { memberMay } from './people.ts';
import { remoteServiceHint, remoteServices, remoteServiceResponse, remoteStatusText, safeLogTail, type ServiceBinding } from './remote-services.ts';

test('private bindings scope service reads to one host, workspace, manager and service; disconnected is unknown', async () => {
  const dir = mkdtempSync(path.join(tmpdir(),'service-test-'));
  const b:ServiceBinding = {workspace:'local',project:'project',id:'vpn',host:'server',scope:'runtime',manager:'bgrun',name:'vpn-console',label:'VPN',serverOnly:true};
  const config = (url:string) => writeFileSync(path.join(dir,'remote-boards.json'), JSON.stringify([{name:'server',url}]));
  const calls:string[] = [];
  let managed = false, redirect = false;
  const bridge = Bun.serve({hostname:'127.0.0.1', port:0,fetch(req){
    const {pathname,search} = new URL(req.url);
    calls.push(req.method+' '+pathname+search);
    if(req.headers.has('authorization') || req.headers.has('cookie')) return new Response('denied',{status:403});
    if (redirect) return Response.redirect(new URL('/unexpected',req.url));
    if (pathname==='/api/board/shared/services') return Response.json({projects:[{ray:'runtime',services:[{name:'vpn-console',managed,status:'running',pid:22,address:'http://127.0.0.1:45574/',command:'secret-value',directory:'/private'},{name:'not-bound',pid:33}]}]});
    return Response.json({output:'api_key=secret-value\nstdout line\n',notice:'secret-value'});
  }});
  const route = '/api/rays/local/remote-services';
  const logs = '/vpn/logs?stream=stdout';
  const ask = (suffix='',owner=true,method='GET',headers={}) => remoteServiceResponse(new Request('http://localhost'+route+suffix,{method,headers}),owner,dir);
  try {
    config(bridge.url.origin);
    writeFileSync(path.join(dir,'service-bindings.json'),JSON.stringify([b]));
    expect(memberMay('local','GET',route,new URLSearchParams())).toBe(false);
    expect((await ask(logs,false)).status).toBe(403);
    expect((await ask(logs,true,'GET',{'sec-fetch-site':'cross-site'})).status).toBe(403);
    expect((await ask('/vpn/restart',true,'POST')).status).toBe(405);
    expect((await ask('/unknown/logs?stream=stdout')).status).toBe(404);
    expect((await ask(logs+'&url=http://example.org')).status).toBe(400);
    expect((await ask('/vpn/logs?stream=../unexpected')).status).toBe(400);
    expect(calls).toHaveLength(0);
    const output = await (await ask(logs,true,'GET',{cookie:'abc',authorization:'abc'})).text();
    expect(output).toContain('stdout line');
    for(const value of ['secret-value','127.0.0.1','not-bound','/private','command']) expect(output).not.toContain(value);
    expect(calls).toEqual(['GET /api/board/shared/services?project=runtime','GET /api/rays/runtime/services/vpn-console/logs?stream=stdout']);
    expect(remoteServiceHint('local','project',dir)).toContain('server only');
    expect(await remoteStatusText('local','other',dir)).toBe('');
    expect(await remoteStatusText('local','project',dir)).toContain('running PID 22');
    writeFileSync(path.join(dir,'settings.json'),JSON.stringify({port:bridge.port}));
    const count=calls.length;
    expect((await ask(logs)).status).toBe(503);
    expect(calls.length).toBe(count);
    rmSync(path.join(dir,'settings.json'));
    managed=true;
    expect((await ask(logs)).status).toBe(503);
    expect(calls.at(-1)).toContain('shared/services');
    redirect=true;
    expect((await ask(logs)).status).toBe(503);
    expect(calls.at(-1)).not.toContain('unexpected');
    config('https://example.invalid');
    expect(await remoteStatusText('local','project',dir)).toContain('unknown');
    config(bridge.url.origin);
    bridge.stop(true);
    expect((await (await ask()).json()).services[0].status).toBe('unknown');
    expect((await ask(logs)).status).toBe(503);
  } finally { bridge.stop(true); rmSync(dir,{recursive:true,force:true}); }
});
test('log tail suppresses common credentials and limits output', () => {
  const lines = ['Bearer ABC','Authorization: Basic ABC','https://user:ABC@host','https://host/a?code=ABC','password: ABC','{"apiKey":"ABC"}','Set-Cookie: ABC','-----BEGIN PRIVATE KEY-----\nABC\n-----END PRIVATE KEY-----','123456789:ABC123456789123456789','BOT_TOKEN=ABC','sk-ABC','auth=ABC'];
  expect(safeLogTail(lines.join('\n'))).not.toContain('ABC');
  expect(safeLogTail('old\n'+'ok\n'.repeat(100))).not.toContain('old');
});

test('legacy migration has no write or log path and missing SDK never reaches the old board',async()=>{
  const dir=mkdtempSync(path.join(tmpdir(),'services-legacy-'));
  try {
    const b:ServiceBinding={workspace:'demo',project:'app',id:'live',host:'server',scope:'demo',manager:'legacy',name:'youtube2-app',label:'app'};
    const file=path.join(dir,'service-bindings.json');
    const ask=(suffix='',method='GET')=>remoteServiceResponse(new Request('http://localhost/api/rays/demo/remote-services'+suffix,{method,headers:{origin:'http://localhost'}}),true,dir);
    writeFileSync(file,JSON.stringify([b]));
    for (const action of ['stop','start','restart']) expect((await ask('/live/'+action,'POST')).status).toBe(405);
    expect((await ask('/live/logs?stream=stdout')).status).toBe(405);
    expect((await (await ask()).json()).services[0]).toMatchObject({status:'unknown',controls:null,outdated:false,logs:false});
    writeFileSync(file,JSON.stringify([{...b,manager:'bgrun',transport:'sdk',user:'apps'}]));
    expect((await (await ask()).json()).services[0]).toMatchObject({status:'unknown',controls:null,outdated:false,logs:false});
    expect((await ask('/live/logs?stream=stdout')).status).toBe(503);
    const {parseStatus}=await import('./legacy-service-status');
    expect(parseStatus('Id=app.service\nMainPID=11\nLoadState=loaded\nActiveState=active\n\nId=old.service\nLoadState=not-found\nActiveState=inactive')).toEqual([{name:'app',pid:11,status:'running'}]);
    expect(()=>parseStatus('')).toThrow();
  } finally {rmSync(dir,{recursive:true,force:true});}
});

test('a board older than its saved links says an update is pending instead of unknown', async () => {
  const dir=mkdtempSync(path.join(tmpdir(),'services-newer-'));
  try {
    const b={workspace:'demo',project:'app',id:'live',host:'server',scope:'demo',manager:'bgrun',transport:'sdk',user:'apps',name:'app',label:'app'};
    const save=(...rows:object[])=>writeFileSync(path.join(dir,'service-bindings.json'),JSON.stringify(rows));
    const down=async()=>{throw Error('offline');};
    const read=(pending:boolean,changed:boolean)=>remoteServices('demo',undefined,dir,down as never,{updatePending:()=>pending,changedSinceStart:()=>changed});
    save({...b,transport:'next',region:'x'},{...b,id:'second'});
    expect((await read(true,false)).map(r=>r.status)).toEqual(['update-pending','unknown']);
    expect((await read(false,false)).map(r=>r.status)).toEqual(['update-needed','unknown']);
    save(b);
    expect((await read(true,true))[0]).toMatchObject({status:'update-pending',outdated:false,controls:null,logs:false});
    expect((await read(true,false))[0]!.status).toBe('unknown');
    expect((await read(false,true))[0]!.status).toBe('unknown');
  } finally {rmSync(dir,{recursive:true,force:true});}
});
