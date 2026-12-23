import { expect, test } from 'bun:test';
import { rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { withTeam } from './shared-chat-fixture';

// 23 Dec: Back while a page was still loading crashed the whole board. The fault is in Bun: 1.2.21 and 1.2.23 crash, 1.5.0 does not.
test.skipIf(Bun.semver.order(Bun.version,'1.5.0')<0)('the board stays up when a page is left while it is still loading',async()=>withTeam(async({owner,browser,dir})=>{
  rmSync(path.join(dir,'data','chatgpt-plan','profile.json'));
  writeFileSync(path.join(dir,'data','subscriptions','state.json'),JSON.stringify({accounts:[{provider:'claude',id:'backup'}],active:{claude:'backup'}}));
  const html=await fetch(owner+'/board/p/team').then(r=>r.text()),token=JSON.parse(/id="board-page-data">([^<]+)/.exec(html)![1]!).token;
  const made=await fetch(owner+'/api/projects/create',{method:'POST',headers:{origin:owner,'x-decision-token':token,'content-type':'application/json'},body:JSON.stringify({name:'second',mission:'Build a guide',purpose:'',provider:'claude',auth:'oauth',replyLanguage:'en'})});
  expect(made.status).toBe(200);
  let up=true,done=false,rounds=0;
  const watch=(async()=>{while(up&&!done){up=await fetch(owner+'/health').then(r=>r.ok,()=>false);await Bun.sleep(40);}})();
  const tab=await browser.newPage();tab.setDefaultTimeout(9000);
  try{
    while(up&&rounds<8){
      await tab.goto(owner+'/board/p/team',{waitUntil:'domcontentloaded'});await Bun.sleep(1500);
      await tab.goto(owner+'/board/p/second',{waitUntil:'domcontentloaded'});
      await tab.goBack({waitUntil:'domcontentloaded'});await Bun.sleep(1000);rounds++;
    }
  }catch(error){if(up)throw error;}
  finally{done=true;await watch;}
  expect(up?'the board stayed up':'the board crashed after '+rounds+' rounds').toBe('the board stayed up');
  await tab.close();
}),60000);
