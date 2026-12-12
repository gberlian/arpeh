import {identify} from './telegram'
import {stageMemory} from './agent'
import {readFileSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
const key=readFileSync('/opt/velenie3/result.key')
const mac=(s:string)=>new Bun.CryptoHasher('sha256',key).update(s).digest('hex')
type Person={id:string,name:string,username:string}
const codes=new Map<string,{who:Person,until:number}>(), links=new Map<string,{who:Person,until:number,owner:string}>()
export function resolve(token:string){
 const [kind,id,expiry,sig,...extra]=token.split('.')
 if(kind!=='stage'||extra.length||!/^([a-f0-9]{2,160})$/.test(id)||!(+expiry>Date.now())||mac(`stage.${id}.${expiry}`)!==sig)return null
 if(id.length===48){const l=links.get(id);return l&&l.until>Date.now()?l.who:null}
 return {id:'stage-'+id,name:'',username:''}
}
export async function conversations(req:Request){
 const deny=()=>new Response(null,{status:403}),json=(v:any)=>Response.json(v,{headers:{'Cache-Control':'no-store'}})
 if(req.method!=='POST'||req.headers.get('origin')!=='https://velenie3.arpeh.xyz')return deny()
 const {init,token,code,selected}=await req.json().catch(()=>null)||{}
 for(const map of [codes,links])for(const [k,v] of map)if(v.until<=Date.now())map.delete(k)
 if(typeof init==='string'){
 const who=identify(req,init,'');if(!who?.id.startsWith('tg-'))return deny()
 const pin=randomBytes(6).toString('hex');codes.set(pin,{who,until:Date.now()+300000});return json({pin})}
 const me=typeof token==='string'&&resolve(token);if(!me||!me.id.startsWith('stage-'))return deny()
 let active=selected||''
 if(code){const c=codes.get(code);if(!c)return deny();codes.delete(code);active=randomBytes(24).toString('hex');links.set(active,{owner:me.id,who:c.who,until:Date.now()+3600000})}
 const options=[{id:'',label:'My board conversation'}];let voice=token,who=me
 for(const [id,l] of links)if(l.owner===me.id){options.push({id,label:l.who.username?'@'+l.who.username:l.who.name||'Telegram · '+l.who.id.slice(-4)});if(active===id){const data=`stage.${id}.${Math.min(l.until,+token.split('.')[2])}`;voice=data+'.'+mac(data);who=l.who}}
 if(active&&voice===token)return deny()
 return json({options,active,voice,memory:stageMemory(who)})
}
