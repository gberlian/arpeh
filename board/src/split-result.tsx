/** @jsxImportSource tradjs/client */
import {render} from 'tradjs/client';

// Served at / and /memory on a dedicated authenticated Result origin.
const root = document.body.appendChild(document.createElement('main'));
const css = document.head.appendChild(document.createElement('style'));
css.textContent = `body{margin:0;font:14px system-ui;color:#203c38;background:#f7faf9}header{display:flex;align-items:center;gap:10px;padding:10px 14px;height:36px;background:white;border-bottom:1px solid #dce5e2}select{font:inherit;color:inherit;padding:6px;border:1px solid #bacdc7;border-radius:7px;background:white}section{display:grid;grid-template-columns:1fr 1fr;height:calc(100dvh - 57px);gap:1px;background:#dce5e2}iframe{border:none;width:100%;height:100%;background:white}article{margin:16px;border-left:2px solid #169071;padding:4px 12px;overflow-wrap:anywhere}p{margin:12px}small{color:#52746c}article div{margin:6px 0;line-height:1.5}@media(max-width:540px){section{grid-template-columns:1fr;grid-template-rows:1fr 1fr}}`;
async function read(path:string){
  const r=await fetch(path,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000)});
  if(!r.ok) throw Error();
  return r.json();
}
const valid=(id:string)=>/^[a-zA-Z0-9_-]{1,100}$/.test(id);
type Conversation={id:string;label:string};
async function split(){
  try {
    const {sessions,preferred}:{sessions:Conversation[];preferred:string}=await read('/api/sessions');
    const choices=sessions.filter(s=>valid(s.id));
    function choose(id:string){
      const current=choices.find(s=>s.id===id);
      render(<><header>Conversation<select aria-label="Conversation" onChange={(e:Event)=>choose((e.target as HTMLSelectElement).value)}>
        {!current && <option value="">Choose account</option>}
        {choices.map(s=><option key={s.id} value={s.id} selected={s.id===id}>{s.label}</option>)}
      </select></header>{current ? <section key={id}>
        <iframe title="Voice Mini App" allow="microphone" src={'/voice/'+id}/>
        <iframe title="Conversation memory" allow="microphone 'none'" src={'/memory?id='+id}/>
      </section> : <p>{choices.length?'Choose a staging conversation.':'No shared conversations.'}</p>}</>,root);
    }
    choose(preferred);
  }catch{render(<p>Could not load shared conversations. Reopen Result to retry.</p>,root)}
}
async function memory(id:string){
  if(!valid(id)) return;
  try{
    const data:{id:string;changes:{time:string;action:string;text:string}[]}=await read('/api/memory/'+id);
    if(data.id!==id) throw Error();
    render(<><header><strong>Memory</strong><small>Synced {new Date().toLocaleTimeString()}</small></header>
      {data.changes.length?data.changes.map(change=><article><small>{change.time}</small><div><b>{change.action}</b></div>{change.text}</article>):<p>No memories yet.</p>}</>,root);
  }catch{render(<p>Memory disconnected. Retrying…</p>,root)}
  setTimeout(()=>memory(id),1500);
}
if(location.pathname==='/memory') void memory(new URLSearchParams(location.search).get('id')||''); else void split();
