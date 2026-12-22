import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { withTeam } from "./shared-chat-fixture";

test('Mine and Everyone in workspace and project chats with Claude and GPT', async()=>withTeam(async({ann,bob,agent,browser,origin,project,gpt,claude,loginAs})=>{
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
   for(const name of ['Ann','Bob']){
    loginAs(name==='Ann'?ann:bob);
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
 }),35000);
