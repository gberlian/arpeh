import { kinds } from '../src/points'
import { mountMap } from './journey-client'
type Mode = 'off' | 'listening' | 'paused' | 'thinking' | 'speaking'

const hint: Record<Mode, string> = { off: 'Начать разговор', listening: 'Слушаю', paused: 'Заговори, чтобы продолжить', thinking: '', speaking: '' }
const aria: Record<Mode, string> = { off: 'Начать разговор', listening: 'Закончить', paused: 'Закончить', thinking: 'Остановить', speaking: 'Перебить' }
// Runs on the audio thread: float samples in, 16-bit PCM out, 40 ms per message.
const WORKLET = `class Pcm16 extends AudioWorkletProcessor{constructor(){super();this.size=Math.round(sampleRate/25);this.buf=new Int16Array(this.size);this.n=0}process(i){const ch=(i[0]||[])[0]||[];for(let k=0;k<ch.length;k++){const s=Math.max(-1,Math.min(1,ch[k]));this.buf[this.n++]=s<0?s*0x8000:s*0x7fff;if(this.n===this.size){this.port.postMessage(this.buf.buffer,[this.buf.buffer]);this.buf=new Int16Array(this.size);this.n=0}}return true}}registerProcessor('pcm16',Pcm16)`

export default function mount() {
  const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
  const app = $('app'), mic = $<HTMLButtonElement>('mic'), state = $('state'), log = $('log'), caption = $('caption'), form = $<HTMLFormElement>('typed'), input = $<HTMLInputElement>('text'), pay = $('pay'), chip = $('plan'), toast = $('toast'), privacy = $('privacy')
  const tg = (window as any).Telegram?.WebApp
  try { tg?.ready(); tg?.expand(); tg?.disableVerticalSwipes?.(); tg?.setHeaderColor?.('#14111c'); tg?.setBackgroundColor?.('#14111c'); tg?.setBottomBarColor?.('#14111c') } catch {}
  const buzz = (kind = 'light') => { try { tg?.HapticFeedback?.impactOccurred(kind) } catch {} }
  const stage = location.hash.startsWith('#stage.') && window.parent !== window
  const init: string = stage ? location.hash.slice(1) : tg?.initData || ''
  if(stage) history.replaceState(null,'','/')
  if(!stage && init){
    const b=document.createElement('button');b.textContent='Link to Result';b.style.cssText='position:fixed;right:10px;bottom:calc(14px + env(safe-area-inset-bottom));z-index:9999;color:white;background:#42365d;border-radius:16px;padding:8px;font-size:12px';document.body.append(b)
    b.onclick=async()=>{if(!confirm('Allow a board user to read your staging memory and speak as you for one hour? Only give the code to someone you trust.'))return
    const r=await fetch('/conversations',{method:'POST',body:JSON.stringify({init})});alert(r.ok?'Result code (5 min): '+(await r.json()).pin:'Reopen Velenie3Bot in Telegram')}
  }
  const session = (sessionStorage.velenieSession ||= Math.random().toString(36).slice(2, 12))
  const player = new Audio()
  let mode: Mode = 'off', stream: MediaStream | null = null, ctx: AudioContext | null = null, ws: WebSocket | null = null
  let textMode = false, starting = false, greeted = false, asleep = false, playing = '', lastLoud = 0, loudRun = 0, noise = .004, pre: Int16Array[] = [], retries = 0, busy = false, toastTimer = 0
  const body = () => { const f = new FormData(); f.set('init', stage?'':init); f.set('session', session); return f }
  const set = (m: Mode) => { mode = m; mic.className = m; mic.setAttribute('aria-label', aria[m]); state.textContent = textMode ? '' : hint[m]; privacy.hidden = m !== 'off' }
  const out = (o: object) => { if (ws?.readyState === 1) ws.send(JSON.stringify(o)) }
  const go = (tab: string) => {
    app.dataset.tab = tab
    for (const b of document.querySelectorAll<HTMLElement>('[data-go]')) b.setAttribute('aria-current', String(b.dataset.go === tab))
    if (tab === 'path') { $('tab-path').classList.remove('new'); toast.hidden = true; map.open() }
  }
  const show = (role: string, content: string) => {
    const last = log.lastElementChild as HTMLElement | null
    if (role === 'user' && last?.className === 'user') { last.firstChild!.textContent += ' ' + content; log.scrollTop = log.scrollHeight; return }
    const p = document.createElement('p')
    p.className = role; p.append(content)
    if (role === 'user') {
      const b = document.createElement('button')
      b.type = 'button'; b.className = 'pin'; b.textContent = '✧'; b.setAttribute('aria-label', 'На мой путь')
      b.onclick = () => { go('path'); map.open(p.firstChild!.textContent || '') }
      p.append(b)
    }
    log.append(p); log.scrollTop = log.scrollHeight
  }
  // The plan chip: AGENT, or the last free replies of this 15-minute window.
  const planned = (p: any) => {
    if (!p || (p.agent === undefined && p.left === undefined)) return
    chip.hidden = !(p.agent || (typeof p.left === 'number' && p.left <= 3))
    chip.textContent = p.agent ? 'AGENT ∞' : 'Осталось ' + p.left
    chip.classList.toggle('agent', Boolean(p.agent))
    if (p.agent) pay.className = 'hide'
  }
  const note = (p: any) => {
    toast.textContent = '✧ ' + ((kinds as Record<string, string>)[p.kind] ?? '') + ' · ' + p.title
    toast.hidden = false; buzz('medium'); clearTimeout(toastTimer)
    toastTimer = window.setTimeout(() => { toast.hidden = true }, 4200)
    if (app.dataset.tab === 'path') map.open(); else $('tab-path').classList.add('new')
  }
  const map = mountMap(body, text => { go('talk'); if (ws?.readyState === 1 && !textMode) { quiet(); show('user', text); set('thinking'); out({ t: 'text', text }) } else { if (!textMode) switchMode(true); send(text) } })

  const quiet = (status = 'cut') => { player.onended = null; player.onerror = null; player.pause(); player.volume = 1; const key = playing; playing = ''; if (key) out({ t: 'played', key, status }) }
  const rest = () => set(stream ? (asleep ? 'paused' : 'listening') : 'off')
  function play(m: any) {
    greeted = true; show('assistant', m.text); playing = m.key; set('speaking'); player.src = 'data:audio/mpeg;base64,' + m.audio
    const end = (ok: boolean) => { if (playing !== m.key) return; quiet(ok ? 'complete' : 'cut'); lastLoud = Date.now(); rest() }
    player.onended = () => end(true); player.onerror = () => end(false); player.play().catch(() => end(false))
  }

  function connect() {
    const sock = new WebSocket(new URL('ws', location.href).href.replace(/^http/, 'ws')), greet = !greeted && !log.childElementCount
    ws = sock
    sock.onopen = () => { retries = 0; sock.send(JSON.stringify({ t: 'hello', init, session, rate: ctx!.sampleRate, greet })) }
    sock.onmessage = e => {
      if (ws !== sock || typeof e.data !== 'string') return
      const m = JSON.parse(e.data)
      if(stage) parent.postMessage({t:m.t,text:m.text||'',point:m.point},location.origin)
      if (m.t === 'ready') { planned(m); set(greet ? 'thinking' : 'listening') }
      else if (m.t === 'draft') { caption.textContent = String(m.text).slice(-110); if (m.text && mode === 'paused') set('listening') }
      else if (m.t === 'heard') { caption.textContent = ''; show('user', m.text) }
      else if (m.t === 'thinking') { if (mode !== 'speaking') set('thinking') }
      else if (m.t === 'thought') { mic.classList.add('spark'); setTimeout(() => mic.classList.remove('spark'), 900) }
      else if (m.t === 'point') note(m.point)
      else if (m.t === 'reply') { planned(m); play(m) }
      else if (m.t === 'turn') { if (playing) { quiet(); buzz() } set('listening') }
      else if (m.t === 'duck') player.volume = .3
      else if (m.t === 'unduck') player.volume = 1
      else if (m.t === 'asleep') { asleep = true; if (mode === 'listening') set('paused') }
      else if (m.t === 'error') { planned(m); if (mode !== 'speaking') rest(); state.textContent = m.text; pay.className = m.pay ? '' : 'hide' }
    }
    sock.onclose = () => {
      if (ws !== sock) return
      ws = null
      if (!stream) return
      if (retries++ < 5) setTimeout(() => { if (stream && !ws) connect() }, 800 * retries)
      else { stop(); state.textContent = 'Нет связи. Попробуй ещё раз' }
    }
  }

  // Every 40 ms of microphone: drives the orb, and stops sending audio after 20 s of silence until a voice returns.
  function frame(pcm: Int16Array) {
    let sum = 0
    for (let i = 0; i < pcm.length; i += 4) { const v = pcm[i]! / 32768; sum += v * v }
    const level = Math.sqrt(sum / (pcm.length / 4)), now = Date.now(), loud = level > Math.max(mode === 'speaking' ? .03 : .012, noise * 3)
    mic.style.setProperty('--lvl', String(Math.min(1, level * 9)))
    if (loud) { lastLoud = now; loudRun++ } else { loudRun = 0; if (mode !== 'speaking') noise = .95 * noise + .05 * Math.min(.012, level) }
    if (asleep) {
      pre.push(pcm); if (pre.length > 20) pre.shift()
      if (loudRun < 3) return
      asleep = false; if (mode === 'paused') set('listening')
      for (const p of pre) if (ws?.readyState === 1) ws.send(p)
      pre = []; return
    }
    if (ws?.readyState === 1) ws.send(pcm)
    if (mode === 'listening' && now - lastLoud > 20000) { asleep = true; out({ t: 'sleep' }); set('paused') }
  }

  const unlock = () => { player.onended = null; player.onerror = null; player.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA='; player.play().catch(() => {}) }

  async function start() {
    if (starting || stream) return
    starting = true; unlock(); state.textContent = ''
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } }) }
    catch { starting = false; state.textContent = 'Нет доступа к микрофону. Можно написать'; return }
    try {
      const AC = (window as any).AudioContext || (window as any).webkitAudioContext
      try { ctx = new AC({ sampleRate: 16000 }) } catch { ctx = new AC() }
      await ctx!.resume().catch(() => {})
      await ctx!.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' })))
      const node = new AudioWorkletNode(ctx!, 'pcm16', { channelCount: 1, channelCountMode: 'explicit' }), mute = ctx!.createGain()
      mute.gain.value = 0; ctx!.createMediaStreamSource(stream).connect(node); node.connect(mute); mute.connect(ctx!.destination)
      node.port.onmessage = e => frame(new Int16Array(e.data))
      asleep = false; lastLoud = Date.now(); pre = []; retries = 0; set('thinking'); connect(); buzz()
    } catch { stop(); state.textContent = 'Не получилось включить микрофон' } finally { starting = false }
  }

  function stop() {
    quiet(); const sock = ws; ws = null; try { sock?.close() } catch {}
    stream?.getTracks().forEach(t => t.stop()); stream = null
    ctx?.close().catch(() => {}); ctx = null
    caption.textContent = ''; mic.style.setProperty('--lvl', '0'); set('off')
  }

  async function send(text: string) {
    if (busy) return
    busy = true; show('user', text); state.textContent = ''; app.classList.add('wait')
    const f = body(); f.set('mode', 'text'); f.set('text', text)
    try {
      const d = await (await fetch('api/talk', { method: 'POST', body: f })).json()
      planned(d.plan)
      for (const p of d.points || []) note(p)
      if (d.error) { state.textContent = d.error; pay.className = d.pay ? '' : 'hide' } else if (d.reply) { greeted = true; show('assistant', d.reply) }
    } catch { state.textContent = 'Нет связи. Попробуй ещё раз' } finally { busy = false; app.classList.remove('wait') }
  }

  function switchMode(text: boolean) {
    stop(); textMode = text; form.hidden = !text; mic.hidden = text; $('keyboard-label').textContent = text ? 'Голос' : 'Текст'; set('off')
    if (text) input.focus()
  }
  $('keyboard').addEventListener('click', () => { go('talk'); switchMode(!textMode); buzz() })
  for (const b of document.querySelectorAll<HTMLElement>('[data-go]')) b.addEventListener('click', () => { go(b.dataset.go!); buzz() })
  toast.addEventListener('click', () => go('path'))
  chip.addEventListener('click', () => { if (!chip.classList.contains('agent')) pay.click() })
  fetch('api/status').then(r => r.json()).then(s => { pay.textContent = 'AGENT · без ограничений · ' + s.plan.agent.stars + ' ⭐' }).catch(() => {})

  pay.addEventListener('click', async () => {
    let data: any = {}
    try { data = await (await fetch('api/pay', { method: 'POST', body: body() })).json() } catch {}
    if (!data.link) { state.textContent = data.error || 'Не получилось открыть оплату'; return }
    if (tg?.openInvoice) tg.openInvoice(data.link, (status: string) => { if (status === 'paid') { planned({ agent: true }); state.textContent = 'AGENT включён' } })
    else window.open(data.link)
  })
  window.addEventListener('pagehide', stop)
  mic.addEventListener('click', () => {
    if (mode === 'off') start()
    else if (mode === 'speaking') { quiet(); set('listening'); buzz() }
    else if (mode === 'thinking') { out({ t: 'stop' }); set('listening') }
    else stop()
  })
  form.addEventListener('submit', e => {
    e.preventDefault()
    const text = input.value.trim()
    if (!text || busy) return
    input.value = ''; send(text)
  })
}
