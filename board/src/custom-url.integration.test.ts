import { expect, test } from 'bun:test';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fakeRelay, freshBoard } from './custom-url-fixture.ts';

// ARPEH_TEST_RELAY_URL and ARPEH_TEST_RELAY_KEY_FILE run the same turns through a real relay.
const live = process.env.ARPEH_TEST_RELAY_URL;
async function through(provider: 'claude' | 'codex') {
  const key = live ? readFileSync(process.env.ARPEH_TEST_RELAY_KEY_FILE!, 'utf8').trim() : 'relay-secret-' + crypto.randomUUID();
  const relay = live ? undefined : fakeRelay(key), url = live ?? relay!.url, board = await freshBoard();
  try {
    const add = (value: string) => board.post('/api/board/subscriptions', { action: 'custom-add', url, key: value, name: 'Office relay' });
    expect(await add('not-the-key')).toEqual({ status: 400, text: JSON.stringify({ error: 'The key is wrong.' }) });
    const added = await add(key);
    expect(added.status).toBe(200);expect(added.text).not.toContain(key);
    expect(JSON.parse(added.text).customUrls).toMatchObject([{ label: 'Office relay', url, providers: ['claude', 'codex'], activeFor: ['claude', 'codex'] }]);
    expect(statSync(path.join(board.data, 'subscriptions', 'custom-urls.json')).mode & 0o777).toBe(0o600);
    const offered = JSON.parse((await board.post('/api/projects/providers', {})).text).providers;
    expect(offered.map((p: any) => [p.provider, p.ok])).toEqual([['claude', true], ['codex', true]]);
    const made = await board.post('/api/projects/create', { name: 'fresh', mission: 'Test the custom URL', purpose: '', provider, auth: 'oauth', replyLanguage: 'en' });
    expect(made).toMatchObject({ status: 200 });
    const turn = await board.turn('fresh', live ? "Call the run tool once with exactly this command, then repeat its output word for word: printf 'CUSTOM-URL-%s' $((40+2))" : 'Print the marker.', live ? 150_000 : 30_000);
    expect(turn.error).toBeUndefined();expect(turn.answer).toContain('CUSTOM-URL-42');
    if (relay) {
      const calls = relay.seen.filter(r => r.path === (provider === 'claude' ? '/v1/messages' : '/v1/responses') && r.body.tools);
      expect(calls.length).toBe(2);expect(new Set(calls.map(r => r.model))).toEqual(new Set([turn.model!]));
    }
    expect(board.cliUsed()).toBe('');
    expect(board.holding(key)).toEqual([]);
    const listed = await (await fetch(board.origin + '/api/board/subscriptions?workspace=fresh')).text();
    expect(listed).toContain('Office relay');expect(listed).not.toContain(key);
    console.log('Fresh install, no sign-in: ' + turn.model + ' ran a command and answered "' + turn.answer!.slice(0, 80) + '" through ' + url);
  } finally { relay?.stop(); await board.stop(); }
}
test('fresh install completes a tool turn through a custom URL', () => through('claude'), 240_000);
test('a GPT model answers a tool turn through a custom URL', () => through('codex'), 240_000);
