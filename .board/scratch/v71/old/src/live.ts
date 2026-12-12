// One live voice conversation per WebSocket. Microphone audio goes to Fish realtime recognition, which says when the
// person took the turn, paused, only said mm-hm, or it was background sound. A deeper model thinks while they talk.
import { decode, encode } from '@msgpack/msgpack'
import type { ServerWebSocket } from 'bun'
import { ready, reply, think, type Thought } from './agent'
import { addPoint, db, left, limitText, plan, record, spend, touch, visit } from './db'
import { concurrency, fishReady, setting, speak, ttsUsd } from './fish'
import { identify } from './telegram'

type Job = { id: number; text: string; abort: AbortController; allowAt: number }
import {stageMemory} from './agent'
const sessions = new Set<Live>()
const strip = (s: unknown) => String(s ?? '').replace(/<\|[^|]*\|>|\[[^\[\]]*\]/g, '').split(/\s+/).join(' ').trim()
const glue = (a: string, b: string) => (a ? a + ' ' + b : b).trim()
// Words a person stops on when the thought is not finished: wait a little longer before answering.
const unfinished = /(\.\.\.|…|,|-|\s(и|а|но|что|или|ещё|еще|чтобы|как|когда|если|потому что))$/i

class Live {
  who: { id: string; name: string; username: string } | null = null
  sid = ''; rate = 16000; fresh = false; closed = false
  fish: WebSocket | null = null; started = false; queue: Uint8Array[] = []; retryAt = 0; lastVoice = Date.now()
  pending = ''; taken = false; speaking = ''; continued = false; held = false; epoch = 0
  thought: Thought | null = null; thinking: Promise<void> | null = null; wanted = ''; stash: [string, string, number][] = []
  job: Job | null = null; seq = 0
  constructor(private ws: ServerWebSocket<any>) {}
  send(o: object) { try { this.ws.send(JSON.stringify(o)) } catch {} }
  fsend(o: object) { if (this.fish && this.started) try { this.fish.send(encode(o)) } catch {} }

  control(raw: string) {
    let m: any
    try { m = JSON.parse(raw) } catch { return }
    if (m.t === 'hello') return this.hello(m)
    if (!this.who) return
    if (m.t === 'sleep') this.sleep()
    else if (m.t === 'played') { if (m.key === this.speaking) this.spoken(m.status === 'complete' ? 'complete' : 'cut') }
    else if (m.t === 'stop') { this.cancel(); this.spoken('cut'); this.pending = ''; this.thought = null }
    else if (m.t === 'text') {
      const text = String(m.text ?? '').trim().slice(0, 2000)
      if (!text) return
      this.spoken('cut'); this.pending = glue(this.pending, text); this.send({ t: 'thinking' }); this.respond(this.pending)
    }
  }

  hello(m: any) {
    const parts=String(m.init||'').split('.')
    let stage=null
    if(parts.length===4 && parts[0]==='stage' && /^[a-f0-9]{2,160}$/.test(parts[1]) && Number(parts[2])>Date.now() && this.ws.data.req.headers.get('origin')==='https://velenie3.arpeh.xyz') {
      const mac = new Bun.CryptoHasher('sha256', require('node:fs').readFileSync('/opt/velenie3/result.key')).update(parts.slice(0,3).join('.')).digest('hex')
      if(mac===parts[3]) stage={id:'stage-'+parts[1], name:'',username:''}
    }
    const who = stage || identify(this.ws.data.req, String(m.init ?? ''), String(m.session ?? ''))
    if (!who) return this.send({ t: 'error', text: 'Открой приложение из бота @VelenieBot в Telegram' })
    if (!fishReady() || !ready()) return this.send({ t: 'error', text: 'Голос сейчас не подключён. Загляни чуть позже' })
    this.who = who; this.rate = Number(m.rate) || 16000
    this.sid = who.id + ':' + (String(m.session ?? '').replace(/[^a-z0-9-]/gi, '').slice(0, 40) || 'main')
    this.fresh = touch(who).replies < 2
    visit(who.id, this.sid)
    if(stage) this.send({t:'memory', text:stageMemory(who)})
    this.send({ t: 'ready', ...plan(who.id) })
    if (m.greet) { this.send({ t: 'thinking' }); this.respond('') }
  }

  audio(data: Uint8Array) {
    if (!this.who || Date.now() < this.retryAt) return
    if (!this.fish) this.connect()
    if (this.started) this.fsend({ type: 'audio', data })
    else { this.queue.push(data); if (this.queue.length > 250) this.queue.shift() }
  }

  connect() {
    // Fish counts every live session against the plan's concurrency: the one silent longest steps aside for a new voice.
    const others = [...sessions].filter(s => s.fish && s !== this)
    if (others.length >= Math.max(1, concurrency() - 2)) others.sort((a, b) => a.lastVoice - b.lastVoice)[0]!.sleep(true)
    const fish = new WebSocket('wss://api.fish.audio/v1/asr/realtime', { headers: { Authorization: 'Bearer ' + setting('FISH_API_KEY'), model: 'transcribe-stream-2' } } as any)
    fish.binaryType = 'arraybuffer'; this.fish = fish; this.started = false
    fish.onopen = () => fish.send(encode({ type: 'config', audio: { format: 'pcm_s16le', sample_rate: this.rate, channels: 1 }, language_hints: ['ru'], turn_detection: { mode: 'auto', eager: true }, results: { drafts: true, diarize: false, primary_speaker: true, tag_audio_events: false } }))
    fish.onmessage = e => {
      if (this.fish !== fish) return
      let m: any
      try { m = decode(new Uint8Array(e.data as ArrayBuffer)) } catch { return }
      this.event(m)
    }
    fish.onclose = () => {
      if (this.fish !== fish) return
      if (!this.started) this.retryAt = Date.now() + 3000
      this.fish = null; this.started = false; this.held = false
      if (!this.closed) this.send({ t: 'asleep' })
    }
    fish.onerror = () => {}
  }

  sleep(tell = false) {
    const fish = this.fish
    if (fish && this.started) try { fish.send(encode({ type: 'audio_done' })) } catch {}
    this.fish = null; this.started = false; this.queue = []; this.held = false
    setTimeout(() => { try { fish?.close() } catch {} }, 1500)
    if (tell) this.send({ t: 'asleep' })
  }

  event(m: any) {
    if (m.type === 'session_started') {
      this.started = true
      for (const q of this.queue) this.fsend({ type: 'audio', data: q })
      this.queue = []
      if (this.speaking) this.fsend({ type: 'agent_speaking', speaking: true })
    }
    else if (m.type === 'speech_start') { this.taken = false; if (this.speaking) this.send({ t: 'duck' }); else if (this.job) this.held = true }
    else if (m.type === 'user_backchannel') this.send({ t: 'unduck' })
    else if (m.type === 'user_turn_taken') this.take()
    else if (m.type === 'draft') {
      const text = strip(m.text)
      // While Velenie speaks, sound is her own echo or a mm-hm until Fish says the person took the turn.
      if (!text || (this.speaking && !this.taken)) return
      this.lastVoice = Date.now()
      const all = glue(this.pending, text)
      this.send({ t: 'draft', text: all }); this.consider(all)
    }
    else if (m.type === 'eager_end_of_turn') { const text = strip(m.text); if (this.taken && text) { this.consider(glue(this.pending, text)); this.respond(glue(this.pending, text), true) } }
    else if (m.type === 'turn_resumed') this.cancel()
    else if (m.type === 'committed') this.committed(m)
    else if (m.type === 'error') console.error('fish live', m.error_type, m.message)
  }

  /** The person is speaking to Velenie: she stops talking, and a reply still being prepared waits for the rest. */
  take() {
    this.taken = true; this.lastVoice = Date.now(); this.held = false
    if (this.speaking) { this.spoken('cut'); this.continued = true }
    if (this.job && this.job.allowAt) this.cancel()
    this.send({ t: 'turn' })
    this.flush()
  }

  committed(m: any) {
    const text = strip(m.text)
    if (m.user_turn === false) {
      // Background sound, another voice, or a mm-hm: nothing to answer.
      this.stash = []; this.held = false; this.send({ t: 'unduck' }); this.send({ t: 'draft', text: this.pending })
      if (!this.pending) this.thought = null
      return
    }
    if (!text) return
    if (!this.taken) this.take()
    this.taken = false
    const full = glue(this.pending, text)
    this.pending = full
    this.send({ t: 'heard', text }); this.send({ t: 'thinking' })
    if (this.job?.text === full) this.gate(this.job)
    else this.respond(full)
  }

  point(kind: string, title: string, parent: number) {
    if (!this.taken && !this.pending) { this.stash.push([kind, title, parent]); return 'нанесу' }
    return this.direct(kind, title, parent)
  }
  direct(kind: string, title: string, parent: number) {
    const p = addPoint(this.who!.id, kind, title, parent)
    if (p) this.send({ t: 'point', point: p })
    return p ? 'на карте: №' + p.id : 'не нанесено: такая точка уже есть'
  }
  flush() { const s = this.stash; this.stash = []; for (const [k, t, p] of s) this.direct(k, t, p) }

  /** Thinking while the person talks: one run at a time, the next one on what they have added since. */
  consider(text: string) {
    if (text.length < 60 || !this.who) return
    if (this.thinking) { this.wanted = text; return }
    if (this.thought && text.length - this.thought.forText.length < 70) return
    const who = this.who, epoch = this.epoch
    this.thinking = think(who, text, this.thought, (k, t, p) => epoch === this.epoch ? this.point(k, t, p) : this.direct(k, t, p))
      .then(t => { spend(who.id, t.cost); if (epoch === this.epoch && !this.closed) { this.thought = t; this.send({ t: 'thought' }) } })
      .catch(e => console.error('think failed', e))
      .finally(() => { this.thinking = null; const w = this.wanted; this.wanted = ''; if (w && epoch === this.epoch) this.consider(w) })
  }

  cancel() { if (this.job) { this.job.abort.abort(); this.job = null } }
  gate(job: Job) { job.allowAt = Date.now() + (unfinished.test(job.text) ? 1600 : 0) }
  async until(job: Job) { while (this.job === job && !this.closed && !(job.allowAt && Date.now() >= job.allowAt && !this.held)) await Bun.sleep(40) }

  /** Prepares a reply to everything said and not yet answered. A speculative one (Fish thinks the turn ended) is delivered only once the turn is final. */
  async respond(text: string, speculative = false) {
    this.cancel()
    const who = this.who!, job: Job = { id: ++this.seq, text, abort: new AbortController(), allowAt: 0 }, alive = () => this.job === job && !this.closed
    this.job = job; this.held = false
    if (!speculative) this.gate(job)
    try {
      if (text && left(who.id) <= 0) {
        await this.until(job)
        if (alive()) { this.job = null; this.pending = ''; this.send({ t: 'error', text: limitText(who.id), pay: true, ...plan(who.id) }) }
        return
      }
      if (text && this.thinking && !this.thought) await Promise.race([this.thinking, Bun.sleep(900)])
      if (!alive()) return
      const key = crypto.randomUUID(), t0 = Date.now()
      const a = await reply(who, text, key, this.continued, { trace:who.id.startsWith('stage-') ? (text:string)=>this.send({t:'prompt',text}) : undefined, voice: true, defer: true, thought: this.thought, signal: job.abort.signal, onPoint: p => this.send({ t: 'point', point: p }) })
      if (!alive()) return
      const sound = await speak(a.speech, this.fresh)
      await this.until(job)
      if (!alive()) return
      a.commit(); if(who.id.startsWith('stage-')) this.send({t:'memory',text:stageMemory(who)})
      record(who.id, this.sid, { heard: text, reply: a.text, voice: true, deliveryKey: key, delivery: 'pending', ms: Date.now() - t0, cost: a.cost + ttsUsd(a.speech), charge: Boolean(text) || a.ms > 0 })
      this.job = null; this.pending = ''; this.thought = null; this.wanted = ''; this.continued = false; this.epoch++
      this.speaking = key
      this.fsend({ type: 'agent_speaking', speaking: true }); this.fsend({ type: 'context_add', items: [{ role: 'assistant', text: a.text.slice(0, 2000) }] })
      setTimeout(() => { if (this.speaking === key) this.spoken('cut') }, 90_000)
      this.send({ t: 'reply', key, text: a.text, heard: text, audio: Buffer.from(sound).toString('base64'), ...plan(who.id) })
    } catch (e) {
      if (alive()) { this.job = null; console.error('live reply failed', e); this.send({ t: 'error', text: 'Не получилось ответить. Попробуй ещё раз' }) }
    }
  }

  /** Playback ended: only a reply played to the end counts as heard. */
  spoken(status: 'complete' | 'cut') {
    const key = this.speaking
    if (!key || !this.who) return
    this.speaking = ''
    const m = db.messages.select().where({ uid: this.who.id, deliveryKey: key, delivery: 'pending' }).get()
    if (m) db.messages.update(m.id, { delivery: status })
    this.fsend({ type: 'agent_speaking', speaking: false })
  }

  end() { this.closed = true; this.cancel(); this.spoken('cut'); this.sleep(); sessions.delete(this) }
}

export const live = {
  open(ws: ServerWebSocket<any>) { const s = new Live(ws); ws.data.live = s; sessions.add(s) },
  message(ws: ServerWebSocket<any>, msg: string | Buffer) { const s = ws.data.live as Live; if (typeof msg === 'string') s.control(msg); else s.audio(new Uint8Array(msg)) },
  close(ws: ServerWebSocket<any>) { (ws.data.live as Live | undefined)?.end() },
}
