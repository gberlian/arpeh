import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { withTeam } from './shared-chat-fixture';

// Owner 22 Dec: a Sent to link opens the target turn in the same tab, and Back returns to the chat it was clicked in.
test('a Sent to link opens its turn in the same tab for a project, another workspace and another board, and Back returns',async()=>withTeam(async({ann,agent,owner,browser,origin,board,project,claude,post})=>{
  const root=path.dirname(path.dirname(board)),two=path.join(root,'two','.board');
  mkdirSync(two,{recursive:true});writeFileSync(path.join(root,'two','GOALS.md'),'# Two');
  for(const file of ['harness.json','model-catalog.json'])copyFileSync(path.join(board,file),path.join(two,file));
  const html=await fetch(owner+'/board/p/two').then(r=>r.text()),token=JSON.parse(/id="board-page-data">([^<]+)/.exec(html)![1]!).token;
  const postTwo=(route:string,body:object)=>fetch(owner+'/api/rays/two'+route,{method:'POST',headers:{origin:owner,'x-decision-token':token,'content-type':'application/json'},body:JSON.stringify(body)});
  const second=randomUUID(),far=randomUUID();
  expect((await post('/projects',{id:second,title:'Second',repository:{kind:'new'}})).status).toBe(201);
  expect((await postTwo('/projects',{id:far,title:'Far',repository:{kind:'new'}})).status).toBe(201);
  const start=async(ws:string,send:typeof post,id:string)=>{
    const sent=await send('/projects/'+id+'/chat',{id:randomUUID(),text:'Prepare',model:claude,effort:'high'});
    expect(sent.status).toBe(202);
    const chat=(await sent.json()).id as string;
    for(let i=0;i<150;i++){if(!(await fetch(owner+'/api/rays/'+ws+'/chats/'+chat).then(r=>r.json())).busy)return chat;await Bun.sleep(60);}
    throw Error('Worker still busy');
  };
  const save=(folder:string,chat:string,id:string,text:string,events:object[]=[])=>{
    const turns=path.join(folder,'harness','chats',chat,'turns');mkdirSync(turns,{recursive:true});
    const at=new Date().toISOString();
    writeFileSync(path.join(turns,id+'.json'),JSON.stringify({id,at,text,answer:(text+' answer\n\n').repeat(8),endedAt:at}));
    if(events.length)writeFileSync(path.join(turns,id+'.jsonl'),events.map(e=>JSON.stringify(e)).join('\n')+'\n');
  };
  const target=async(folder:string,chat:string)=>{
    const id=randomUUID();
    for(let i=0;i<9;i++){save(folder,chat,i===3?id:randomUUID(),i===3?'The sent request':'Filler '+i);await Bun.sleep(3);}
    return id;
  };
  const demo=await start('team',post,project),near=await start('team',post,second),other=await start('two',postTwo,far);
  const nearTurn=await target(board,near),farTurn=await target(two,other);
  const call=(name:string,id:string,input:object,output:string)=>[{kind:'start',name,title:'Send',id,input},{kind:'end',id,output,failed:false}];
  const events=[
    ...call('project_message','a',{project:second,text:'Request near'},'Sent to Second (turn '+nearTurn+').'),
    ...call('workspace_message','b',{text:'Request far'},'Sent to two · Far (turn '+farTurn+'); its agent started a turn. Opens at /board/p/two?project='+far+'#turn-'+farTurn+'.'),
    ...call('workspace_message','c',{text:'Request server'},'Sent to team · Second (turn '+nearTurn.replace(/^./,c=>c==='0'?'1':'0')+') on the server board. Opens at '+origin+'/board/p/team?project='+second+'#turn-'+nearTurn+'.'),
  ];
  const source=randomUUID(),fromWorkspace=randomUUID();
  save(board,demo,source,'Source',events);save(board,agent.id,fromWorkspace,'Workspace source',events);
  const tab=await browser.newPage();tab.setDefaultTimeout(9000);tab.on('pageerror',e=>console.error(String(e)));
  await tab.setViewport({width:1320,height:820});
  const inView=(id:string)=>tab.waitForFunction((key:string)=>{
    const turn=document.getElementById('turn-'+key),log=document.getElementById('parallel-log');if(!turn||!log)return false;
    const a=turn.getBoundingClientRect(),b=log.getBoundingClientRect();return a.height>0&&a.top<b.bottom&&a.top>=b.top-5;
  },{},id);
  const tabs=async()=>(await browser.pages()).length;
  for(const [from,url] of [[source,owner+'/board/p/team?project='+project],[fromWorkspace,owner+'/board/p/team']] as const){
    await tab.goto('about:blank');await tab.goto(url,{waitUntil:'domcontentloaded'});
    const count=await tabs();
    for(const [n,where,id] of [[1,owner+'/board/p/team?project='+second,nearTurn],[2,owner+'/board/p/two?project='+far,farTurn],[3,origin+'/board/p/team?project='+second,nearTurn]] as const){
      const link='#turn-'+from+' .turn-produced a:nth-of-type('+n+')';
      await tab.waitForSelector(link,{visible:true});await Bun.sleep(700);
      await tab.$eval(link,e=>e.scrollIntoView({block:'center'}));
      await tab.hover(link);await tab.waitForSelector('[data-sent-preview]');
      expect(await tab.$eval('[data-sent-preview]',e=>e.textContent)).toContain('Request');
      await tab.click(link);
      await inView(id);
      expect(tab.url()).toBe(where+'#turn-'+id);expect(await tabs()).toBe(count);
      await Bun.sleep(900);expect(await tab.$('[data-sent-preview]')).toBeNull();
      await inView(id);
      if(process.env.SENT_SHOT&&n===1&&from===source)await tab.screenshot({path:process.env.SENT_SHOT as `${string}.png`});
      await Bun.sleep(700);
      await tab.goBack({waitUntil:'domcontentloaded'});
      await tab.waitForSelector('#turn-'+from,{visible:true});
      expect(tab.url()).toBe(url);
      console.log((from===source?'project':'workspace')+' chat, link '+n+': same tab, turn in view, Back returned');
    }
    for(const n of [1,2]){
      const link='#turn-'+from+' .turn-produced a:nth-of-type('+n+')',before=await tabs();
      await tab.waitForSelector(link,{visible:true});await Bun.sleep(700);
      await tab.$eval(link,e=>e.scrollIntoView({block:'center'}));
      await tab.click(link,{button:'middle'});
      for(let i=0;i<40&&await tabs()===before;i++)await Bun.sleep(50);
      expect(await tabs()).toBe(before+1);expect(tab.url()).toBe(url);
      await (await browser.pages()).at(-1)!.close();await tab.bringToFront();
    }
  }
  expect(ann.cookie).toBeTruthy();
  await tab.close();
}),90000);
