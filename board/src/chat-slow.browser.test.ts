import { expect, test } from 'bun:test';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { withTeam } from './shared-chat-fixture.ts';

// Owner 23 Dec: a chat whose answer was 16.5 MB never opened over a slow connection and showed "Cannot read properties".
test('a chat with 16 MB of step records opens over a slow connection', async () => {
  await withTeam(async ({ owner, project, board, browser }) => {
    const turns = path.join(board, 'harness', 'chats', project, 'turns');
    mkdirSync(turns, { recursive: true });
    const filler = () => randomBytes(5700).toString('base64');
    let saved = 0;
    for (let i = 0; i < 50; i++) {
      const id = randomUUID(), at = new Date(Date.UTC(2026, 11, 1, 10, i)).toISOString(), lines: string[] = [];
      for (let n = 0; n < 22; n++) {
        const step = { id: 'tool-' + n, step: n, at };
        lines.push(JSON.stringify({ kind: 'start', ...step, name: 'run', title: 'Step ' + n, input: { command: filler() } }),
          JSON.stringify({ kind: 'end', ...step, durationMs: 5, failed: false, output: filler() }));
      }
      const events = lines.join('\n') + '\n';
      saved += events.length;
      writeFileSync(path.join(turns, id + '.jsonl'), events);
      writeFileSync(path.join(turns, id + '.json'), JSON.stringify({ id, at, endedAt: at, text: 'question-' + i + '-end', answer: 'Reply ' + i }));
    }
    const size = (await (await fetch(owner + '/api/rays/team/chats/' + project)).arrayBuffer()).byteLength;
    const tab = await browser.newPage(), errors: string[] = [];
    tab.on('pageerror', e => errors.push(String(e)));
    await tab.setViewport({ width: 1280, height: 800 });
    await tab.emulateNetworkConditions({ download: 400 * 1024, upload: 100 * 1024, latency: 200 });
    const start = Date.now();
    await tab.goto(owner + '/board/p/team?project=' + project, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    const pageMs = Date.now() - start;
    await tab.waitForFunction(() => /question-49-end|Cannot read|not an object/.test(document.getElementById('parallel-log')?.textContent ?? ''), { timeout: 45_000, polling: 50 }).catch(() => {});
    const shownMs = Date.now() - start;
    // Several polls later the messages are still there.
    await Bun.sleep(8000);
    const log = await tab.$eval('#parallel-log', e => e.textContent ?? '');
    if (process.env.SLOW_CHAT_SHOT) await tab.screenshot({ path: process.env.SLOW_CHAT_SHOT as `${string}.png` });
    console.log(JSON.stringify({ savedBytes: saved, answerBytes: size, pageMs, shownMs, text: log.slice(0, 160), errors }));
    expect(saved).toBeGreaterThan(16_000_000);
    expect(size).toBeLessThan(1_000_000);
    expect(log).toContain('question-49-end');
    expect(log).not.toMatch(/Cannot read|not an object|taking longer/);
    expect(errors).toEqual([]);
  });
}, 150_000);
