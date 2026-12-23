import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { withTeam } from './shared-chat-fixture.ts';

// Owner 23 Dec: a chat showed "null is not an object (evaluating 'o.provider')" instead of its messages, because a load cut
// off partway was kept as the chat. This server sends the headers and half of the answer, then stops or goes on slowly.
test('a chat load that stalls shows a plain line, a slow one finishes, and messages on screen stay', async () => {
  await withTeam(async ({ owner, project, board, browser }) => {
    const turns = path.join(board, 'harness', 'chats', project, 'turns');
    mkdirSync(turns, { recursive: true });
    const add = (text: string, minute: number) => { const id = randomUUID(), at = new Date(Date.UTC(2026, 11, 1, 10, minute)).toISOString();
      writeFileSync(path.join(turns, id + '.json'), JSON.stringify({ id, at, endedAt: at, text, answer: 'Reply to ' + text + ' ' + 'word '.repeat(2000) })); };
    for (let i = 0; i < 20; i++) add('question-' + i + '-end', i);
    let mode: 'stall' | 'slow' | 'pass' = 'stall', unchanged = 0;
    const started = { stall: 0, slow: 0, pass: 0 };
    const proxy = Bun.serve({ hostname: '127.0.0.1', port: 0, idleTimeout: 120, async fetch(request) {
      const u = new URL(request.url), headers = new Headers(request.headers);
      headers.set('host', new URL(owner).host); headers.delete('accept-encoding'); if (headers.has('origin')) headers.set('origin', owner);
      const answer = await fetch(owner + u.pathname + u.search, { method: request.method, headers, redirect: 'manual', body: request.method === 'POST' ? await request.arrayBuffer() : undefined });
      const out = new Headers(answer.headers); out.delete('content-length'); out.delete('content-encoding');
      if (answer.status === 304) { if (u.pathname.endsWith('/chats/' + project)) unchanged++; return new Response(null, { status: 304, headers: out }); }
      const body = new Uint8Array(await answer.arrayBuffer());
      if (request.method !== 'GET' || !u.pathname.endsWith('/chats/' + project)) return new Response(body, { status: answer.status, headers: out });
      started[mode]++;
      if (mode === 'pass') return new Response(body, { status: answer.status, headers: out });
      const slow = mode === 'slow'; let gone = false;
      return new Response(new ReadableStream({ async start(c) {
        c.enqueue(body.slice(0, body.length >> 1));
        // Longer than both the old 5 s limit and the 10 s without data that ends a load now.
        for (let i = 0; slow && i < 6 && !gone; i++) { await Bun.sleep(2000); try { const half = body.length >> 1, step = Math.ceil((body.length - half) / 6); c.enqueue(body.slice(half + i * step, half + (i + 1) * step)); } catch { return; } }
        if (slow && !gone) try { c.close(); } catch {}
      }, cancel() { gone = true; } }), { status: answer.status, headers: out });
    } });
    try {
      const tab = await browser.newPage(), errors: string[] = [];
      tab.on('pageerror', e => errors.push(String(e)));
      const log = () => tab.$eval('#parallel-log', e => e.textContent ?? '');
      const shows = (text: string, timeout: number) => tab.waitForFunction(t => (document.getElementById('parallel-log')?.textContent ?? '').includes(t), { timeout, polling: 100 }, text);
      await tab.goto('http://127.0.0.1:' + proxy.port + '/board/p/team?project=' + project, { waitUntil: 'domcontentloaded' });
      await shows('This chat is taking longer to load. Trying again.', 25_000);
      mode = 'slow';
      await shows('question-19-end', 45_000);
      expect(await log()).not.toContain('taking longer');
      const slowLoads = started.slow;
      mode = 'stall'; add('question-new-end', 30);
      const stalled = started.stall;
      for (let i = 0; i < 100 && started.stall === stalled; i++) await Bun.sleep(100);
      await Bun.sleep(11_500);
      expect(await log()).toContain('question-19-end');
      expect(await log()).not.toContain('taking longer');
      mode = 'pass';
      await shows('question-new-end', 25_000);
      const before = unchanged; await Bun.sleep(5000);
      expect(unchanged).toBeGreaterThan(before);
      expect(await log()).toContain('question-new-end');
      expect(await log()).not.toMatch(/null|undefined|not an object|Cannot read/);
      console.log('loads started', JSON.stringify(started), 'slow', slowLoads, 'unchanged', unchanged);
      // One load at a time: a poll never replaces the slow load still under way.
      expect(slowLoads).toBe(1);
      expect(errors).toEqual([]);
    } finally { proxy.stop(true); }
  });
}, 150_000);
