const build = await Bun.build({entrypoints:[import.meta.dir+'/split-result.tsx'],target:'browser'});
if(!build.success) throw build.logs[0];
const js=await build.outputs[0].text();
export function demo(port:number){
 const sessions=[{id:'a',label:'@sergeyr8manov · demo'},{id:'b',label:'Second tester · demo'}];
 const updates=new Set<string>();
 return Bun.serve({port,hostname:'127.0.0.1',fetch(req){
 const path=new URL(req.url).pathname;
 const html=(body:string)=>new Response('<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>'+body,{headers:{'content-type':'text/html'}});
 if(path==='/'||path==='/memory')return html('<script type=module src=/app.js></script>');
 if(path==='/app.js')return new Response(js,{headers:{'content-type':'text/javascript'}});
 if(path==='/api/sessions')return Response.json({sessions,preferred:'a'});
 const id=path.split('/').pop()!;
 if(sessions.some(s=>s.id===id)){
 if(path==='/voice/'+id)return html(`<style>body{background:#112d30;color:white;display:grid;place-content:center;text-align:center;height:100dvh;margin:0;font:16px system-ui}button{background:#a3edce;border:none;border-radius:24px;padding:14px;font:inherit;cursor:pointer}</style><h2>Voice simulation</h2><p>${id==='a'?'I prefer evening calls.':'I like tea.'}</p><button onclick="fetch('/sample/${id}',{method:'POST'})">Send sample</button>`);
 if(path==='/sample/'+id&&req.method==='POST'){updates.add(id);return new Response('ok')}
 if(path==='/api/memory/'+id)return Response.json({id,changes:updates.has(id)?[{time:'Sample',action:'Remembered',text:id==='a'?'Prefers evening calls':'Likes tea'}]:[]});
 }
 return new Response('',{status:404});
 }});
}
if(import.meta.main)demo(Number(process.env.PORT));
