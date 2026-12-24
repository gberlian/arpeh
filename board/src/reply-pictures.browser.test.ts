import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { withTeam } from './shared-chat-fixture.ts';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

// 24 Dec: agents save screenshots in their chat's checkout, and the board answered 404 for every one of them in their replies.
test('a screenshot saved in the chat checkout shows in the reply', async () => withTeam(async ({ ann, loginAs, owner, origin, project, board, dir, browser }) => {
  const chat = path.join(board, 'harness', 'chats', project), turns = path.join(chat, 'turns'), shots = path.join(chat, 'checkout', '.board', 'scratch', 'shots');
  mkdirSync(turns, { recursive: true }); mkdirSync(shots, { recursive: true });
  writeFileSync(path.join(shots, 'real.png'), PNG);
  writeFileSync(path.join(shots, 'secret.txt'), 'not a picture');
  writeFileSync(path.join(dir, 'outside.png'), PNG);
  symlinkSync(path.join(dir, 'outside.png'), path.join(shots, 'link.png'));
  const id = randomUUID(), at = new Date().toISOString();
  writeFileSync(path.join(turns, id + '.json'), JSON.stringify({ id, at, endedAt: at, text: 'Show me', answer: 'Here:\n\n![Real picture](.board/scratch/shots/real.png)\n\n![Missing picture](.board/scratch/shots/none.png)' }));
  for (const view of [{ width: 1280, height: 800 }, { width: 390, height: 844, isMobile: true, hasTouch: true }]) {
    const context = await browser.createBrowserContext(), tab = await context.newPage();
    await tab.setViewport(view);
    await tab.goto(owner + '/board/p/team?project=' + project + '#turn-' + id, { waitUntil: 'load' });
    await tab.waitForSelector('#turn-' + id, { visible: true, timeout: 15_000 });
    await tab.waitForFunction(turn => {
      const reply = document.getElementById('turn-' + turn), img = reply?.querySelector<HTMLImageElement>('img.md-image[alt="Real picture"]');
      return !!img?.complete && img.naturalWidth > 0 && reply?.querySelector('.md-image-alt')?.textContent === 'Missing picture';
    }, { timeout: 10_000 }, id);
    await context.close();
  }
  const image = (file: string, chatId = project, ray = 'team') => '/api/decisions/image?' + new URLSearchParams({ ray, chat: chatId, path: '.board/scratch/shots/' + file });
  const status = (url: string) => fetch(owner + url).then(r => r.status);
  expect(await status(image('real.png'))).toBe(200);
  for (const url of [image('secret.txt'), image('link.png'), image('../../../../turns/' + id + '.json'), image('real.png', '../' + project), image('real.png', randomUUID())])
    expect([url, (await status(url)) >= 400]).toEqual([url, true]);
  loginAs(ann);
  const tab = await browser.newPage();
  expect((await tab.goto(origin + image('real.png')))!.status()).toBe(200);
  expect((await tab.goto(origin + image('real.png', project, 'other')))!.status()).toBe(403);
}), 90_000);
