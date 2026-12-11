#!/usr/bin/env bun
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Companies, ownerLogin, ownerRequest, tailnetOwner } from './companies.ts';
import { WORKSPACE_REPO_ROUTE, workspaceRepoResponse } from './repos-tab.ts';
import { JOIN_ROUTE, MEMBER_HEADER, PEOPLE_ROUTE, acceptInvite, handlePeople, joinCookie, memberMay, memberOfRequest, personByToken, relinkPerson, inviteAddress, setInviteAddress, tailscaleAddress, throughTailscale } from './people.ts';
import { userInfo as osUserInfo } from 'node:os';
import { injectSidebar } from './personal-sidebar.ts';
import { boardGatePage, joinPage } from './public-pages.ts';
import { workspaceDisplayName } from './workspace-settings.ts';
import { request as forwardRequest } from 'node:http';
import { StatsCache } from './stats.ts';
import { sendNote } from './ray-note.ts';
import { sessionUsage } from './session-usage.ts';
import { chatFor, chatRevision } from './chat-export.ts';
import { DecisionService, authorizeDecisionPost, handleDecisionsApi, MAX_JSON_BYTES } from './decisions.ts';
import { DecisionSharing } from './decision-sharing.ts';
import { CheckService, handleChecksApi } from './checks.ts';
import { handleProjects } from './projects-api.ts';
import { configuredRepoRoot, loadConfig } from './config.ts';
import { notificationScript } from './decision-notifications.ts';
import { BOARD_ICON, BOARD_SW, boardManifest } from './turn-notify-client.ts';
import { settings, loopback, installDir, home } from './config.ts';
import { noteRequest, requestStats, resetRequestStats } from './request-stats.ts';
import { answerByRevision, clearAnswers, keepAnswer, keptAnswer } from './conditional.ts';
// Answers the open pages poll every 2-5 s: one build serves every tab for this long, and an unchanged one is a 304.
const POLLED:[RegExp,number][]=[[/^\/api\/rays\/[a-z0-9-]+\/(?:projects|chats)$/,1500],[/^\/api\/(?:rays|board\/project)\/[a-z0-9-]+\/chat$/,1500],[/^\/api\/board\/shared\/workers$/,4000]];
import { renderDiffPage, renderRangeDiff, serveBlob } from './diff-page.ts';
import { clearFolderMemo, listProjects, projectNames } from './projects.ts';
import { projectsPage, projectPage } from './projects-page.ts';
import { renderDoc, serveDocAsset, safeUnder } from './docs-page.ts';
import { handleHarnessRoutes, isHarnessProject } from './harness-routes.ts';
import { CHATGPT_PLAN_ROUTE, chatGPTPlanCallback, handleChatGPTPlan } from './chatgpt-plan-routes.ts';
import { CHAT_IMAGE_ROUTE, CHAT_IMAGE_SEND_ROUTE, MAX_CHAT_IMAGE_JSON, serveChatImage } from './harness/chat-images.ts';
import { handleProjectChats, PROJECT_CHAT_ROUTE } from './project-chat-routes.ts';
import { handleDeliveryProjects, DELIVERY_ROUTE } from './delivery-project-routes.ts';
import { syncAllPlanCards } from './plan-cards.ts';
import { resumeInterruptedTurns, runningTurns } from './harness/project-chats.ts';
import { forgetQuota, subscriptionUsage } from './harness/subscription-usage.ts';
import { cancelSubscriptionSignIn, listSubscriptions, removeSubscription, startSubscriptionSignIn, submitSubscriptionCode, subscriptionInUse, subscriptionSignInState, useSubscription } from './harness/subscriptions.ts';
import { probeClaudeCodeQuota } from './harness/claude-code.ts';
import { startTurnChecks } from './turn-checks.ts';
import { handleTasksApi, handleTaskRecheck } from './harness/tasks-api.ts';
import { handleThemes, readThemes, injectTheme } from './themes.ts';
import { injectLocale } from './locale.ts';
import { RouteCache } from './route-cache.ts';
import { handleSharedApi } from './shared-api.ts';
import { handleSkillsApi } from './project-skills.ts';
import { handleWorkspaceSettings } from './workspace-settings.ts';
import { handleDocSources } from './doc-embeds.ts';
import { DEFAULTS } from './settings.ts';
import { catalog, handleRolesApi } from './harness/roles-api.ts';
import { handleServicesApi } from './services-api.ts';
import { activeServices, startServiceManager } from './services.ts';
import { handleDocsList } from './docs-list.ts';
import { startJobScanStore } from './jobs-cache-store.ts';
import { buildBoardClients } from './client-entry.ts';
const browserBundles = await buildBoardClients();
const markdownModule = readFileSync(new URL(import.meta.resolve("markdown-it/browser")));
const tradjsRenderer = readFileSync(new URL("./vendor/tradjs-render.js", import.meta.url));
import { seedBundledSkills } from "./harness/skills.ts";
if (process.env.NODE_ENV !== "test") seedBundledSkills();
const s=settings();
process.env.APETOWN_WORKSPACE_ROOT = s.root;
// Owner 7 Dec: GOALS.md plan lines are requirement cards, synced whenever GOALS.md changes (a backup is kept first).
{const moved=syncAllPlanCards(s.root,projectNames(s.root));if(moved)console.log('Plan lines synced to requirement cards: '+moved);}
const config=loadConfig();
const decisions=new DecisionService(s.root);
const checks=new CheckService(s.root,installDir(),Date.now,false,config.features?.priorityChecks);
const schedule=()=>{try{checks.schedule();}catch(e){console.error("Check scheduler:",e);}};
// settings.json "scheduledChecks": false runs checks only on request (Run check, a finished task), never on a timer.
if((s as {scheduledChecks?:boolean}).scheduledChecks!==false){const scan=setInterval(schedule,60_000);scan.unref();schedule();}
// APETOWN_AGENTS=off: a second board over the same workspace root (a trial next to the live one) shows everything
// but runs no agent turns, validators or services, so the two never answer the same message twice.
if(process.env.APETOWN_AGENTS!=='off'){
// Project services (.board/services.json) run as the board's children on the project's port and are kept alive.
startServiceManager(s.root,config.features);
// Owner 7 Dec: turns a restart cut off continue by themselves once the board is back.
setTimeout(() => { for (const ray of projectNames(s.root)) { try { const resumed = resumeInterruptedTurns(s.root, ray); if (resumed.length) console.log('Resumed after a board restart: ' + ray + ' ' + resumed.join(', ')); } catch (error) { console.error('Resuming turns in ' + ray + ':', error); } } }, 4000).unref?.();
// Owner 6 Dec: every project's checks run after each agent turn; a failure starts the next turn.
startTurnChecks(s.root,checks);
}
const routeCache=new RouteCache({dir:path.join(installDir(),'route-cache'),build:async(q,remote)=>(await handleProjects(q,config,[],remote,decisions,checks))??new Response('not found',{status:404})});
if(process.env.NODE_ENV!=='test'){routeCache.preload();if(config.integrations.handoffQueues.enabled)startJobScanStore(installDir());setInterval(()=>void routeCache.warm(2*60_000),20_000).unref?.();}
const companies=new Companies({root:s.root,dataDir:installDir(),actions:true,ownerToken:s.token,sharePort:s.sharePort,shareOrigin:s.shareOrigin});
const publicPort=s.publicDecisions?.port;
if(publicPort!==undefined&&(!Number.isInteger(publicPort)||publicPort<1||publicPort>65535||publicPort===s.port||publicPort===s.sharePort))
  throw Error("Public decisions need their own loopback port.");
const decisionSharing=new DecisionSharing(decisions,{dataDir:installDir(),secret:s.token,
  origin:s.sharePort ? s.shareOrigin ?? `http://${loopback}:${s.sharePort}` : undefined,
  domains:publicPort ? s.publicDecisions?.domains : undefined});
const stats=new StatsCache({raysRoot:s.root,claudeProjectsDir:s.claudeProjectsDir||path.join(home(),'.claude','projects'),dataDir:installDir()});
async function request(req:import('node:http').IncomingMessage,scheme:'http'|'https'='http'):Promise<Request>{
  const host=req.headers.host||'localhost';const method=req.method||'GET';const headers=new Headers();
  for(const [key,value] of Object.entries(req.headers))if(value!==undefined)headers.set(key,Array.isArray(value)?value.join(', '):value);
  let body:Buffer|undefined;if(method!=='GET'&&method!=='HEAD'){
    const route=req.url?.split('?',1)[0]??'';
    const limit=route==='/api/decisions/answer'||route==='/shared/decision/item'||/^\/decisions\/[\w-]+\/item$/.test(route)?MAX_JSON_BYTES:CHAT_IMAGE_SEND_ROUTE.test(route)?MAX_CHAT_IMAGE_JSON:
      /^\/api\/rays\/[\w.-]+\/source$/.test(route)?4_100_000:65536;
    const chunks:Buffer[]=[];let size=0;for await(const c of req){size+=c.length;if(size>limit)throw Object.assign(Error('Request too large'),{status:413});chunks.push(c);}body=Buffer.concat(chunks);
  }
  return new Request(new URL(req.url||'/',`${scheme}://${host}`),{method,headers,body});
}
async function send(res:import('node:http').ServerResponse,r:Response){res.writeHead(r.status,{...Object.fromEntries(r.headers),'cache-control':'no-store','x-content-type-options':'nosniff'});res.end(Buffer.from(await r.arrayBuffer()));}
const guest=s.sharePort===undefined?null:createServer(async(req,res)=>{
  try {
    const incoming=await request(req);
    await send(res,await decisionSharing.guest(incoming) ?? await companies.handle(incoming,'tailnet',req.socket.remoteAddress));
  } catch(error) { res.writeHead((error as {status?:number})?.status===413?413:404).end(); }
});
const publicGuest=publicPort===undefined?null:createServer(async(req,res)=>{
  if(!req.url?.startsWith('/')||req.url.startsWith('//')) {res.writeHead(404).end();return;}
  try { await send(res,await decisionSharing.publicGuest(await request(req))); }
  catch(error) { res.writeHead((error as {status?:number})?.status===413?413:404).end(); }
});
// Owner 11 Dec: the board's public address (arpeh.xyz through a tunnel). It shows the landing page, and lets in only
// invite links and people who accepted one: every request is handed to the board marked as coming from the internet,
// so the board treats it exactly like a Tailscale Funnel request (a person of one workspace, or refused).
const PUBLIC_VIA_HOST='public.arpeh.ts.net';
const publicBoard=s.publicBoard&&Number.isInteger(s.publicBoard.port)&&s.publicBoard.port!==s.port&&/^[a-z0-9.-]+$/i.test(s.publicBoard.host||'')?s.publicBoard:null;
/** The public listener answers on the address from the settings file and on the invite address the host set in app settings. */
const publicHosts=()=>{let extra='';try{const a=inviteAddress(installDir());extra=a?new URL(a).host:'';}catch{}return extra?[publicBoard!.host,extra]:[publicBoard!.host];};
if(publicBoard&&process.env.NODE_ENV!=='test')createServer((req,res)=>{
  if(!publicHosts().includes(req.headers.host||'')||!req.url?.startsWith('/')||req.url.startsWith('//')){res.writeHead(404).end();return;}
  if(req.method==='GET'&&req.url.split('?')[0]==='/'&&!/(?:^|; ?)arpeh_member=/.test(req.headers.cookie||'')){
    res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'public, max-age=300','x-content-type-options':'nosniff'}).end(boardGatePage());return;
  }
  const headers:Record<string,string|string[]>={};
  for(const [k,v] of Object.entries(req.headers))if(v!==undefined&&!/^(tailscale-|x-forwarded-|forwarded$|cf-|cdn-loop$|x-arpeh-|host$|connection$)/i.test(k))headers[k]=v;
  headers.host=PUBLIC_VIA_HOST;headers['tailscale-funnel-request']='?1';
  if(req.headers.origin==='https://'+req.headers.host)headers.origin='https://'+PUBLIC_VIA_HOST;
  const up=forwardRequest({host:'127.0.0.1',port:s.port,method:req.method,path:req.url,headers},answer=>{res.writeHead(answer.statusCode||502,answer.headers);answer.pipe(res);});
  up.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end();});
  req.pipe(up);
}).listen(publicBoard.port,'127.0.0.1');
const guestListeners=[[guest,s.sharePort],[publicGuest,publicPort]] as const;
const closeGuests=()=>{for(const [listener] of guestListeners){listener?.close();listener?.closeAllConnections();}};

const html=(body:string)=>new Response(body,{headers:{'content-type':'text/html; charset=utf-8'}});
const esc=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const ownerName=()=>{try{return osUserInfo().username;}catch{return 'Owner';}};const server=createServer(async(req,res)=>{
  try {
    // Reject DNS rebinding and non-loopback Host values.
    const host=req.headers.host;
    // The owner through Tailscale Serve (signed-in login matches, never Funnel) is the owner too; those pages are https.
    let tailnet=!!host&&tailnetOwner(host.replace(/:\d+$/,''),{get:k=>{const v=req.headers[k];return v===undefined?null:String(v);},has:k=>req.headers[k]!==undefined},req.socket.remoteAddress);
    // Owner 10 Dec: a person the owner added to a workspace opens their personal link on the board's Tailscale address;
    // that browser is then that person, for that workspace only (people.ts). Not through Funnel (the public internet).
    delete req.headers[MEMBER_HEADER];
    // Owner 10 Dec: from the public internet (Tailscale Funnel) a link works only for a workspace with public links on.
    const peer=req.socket.remoteAddress, fromInternet=req.headers['tailscale-funnel-request']!==undefined, viaTailscale=throughTailscale(host,peer);
    const joining=req.method==='GET'||req.method==='POST'?JOIN_ROUTE.exec((req.url||'').split('?')[0]!):null;
    if(joining){
      // Owner 11 Dec: the link first shows an invite the person accepts; accepting works once and signs in that browser.
      const page=(status:number,body:string)=>res.writeHead(status,{'content-type':'text/html; charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer','x-robots-tag':'noindex'}).end(body);
      if(!viaTailscale)res.writeHead(404,{'content-type':'text/plain; charset=utf-8'}).end('This link does not work here. Open it on the address the workspace owner sent, or ask them for a new link.');
      else if(req.method==='GET'){const hit=personByToken(installDir(),joining[1]!);page(hit?200:404,joinPage(hit?{name:hit.person.name,workspace:workspaceDisplayName(path.join(s.root,hit.workspace))||hit.workspace}:null));}
      else{req.resume();const done=acceptInvite(installDir(),joining[1]!);
        if(done)res.writeHead(303,{'set-cookie':joinCookie(done.session),location:'/board/p/'+done.workspace,'cache-control':'no-store','referrer-policy':'no-referrer'}).end();else page(404,joinPage(null));}
      return;
    }
    // A browser that accepted an invite is that person, also on the owner's own Tailscale network (owner 11 Dec: a link
    // opened in a private window on the owner's Mac sent messages without the person's name).
    const member=viaTailscale?memberOfRequest(installDir(),host,req.headers.cookie,peer):null;
    if(member){
      const mePath=(req.url||'').split('?')[0];
      // Who is signed in on this device (the personal sidebar; the page hides the owner's controls from an invited person).
      if(mePath==='/api/board/me'&&req.method==='GET'){res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify({guest:true,name:member.person.name,workspace:member.workspace}));return;}
      // Log out (owner 11 Dec): this device is signed out; the owner gives a new invite link to sign in again.
      if(mePath==='/api/board/logout'&&req.method==='POST'){
        req.resume();
        if(req.headers.origin!=='https://'+host){res.writeHead(403,{'content-type':'application/json'}).end(JSON.stringify({error:'Forbidden'}));return;}
        try{relinkPerson(installDir(),member.workspace,member.person.id);}catch{}
        res.writeHead(200,{'content-type':'application/json','cache-control':'no-store','set-cookie':'arpeh_member=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0'}).end('{"ok":true}');return;
      }
    }
    if(member){
      const asked=new URL(req.url||'/','http://board');
      if(!memberMay(member.workspace,req.method||'GET',asked.pathname,asked.searchParams)){
        if(req.method==='GET'&&(asked.pathname==='/'||asked.pathname.startsWith('/board')))res.writeHead(302,{location:'/board/p/'+member.workspace}).end();
        else res.writeHead(403,{'content-type':'application/json'}).end(JSON.stringify({error:'Only the workspace owner can do this.'}));
        return;
      }
      req.headers[MEMBER_HEADER]=encodeURIComponent(member.person.name);
      // From here the request is handled like the owner's own Tailscale request; memberMay above is what limits it.
      req.headers['tailscale-user-login']=ownerLogin();
      delete req.headers['tailscale-funnel-request'];
      tailnet=true;
    }
    if(!req.url?.startsWith('/')||req.url.startsWith('//')||(!tailnet&&Object.keys(req.headers).some(k=>/^(tailscale-|x-forwarded-|forwarded$)/i.test(k)))){res.writeHead(403).end();return;}
    if (!tailnet&&![`${loopback}:${s.port}`,`${[127,0,0,1].join(".")}:${s.port}`,`[::1]:${s.port}`].includes(host || '')) {res.writeHead(403).end();return;}
    const selfOrigin=tailnet?`https://${host}`:`http://${host}`;
    const u=new URL(req.url || '/',`http://${host}`); const p=u.pathname;
    const image=CHAT_IMAGE_ROUTE.exec(p);
    const began=performance.now();let sent=0;res.once('finish',()=>noteRequest(req.method||'GET',p,performance.now()-began,res.statusCode,sent));
    if(req.method!=='GET'&&req.method!=='HEAD'&&p!=='/api/board/repository-folders'){clearFolderMemo();clearAnswers();if(!/\/(?:chat|model|wake|page-token)$/.test(p))routeCache.invalidate();}
    // The board listens on loopback only (Host checked above); a write must also come from a page it served.
    const owner=()=>req.method==='GET'||req.method==='HEAD'||req.headers.origin===selfOrigin;
    let r:Response; let harness:Response|null=null;
    const polled=req.method==='GET'?POLLED.find(([re])=>re.test(p))?.[1]:undefined, pollKey=(member?'m'+member.workspace+':':tailnet?'t':'l')+p+u.search;
    const asking={headers:{get:(k:string)=>{const v=req.headers[k.toLowerCase()];return v===undefined?null:String(v);}}};
    const hit=polled?keptAnswer(asking,pollKey,polled):null;
    if (image && req.method==='GET') {
      r=projectNames(s.root).includes(image[1]!)?serveChatImage(s.root,image[1]!,image[2]!):new Response('Image not found',{status:404});
    }
    else if (req.method==='POST' && CHAT_IMAGE_SEND_ROUTE.test(p) && (req.headers.origin!==selfOrigin || !decisions.hasToken(String(req.headers['x-decision-token']||'')))) {
      r=Response.json({error:'Forbidden'},{status:403});
    }
    else if (hit) r=hit;
    else if (p==='/health' && req.method==='GET') r=Response.json({ok:true,owned:req.headers.authorization===`Bearer ${s.token}`});
    else if (p==='/api/board/request-stats' && req.method==='GET' && !tailnet) { r=Response.json(requestStats()); if(u.searchParams.has('reset'))resetRequestStats(); }
    else if(p==='/auth/chatgpt/callback') {
      r=!tailnet && host===`127.0.0.1:${s.port}` && req.method==='GET'
        ? await chatGPTPlanCallback(u.searchParams,s.root,projectNames(s.root)) : new Response('Forbidden',{status:403});
    }
    else if(CHATGPT_PLAN_ROUTE.test(p)) {
      r=await handleChatGPTPlan(await request(req),s.root,projectNames(s.root),s.port,req.headers.origin===selfOrigin&&decisions.hasToken(String(req.headers['x-decision-token']||'')),!tailnet);
    }
    else if (p==='/api/board/page-token' && req.method==='POST') {
      const site=req.headers['sec-fetch-site'];
      r=req.headers.origin===selfOrigin && (!site || site==='same-origin')
        ? Response.json({token:decisions.issueToken()})
        : Response.json({error:'Forbidden'},{status:403});
    }
    else if (p==='/shutdown' && req.method==='POST' && req.headers.authorization===`Bearer ${s.token}`) {r=Response.json({ok:true});res.once('finish',()=>{setTimeout(()=>process.exit(0),1500).unref();closeGuests();server.close();server.closeAllConnections();alt.close();alt.closeAllConnections();});}
    else if(req.method==='GET' && browserBundles.has(p)) r=new Response(browserBundles.get(p),{headers:{'content-type':'text/javascript; charset=utf-8','cache-control':'no-cache'}});
    else if(p==='/board/vendor/markdown-it.js' && req.method==='GET') r=new Response(markdownModule,{headers:{'content-type':'text/javascript; charset=utf-8'}});
    else if(p==='/board/vendor/tradjs-render.js' && req.method==='GET') r=new Response(tradjsRenderer,{headers:{'content-type':'text/javascript; charset=utf-8'}});
    else if(p==='/board/sharing'||p==='/api/companies'||p.startsWith('/api/companies/')){
      const q=await request(req);r=ownerRequest(q,req.socket.remoteAddress)?await companies.owner(q):new Response('forbidden',{status:403});
    } else if(p==='/board/notifications.js') r=new Response(notificationScript(config.features?.lightweightNotifications),{headers:{'content-type':'text/javascript'}});
    else if(p==='/board/sw.js') r=new Response(BOARD_SW,{headers:{'content-type':'text/javascript; charset=utf-8','cache-control':'no-cache'}});
    else if(p==='/board/manifest.webmanifest') r=new Response(boardManifest(u.searchParams.get('ray')||''),{headers:{'content-type':'application/manifest+json'}});
    else if(p==='/board/icon.svg') r=new Response(BOARD_ICON,{headers:{'content-type':'image/svg+xml','cache-control':'max-age=86400'}});
    else if(p==='/api/checks/run') {
      if(req.headers.origin!==selfOrigin)r=Response.json({error:'Forbidden'},{status:403});
      else r=(await handleChecksApi(await request(req),u,checks))!;
    } else if(p==='/api/decisions/share') {
      r=await decisionSharing.owner(await request(req),req.headers.origin===selfOrigin && decisions.hasToken(String(req.headers['x-decision-token']||'')));
    } else if(p.startsWith('/api/decisions') && p!=='/api/decisions/answer') {
      r=(await handleDecisionsApi(await request(req),u,decisions,loopback,req.socket.remoteAddress))??new Response('not found',{status:404});
    } else if(WORKSPACE_REPO_ROUTE.test(p)&&req.method==='GET') {
      // The workspace's own (private) repository: the owner's only, never answered to a person the workspace is shared with.
      const ws=WORKSPACE_REPO_ROUTE.exec(p)![1]!;
      r=member||!projectNames(s.root).includes(ws)?Response.json({error:'Not found.'},{status:404}):await workspaceRepoResponse(s.root+'/'+ws,Number(u.searchParams.get('skip'))||0);
    } else if(PEOPLE_ROUTE.test(p)) {
      // The owner's list of people a workspace is shared with; never answered to one of those people.
      const ws=PEOPLE_ROUTE.exec(p)![1]!;
      r=member||!projectNames(s.root).includes(ws)?Response.json({error:'Not found.'},{status:404}):await handlePeople(await request(req),installDir(),ws,s.port,req.headers.origin===selfOrigin&&decisions.hasToken(String(req.headers['x-decision-token']||'')),publicBoard?'https://'+publicBoard.host:undefined);
    } else if(p==='/api/board/me'&&req.method==='GET') {
      r=Response.json({guest:false,name:(()=>{try{return osUserInfo().username;}catch{return 'Owner';}})(),workspace:null},{headers:{'cache-control':'no-store'}});
    } else if(p==='/api/board/invite-address'&&(req.method==='GET'||req.method==='POST')) {
      // Owner 11 Dec: the host sets the address invite links use; empty means the public address from settings, else Tailscale.
      if(req.method==='POST'&&!(req.headers.origin===selfOrigin&&decisions.hasToken(String(req.headers['x-decision-token']||''))))r=Response.json({error:'Forbidden'},{status:403});
      else try{
        if(req.method==='POST'){const b=await (await request(req)).json().catch(()=>null) as {address?:unknown}|null;setInviteAddress(installDir(),b?.address);}
        const ts=await tailscaleAddress(s.port);
        r=Response.json({address:inviteAddress(installDir()),fallback:publicBoard?'https://'+publicBoard.host:ts.host?'https://'+ts.host:null},{headers:{'cache-control':'no-store'}});
      }catch(error){r=Response.json({error:error instanceof Error?error.message:String(error)},{status:400});}
    } else if(p==='/api/board/running-turns'&&req.method==='GET') {
      // Turns running anywhere: restart only when this is empty (src/wait-idle.ts waits for it; owner 7 Dec).
      r=Response.json({turns:projectNames(s.root).flatMap(ray=>{try{return runningTurns(s.root,ray);}catch{return [];}})},{headers:{'cache-control':'no-store'}});
    } else if(p==='/api/board/subscription-usage'&&req.method==='GET') {
      // Owner 10 Dec: the Claude subscription's 5-hour and weekly quota above the chat. ?refresh asks Claude Code again, at most once a minute.
      // ?workspace reads the subscription that workspace uses; without it, the board default.
      if(u.searchParams.get('provider')==='codex'){const gpt=await (await import('./harness/chatgpt-usage.ts')).chatGPTUsage();r=Response.json(gpt??{error:'ChatGPT reports usage only to the Codex app. Sign in to Codex on the board host with the same ChatGPT account.'},{headers:{'cache-control':'no-store'}});}else{
      const quotaWs=projectNames(s.root).find(n=>n===u.searchParams.get('workspace')),quotaOf=subscriptionInUse('claude',quotaWs),askQuota=()=>probeClaudeCodeQuota(quotaWs);
      let quota=await subscriptionUsage(askQuota,false,Date.now(),quotaOf);
      if(quota&&u.searchParams.has('refresh')&&Date.now()-quota.at>60_000)quota=await subscriptionUsage(askQuota,true,Date.now(),quotaOf);
      r=Response.json(quota??{error:'Claude Code did not report the subscription quota. Check its sign-in on the board host.'},{headers:{'cache-control':'no-store'}});}
    } else if(p==='/api/board/subscriptions') {
      // Owner 10 Dec: sign in to Claude or ChatGPT subscriptions from the board, keep several and choose the one agents use.
      // With a workspace: that workspace's own choice; without: the board default.
      const wsOf=(v:unknown)=>projectNames(s.root).find(n=>n===v);
      if(req.method==='GET') r=Response.json(u.searchParams.has('attempt')?subscriptionSignInState(u.searchParams.get('attempt')):await listSubscriptions(wsOf(u.searchParams.get('workspace'))),{headers:{'cache-control':'no-store'}});
      else if(req.method!=='POST'||req.headers.origin!==selfOrigin||!decisions.hasToken(String(req.headers['x-decision-token']||''))) r=Response.json({error:'Forbidden'},{status:403});
      else try {
        const b=await (await request(req)).json() as Record<string,unknown>;
        if(b.action==='signin') r=Response.json(await startSubscriptionSignIn(b.provider,b.account,!tailnet));
        else if(b.action==='code') { submitSubscriptionCode(b.attempt,b.code); r=Response.json({ok:true}); }
        else if(b.action==='cancel') { cancelSubscriptionSignIn(b.attempt); r=Response.json({ok:true}); }
        else if(b.action==='use') { const ws=wsOf(b.workspace); if(b.workspace!=null&&!ws)throw Error('Workspace not found.'); useSubscription(b.provider,b.account,ws); if(b.provider==='claude')void subscriptionUsage(()=>probeClaudeCodeQuota(ws),true,Date.now(),subscriptionInUse('claude',ws)).catch(()=>{}); r=Response.json(await listSubscriptions(ws)); }
        else if(b.action==='remove') { removeSubscription(b.provider,b.account); forgetQuota(); r=Response.json(await listSubscriptions(wsOf(b.workspace))); }
        else r=Response.json({error:'Unknown action.'},{status:400});
      } catch(e) { r=Response.json({error:e instanceof Error?e.message:String(e)},{status:400}); }
    } else if(p==='/api/board/themes') {
      r=req.method==='GET'||req.headers.origin===selfOrigin?await handleThemes(await request(req),config):Response.json({error:'Forbidden'},{status:403});
    } else if(DELIVERY_ROUTE.test(p)) {
      r=await handleDeliveryProjects(await request(req),s.root,projectNames(s.root),req.headers.origin===selfOrigin&&decisions.hasToken(String(req.headers['x-decision-token']||'')));
    } else if(PROJECT_CHAT_ROUTE.test(p)) {
      r=await handleProjectChats(await request(req),s.root,projectNames(s.root),req.headers.origin===selfOrigin&&decisions.hasToken(String(req.headers['x-decision-token']||'')));
    } else if((/^\/api\/(?:rays|board\/project)\/[^/]+\/(?:wake|model|requests|harness-context)$/.test(p)||(/^\/api\/(?:rays|board\/project)\/[a-z0-9-]+\/chat$/.test(p)&&!u.searchParams.has('legacy')&&isHarnessProject(s.root,p.split('/').at(-2)!)))&&(harness=await handleHarnessRoutes(await request(req),s.root,projectNames(s.root),req.headers.origin===selfOrigin&&decisions.hasToken(String(req.headers['x-decision-token']||'')),decisions))) {
      r=harness;
    } else if(/^\/api\/rays\/[^/]+\/tasks\/[^/]+\/validate$/.test(p)) {
      const q=await request(req);
      r=(await handleTaskRecheck(q,s.root,authorizeDecisionPost(q,u,decisions,loopback)))!;
    } else if(req.method==='GET'&&(p==='/api/workers' ||/^\/api\/rays\/[^/]+\/tasks(\/|$)/.test(p))) {
      r=handleTasksApi(await request(req),s.root,s.root)??new Response('not found',{status:404});
    } else if(/^\/api\/rays\/[^/]+\/chat$/.test(p)) {
      const ray=p.split('/')[3]!;
      if(!projectNames(s.root).includes(ray))r=new Response('not found',{status:404});
      else if(req.method==='GET')r=await answerByRevision(asking,'cc:'+ray+u.search,chatRevision(s,ray),()=>chatFor(s,ray,u.searchParams.has("before")?Math.max(0,Math.floor(Number(u.searchParams.get("before")))||0):null,Number(u.searchParams.get("limit")||100)));
      else if(req.method==='POST'&&req.headers.origin===selfOrigin&&decisions.hasToken(String(req.headers['x-decision-token']||''))){try{const q=await request(req);const {text,images}=await q.json();if(images?.length)r=Response.json({error:'Open an agent chat to send images.'},{status:409});else if(typeof text==='string')r=Response.json(sendNote(s.root,ray,'board','chat',text),{status:202});else throw Error();}catch{r=Response.json({error:'Invalid message'},{status:400});}}
      else r=new Response('forbidden',{status:403});
    } else if(/^\/api\/rays\/[^/]+\/usage$/.test(p)) {
      r=Response.json(config.integrations.usageProxy.enabled?await sessionUsage({...s,usageProxyDb:config.integrations.usageProxy.path},p.split('/')[3]!):null);
    } else if(p.startsWith('/api/board/shared/')) {
      r=(await handleSharedApi(await request(req),config))??new Response('not found',{status:404});
    } else if(/^\/api\/rays\/[\w.-]+\/(?:embed|source|book|pdf|history)$/.test(p)) {
      r=(await handleDocSources(await request(req),{rays:s.root,code:configuredRepoRoot()??DEFAULTS.codeRoot},projectNames(s.root),req.headers.origin===selfOrigin&&decisions.hasToken(String(req.headers['x-decision-token']||'')),s.port))??new Response('not found',{status:404});
    } else if(/^\/api\/rays\/[\w.-]+\/settings$/.test(p)) {
      r=(await handleWorkspaceSettings(await request(req),s.root,projectNames(s.root),owner))??new Response('not found',{status:404});
    } else if(/^\/api\/rays\/[\w.-]+\/skills$/.test(p)||p==='/api/board/defaults') {
      r=(await handleSkillsApi(await request(req),s.root,owner,async()=>catalog(process.env.RAY_BOARD_MODELS_URL??'')))??new Response('not found',{status:404});
    } else if(/^\/api\/rays\/[\w-]+\/roles$/.test(p)) {
      r=(await handleRolesApi(await request(req),s.root,owner))??new Response('not found',{status:404});
    } else if(/^\/api\/rays\/[\w.-]+\/services(\/|$)/.test(p)) {
      r=(await handleServicesApi(await request(req),s.root,activeServices(),owner))??new Response('not found',{status:404});
    } else if(/^\/api\/rays\/[\w.-]+\/docs$/.test(p)) {
      r=handleDocsList(await request(req),s.root)??new Response('not found',{status:404});
    } else if((p==='/api/projects/test-connection'||p==='/api/projects/create'||p==='/api/projects/providers'||p==='/board/connect'||/^\/board\/(?:skills|workers|code|services|docs|decisions|settings)$/.test(p)||p==='/api/board/projects'||p==='/api/board/folders'||p==='/api/board/repository-folders'||p.startsWith('/api/board/project/')||p.startsWith('/board/p/'))&&!/\/chat$|\/usage$/.test(p)) {
      const q=await request(req,tailnet?'https':'http');
      // Board and project data answer at once from the last built answer (kept on disk) and are rebuilt in the background.
      r=req.method==='GET'&&/^\/api\/board(?:\/projects|\/project\/[^/]+)$/.test(p)&&process.env.NODE_ENV!=='test'
        ?await routeCache.get((tailnet?'tailnet:':'')+p+u.search,q,req.socket.remoteAddress)
        :(await handleProjects(q,config,[],req.socket.remoteAddress,decisions,checks))??new Response('not found',{status:404});
    } else if(p==='/board/stats' &&req.method==='GET')r=html((await stats.get()).html);
    else if((p==='/api/board/stats'||p==='/api/stats')&&req.method==='GET')r=new Response((await stats.get()).json,{headers:{'content-type':'application/json'}});
    else if(/^\/api\/board\/project\/[a-z][a-z0-9-]{0,63}\/usage$/.test(p)&&req.method==='GET'){const ray=p.split('/')[4]!;r=projectNames(s.root).includes(ray)?Response.json(config.integrations.usageProxy.enabled?await sessionUsage({...s,usageProxyDb:config.integrations.usageProxy.path},ray):null):new Response('not found',{status:404});}
    else if(/^\/api\/board\/project\/[a-z][a-z0-9-]{0,63}\/chat$/.test(p)&&req.method==='POST'){
      if(req.headers.origin!==selfOrigin||!decisions.hasToken(String(req.headers['x-decision-token']||'')))r=Response.json({error:'Forbidden'},{status:403});
      else try{const q=await request(req);const {text}=await q.json();if(typeof text!=='string')throw Error();r=Response.json(sendNote(s.root,p.split('/')[4]!,'board','chat',text),{status:202});}catch{r=Response.json({error:'Invalid message'},{status:400});}
    } else if(/^\/api\/board\/project\/[a-z][a-z0-9-]{0,63}\/chat$/.test(p)&&req.method==='GET'){
      const ray=p.split('/')[4]!;r=projectNames(s.root).includes(ray)?await answerByRevision(asking,'cc:'+ray+u.search,chatRevision(s,ray),()=>chatFor(s,ray,u.searchParams.has("before")?Math.max(0,Math.floor(Number(u.searchParams.get("before")))||0):null,Number(u.searchParams.get("limit")||100))):new Response('not found',{status:404});
    }
    else if(p==='/api/decisions/answer' && req.method==='POST') {
      const q=await request(req);
      // A person answers only their own workspace's decisions.
      const foreign=member?await q.clone().json().then((b:{ray?:unknown})=>b?.ray!==member.workspace,()=>true):false;
      r=foreign?Response.json({error:'Only the workspace owner can do this.'},{status:403}):(await handleDecisionsApi(q,u,decisions,loopback,req.socket.remoteAddress))!;
    } else if(req.method!=='GET') r=new Response('read only',{status:405});
    else if (['/','/board','/board/projects','/board/all'].includes(p)) {
      // Initial HTML also exposes the real project names before browser JS loads.
      const initial=listProjects(s.root,[]).map(x=>`<div class="prow stopped"><a class="name" href="/board/p/${encodeURIComponent(x.ray)}">${esc(x.ray)}</a><span class="vision">${esc(x.vision)}</span></div>`).join('');
      r=html(projectsPage(decisions.issueToken()).replace('<main class="list" id="list"></main>',()=>`<main class="list" id="list">${initial}</main>`));
    } else if(p==='/api/board') r=Response.json({projects:listProjects(s.root,[]),editEnabled:false});
    else if(p==='/board/diff') r=u.searchParams.has('hash')?renderDiffPage(u,s.root):u.searchParams.has('base')?renderRangeDiff(u,s.root):new Response('Commit required',{status:400});
    else if(p==='/board/blob') r=serveBlob(u,s.root);
    else if(p==='/board/doc') r=renderDoc(s.root,u.searchParams.get('path')||'');
    else if(p==='/board/doc-asset') r=serveDocAsset(s.root,u.searchParams.get('path')||'');
    else r=new Response('not found',{status:404});
    if(polled&&!hit)r=await keepAnswer(asking,pollKey,r);
    // A person sees their own workspace in the workspace list, nothing else.
    if(member&&p==='/api/board/projects'&&req.method==='GET'&&r.status===200){try{const d=await r.json() as {projects?:{ray?:string}[]};r=Response.json({...d,projects:(d.projects||[]).filter(x=>x.ray===member.workspace),editEnabled:false});}catch{r=Response.json({projects:[],editEnabled:false});}}
    // Every board page carries the board's theme (colours, fonts, size, the Apetown layout) and the English/Russian switch.
    if((p==='/'||p==='/board'||p.startsWith('/board/'))&&p!=='/board/doc-asset'&&r.headers.get('content-type')?.includes('text/html')){const headers=new Headers(r.headers);headers.delete('content-length');r=new Response(injectSidebar(injectLocale(injectTheme(await r.text(),readThemes(config.dataDir),true,p==='/board/diff'&&u.searchParams.get('embed')==='1'),config.features?.settingsLanguage),member?{guest:true,name:member.person.name,workspace:member.workspace}:{guest:false,name:ownerName(),workspace:null}),{status:r.status,headers});}
    res.writeHead(r.status,{...Object.fromEntries(r.headers),'cache-control':'no-store','x-content-type-options':'nosniff'});const out=Buffer.from(await r.arrayBuffer());sent=out.length;res.end(out);
  } catch(e){console.error(e);if(!res.headersSent)res.writeHead((e as {status?:number})?.status===413?413:500);res.end((e as {status?:number})?.status===413?'Request too large':'board error');}
});
server.on('error',e=>{console.error(e);process.exitCode=1;});
// 'localhost' may resolve to ::1 only, and then the numeric loopback address was refused (1 Dec): listen on both loopbacks.
const alt=createServer((q,r)=>{server.emit('request',q,r);});alt.on('error',()=>{});
const start=()=>server.listen(s.port,[127,0,0,1].join('.'),()=>{alt.listen(s.port,'::1');console.log(`Board: http://${loopback}:${s.port}/board`);});
server.on('error',closeGuests);
const listeners=guestListeners.filter(([listener])=>listener!==null);
let pendingListeners=listeners.length;
if(!pendingListeners) start();
else for(const [listener, port] of listeners){
  listener!.once('error',e=>{console.error(e);process.exitCode=1;closeGuests();});
  listener!.listen(port,[127,0,0,1].join('.'),()=>{if(--pendingListeners===0)start();});
}
