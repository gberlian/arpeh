import {conversations} from './src/link'
import { stagingAsset } from "./staging-assets"
// Service entry: the app, plus (when a bot token is configured) a public https tunnel registered as the bot's button.
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { setting } from "./src/fish"
import { secret, tg, urlFile } from "./src/telegram"
import { live } from "./src/live"

const port = process.env.PORT ?? "3000"
// The app runs on an inner port; this process fronts it and adds the live voice WebSocket at /ws.
const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("") }), inner = probe.port
probe.stop(true)
const children: Bun.Subprocess[] = [Bun.spawn(["/usr/local/bin/bun", "node_modules/tradjs/bin/tradjs.ts", "serve", String(inner), "--host", "127.0.0.1"], { stdout: "inherit", stderr: "inherit" })]
Bun.serve({
  hostname: "127.0.0.1", port: Number(port), idleTimeout: 120,
  async fetch(req: Request, server: any) {
    const u = new URL(req.url)
    if(u.pathname==='/conversations')return conversations(req)
    if(u.pathname==='/result') return new Response(Bun.file('/opt/velenie3/result.html'),{headers:{'Cache-Control':'no-store','Content-Security-Policy':"frame-ancestors https://velenie-board.arpeh.xyz; default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'",'Referrer-Policy':'no-referrer'}})
    const asset = await stagingAsset(req); if (asset) return asset
    if (u.pathname.endsWith("/ws") && req.headers.get("upgrade")?.toLowerCase() === "websocket") return server.upgrade(req, { data: { req: { headers: new Headers(req.headers), url: req.url } } }) ? undefined : new Response("no", { status: 400 })
    const headers = new Headers(req.headers)
    headers.set("accept-encoding", "identity")
    try {
      const res = await fetch("http://127.0.0.1:" + inner + u.pathname + u.search, { method: req.method, headers, body: req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer(), redirect: "manual" })
      const out = new Headers(res.headers)
      for (const h of ["content-encoding", "content-length", "transfer-encoding"]) out.delete(h)
      return new Response(res.body, { status: res.status, headers: out })
    } catch { return new Response("starting", { status: 503 }) }
  },
  websocket: live,
} as any)
const stop = () => { for (const c of children) try { c.kill() } catch {} ; process.exit(0) }
process.on("SIGTERM", stop); process.on("SIGINT", stop)
if (setting("VELENIE_TUNNEL") !== "off") rmSync(urlFile, { force: true })

async function publish(url: string) {
  for (let i = 0; i < 30; i++) {
    try { if ((await fetch(url + "/api/status", { signal: AbortSignal.timeout(5000) })).ok) break } catch {}
    await Bun.sleep(2000)
  }
  mkdirSync(dirname(urlFile), { recursive: true }); writeFileSync(urlFile, url)
  const menu = await tg("setChatMenuButton", { menu_button: { type: "web_app", text: "Говорить", web_app: { url } } })
  const hook = await tg("setWebhook", { url: url + "/api/telegram", secret_token: secret(), allowed_updates: ["message", "pre_checkout_query"] })
  await tg("setMyCommands", { commands: [{ command: "start", description: "Начать разговор" }] }).catch(() => {})
  await tg("setMyShortDescription", { short_description: "VELENIE: голос, который помогает услышать свои настоящие желания." }).catch(() => {})
  await tg("setMyDescription", { description: "Я VELENIE. Говори со мной голосом: я помогу услышать твои настоящие желания и найти к ним путь. Нажми «Говорить» рядом с полем ввода." }).catch(() => {})
  const current = await tg("getChatMenuButton", {}).catch(() => null)
  console.log("telegram:", url, "menu", menu.ok, current?.result?.type ?? menu.description ?? "", "webhook", hook.ok, hook.description ?? "")
}

if (setting("TELEGRAM_BOT_TOKEN") && setting("VELENIE_TUNNEL") !== "off") {
  const tunnel = Bun.spawn(["cloudflared", "tunnel", "--no-autoupdate", "--protocol", "http2", "--url", `http://127.0.0.1:${port}`], { stdout: "ignore", stderr: "pipe" })
  children.push(tunnel)
  ;(async () => {
    const dec = new TextDecoder()
    let buf = "", found = false
    for await (const chunk of tunnel.stderr as any) {
      const line = dec.decode(chunk)
      process.stderr.write(line)
      if (found) continue
      buf += line
      const m = buf.match(/https:[/][/][a-z0-9-]+[.]trycloudflare[.]com/)
      if (m) { found = true; publish(m[0]).catch(e => console.error("telegram publish failed", e)) }
    }
  })()
}
await children[0]!.exited
stop()
