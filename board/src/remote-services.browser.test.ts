import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { injectTheme, readThemes } from './themes.ts';
import { projectPage } from './projects-page.ts';
import { injectSidebar } from './personal-sidebar.ts';
import { buildBoardClients } from './client-entry.ts';
import { remoteServiceResponse } from './remote-services.ts';

// Render the checkout client against the running board's read-only shell. The test bridge and both
// log sources are ephemeral; the optional live smoke test reads the owner's two bindings without mutations.
const origin = 'http://127.0.0.1:' + (process.env.APETOWN_BOARD_PORT || '5197');
const smoke = process.env.SERVICE_SMOKE_DIR;
const chrome = process.env.HARNESS_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
async function check(ray:string,project:string,dir:string,fixture:boolean) {
  const name = 'preview-catchup-f1bc3357cb07578d';
  const local = {name,label:'catchup',directory:`/chats/${project}/checkout`,address:'http://127.0.0.1:42745/',pid:111,status:'running',managed:true,separateLogs:true};
  let reads = 0, disconnected = false, localLogs = 0;
  const bridge = fixture ? Bun.serve({hostname:'127.0.0.1',port:0,fetch(req){
    const u = new URL(req.url);
    if (disconnected) return new Response('',{status:503});
    if (u.pathname === '/api/board/shared/services') return Response.json({projects:[{ray:'runtime',services:[{...local,directory:'/server',pid:222}]}]});
    if (u.pathname === '/api/rays/runtime/services/'+name+'/logs') return Response.json({output:`Server ${u.searchParams.get('stream')} ${++reads}\nAPI_KEY=private`});
    return new Response('',{status:404});
  }}) : null;
  if (bridge) {
    writeFileSync(path.join(dir,'remote-boards.json'), JSON.stringify([{name:'server',url:bridge.url.origin}]));
    writeFileSync(path.join(dir,'service-bindings.json'), JSON.stringify([{workspace:ray,project,id:'live',label:'catchup',host:'server',scope:'runtime',manager:'arpeh',name,site:'https://example.org'}]));
  }
  const assets = await buildBoardClients();
  const browser = await puppeteer.launch({executablePath:chrome,headless:true,args:['--no-sandbox']});
  try {
    const page = await browser.newPage();
    const html = injectSidebar(injectTheme(projectPage(ray,'test'),readThemes(dir),true,false,ray),{guest:false,name:'Tester',workspace:null});
    page.setDefaultTimeout(8500);
    await page.setViewport({width:1380,height:880});
    const errors:string[] = [];
    page.on('pageerror',e => errors.push(String(e).slice(0,120)));
    await page.setRequestInterception(true);
    page.on('request', async r => {
      try {
        const u = new URL(r.url());
        if (u.origin !== origin || r.method() !== 'GET') return await r.abort();
        const p = u.pathname;
        if (p === '/board/p/'+ray) return await r.respond({contentType:'text/html',body:html});
        const bundle = assets.get(p);
        if (bundle) return await r.respond({contentType:'text/javascript',body:await bundle.text()});
        if (p === '/api/board/shared/services') {
          const data = fixture ? {projects:[{ray,services:[local]}]} : await fetch(u).then(r=>r.json());
          return await r.respond({contentType:'application/json',body:JSON.stringify({...data,localHost:'Mac'})});
        }
        if (p.startsWith(`/api/rays/${ray}/remote-services`)) {
          const res = await remoteServiceResponse(new Request(u),true,dir);
          return await r.respond({status:res.status,contentType:'application/json',body:await res.text()});
        }
        if (p.includes('/services/') && p.endsWith('/logs')) {
          localLogs++;
          if (fixture) return await r.respond({contentType:'application/json',body:JSON.stringify({output:'Mac output'})});
        }
        await r.continue();
      } catch { await r.abort().catch(()=>{}); }
    });
    const row = (host:string) => '#project-details .host-service[data-host="'+host+'"]';
    const log = '[data-service-log]';
    const wait = (s:string,part:string) => page.waitForFunction((sel,text)=>document.querySelector(sel)?.textContent?.includes(text),{},s,part);
    await page.goto(`${origin}/board/p/${ray}?project=${project}`,{waitUntil:'domcontentloaded'});
    await page.waitForSelector('[data-project-detail=services]',{visible:true});
    await page.click('[data-project-detail=services]');
    await wait(row('server'),'Server · live');
    if (fixture || ray==='youtube2') await wait(row('local'),'Mac preview');
    if (fixture) {
      await wait(row('local'),'PID 111'); await wait(row('server'),'PID 222');
      for (const host of ['server','local']) await wait(row(host),'42745');
      expect(await page.$$eval('#project-details .host-service',xs=>xs.length)).toBe(2);
      await page.click(row('local')+' button'); await wait(log,'Mac output');
      await wait('.service-detail h2','Mac preview');
      await page.keyboard.press('Escape');
    } else {
      console.log(ray,await page.$$eval('#project-details .host-service',xs=>xs.map(x=>x.textContent)));
      expect(await page.$eval(row('server'),x=>x.textContent)).toContain('Running');
      if(ray==='youtube2') expect(await page.$eval(row('server')+' a',a=>a.getAttribute('href'))).toBe('https://youtube2.xyz');
      if (ray==='vpn-service-1') expect(await page.$eval(row('server')+' a',a=>a.getAttribute('href'))).toBe('http://127.0.0.1:5195/board/p/vpn-service-1?project='+project);
      if(process.env.SERVICE_SHOT) await (await page.waitForSelector('#project-details'))!.screenshot({path:`${process.env.SERVICE_SHOT}/${ray}.png`});
    }
    const count = localLogs;
    await page.click(row('server')+' button'); await wait('.service-detail h2','Server · live');
    expect(await page.$('#svc-restart')).toBeNull();
    for (const stream of ['stdout','stderr']) {
      await page.click(`[data-log-stream=${stream}]`);
      if (fixture) {
        await wait(log,'Server '+stream);
        expect(await page.$eval(log,x=>x.textContent)).not.toContain('private');
      } else {
        await page.waitForFunction(sel=>{const text=document.querySelector(sel)?.textContent;return text && text!=='Loading…' && !text.includes('unavailable') && !text.startsWith('No ');},{},log);
        console.log(ray,stream,await page.$eval(log,x=>x.textContent?.length),'characters displayed');
      }
    }
    if (fixture) {
      const before = reads;
      await page.click('[data-log-refresh]'); await wait(log,`Server stderr ${before+1}`);
      disconnected = true;
      await page.click('[data-log-refresh]'); await wait(log,'Server logs unavailable');
      await wait('[data-service-state]','Unknown');
      await page.keyboard.press('Escape');
      await page.click('[data-services-refresh]'); await wait(row('server'),'Unknown'); await wait(row('local'),'Running');
    }
    expect(localLogs).toBe(count);
    expect(errors).toEqual([]);
  } finally { await browser.close(); bridge?.stop(true); }
}

test('Mac preview and live server have separate logs even at one name and port',async()=>{
  const dir=mkdtempSync(path.join(tmpdir(),'services-ui-'));
  try {
    const ray=process.env.APETOWN_BOARD_WORKSPACE || 'arpeh';
    const project=(await (await fetch(`${origin}/api/rays/${ray}/projects`)).json()).projects[0].id;
    await check(ray,project,dir,true);
    console.log('Same name and port: Mac PID 111, server PID 222. Logs and refresh stay on the selected host. Bridge down → Unknown, never Mac logs.');
  } finally { rmSync(dir,{recursive:true,force:true}); }
},30000);
if(smoke) test('live service reads',async()=>{
  await check('youtube2','029f19af-40e5-4469-8362-350da6a86fc8',smoke,false);
  await check('vpn-service-1','50c5dee6-4f39-4d89-a404-bd1666bcc781',smoke,false);
},45000);
