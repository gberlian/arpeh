// Read-only: times the pages and data an open board asks for, and the board CPU over the same time.
const [base, ray, chat] = process.argv.slice(2) as [string, string, string];
const urls = ['/', '/board/p/' + ray, '/api/rays/' + ray + '/projects', '/api/rays/' + ray + '/chats/' + chat, '/api/board/running-turns'];
const pid = Bun.spawnSync(['lsof', '-nP', '-tiTCP:' + new URL(base).port, '-sTCP:LISTEN']).stdout.toString().trim().split('\n')[0]!;
const cpu = () => { const t = Bun.spawnSync(['ps', '-o', 'time=', '-p', pid]).stdout.toString().trim().split(':').map(Number); return t.reduce((n, v) => n * 60 + v, 0); };
const rss = () => Math.round(Number(Bun.spawnSync(['ps', '-o', 'rss=', '-p', pid]).stdout.toString()) / 1024);
const idle0 = cpu(), i0 = performance.now(); await Bun.sleep(15000);
const idle = Math.round((cpu() - idle0) / (performance.now() - i0) * 100000);
const rows = new Map<string, { ms: number[]; kb: number; bad: number }>(urls.map(u => [u, { ms: [], kb: 0, bad: 0 }]));
for (let i = 0; i < 12; i++) { for (const u of urls) { const r = rows.get(u)!, t = performance.now(); try { const res = await fetch(base + u, { signal: AbortSignal.timeout(10000) }), text = await res.text(); if (!res.ok) r.bad++; r.kb = Math.round(text.length / 1024); } catch { r.bad++; } r.ms.push(Math.round(performance.now() - t)); } await Bun.sleep(700); }
const running = await fetch(base + '/api/board/running-turns').then(r => r.json()).then(d => d.turns.map((t: any) => t.ray), () => []);
console.log('PID ' + pid + ', CPU ' + idle + '% of a core over 15 s without this script asking, memory ' + rss() + ' MB, turns running: ' + (running.join(', ') || 'none'));
for (const [u, r] of rows) { const s = [...r.ms].sort((a, b) => a - b); console.log(u.replace(chat, '<this chat>') + ': median ' + s[6] + ' ms, slowest ' + s.at(-1) + ' ms, ' + r.kb + ' KB' + (r.bad ? ', failed ' + r.bad : '')); }
export {};
