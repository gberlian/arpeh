import {test,expect} from 'bun:test';
import chrome from 'puppeteer-core';
import {demo} from './split-demo';
test('both frames switch and memory updates without reloading voice',async()=>{
 const browser=await chrome.launch({executablePath:process.env.HARNESS_CHROME||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
 const server=demo(0);
 try{
 const p=await browser.newPage();p.setDefaultTimeout(4500);
 await p.goto(server.url.href);
 for(const id of ['a','b']){
 if(id==='b')await p.select('select',id);
 const voice=await p.waitForFrame(f=>f.url().endsWith('/voice/'+id));
 const brain=await p.waitForFrame(f=>f.url().endsWith('/memory?id='+id));
 await brain.waitForFunction(()=>document.body.innerText.includes('No memories'));
 await voice.click('button');
 await brain.waitForSelector('article');
 expect(await brain.$eval('article',n=>n.textContent)).toContain(id==='a'?'evening calls':'tea');
 expect(voice.detached).toBe(false);
 expect(p.frames()).toHaveLength(3);
 }
 }finally{server.stop(true);await browser.close()}
},16000);
