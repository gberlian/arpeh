import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { withTeam } from './shared-chat-fixture';

const entry = (id: string, name: string) => JSON.stringify({ value: id, resolvedModel: id, displayName: name });
const answer = (...models: string[]) => `echo '{"type":"control_response","response":{"subtype":"success","request_id":"apetown-models","response":{"models":[${models.join(',')}]}}}'`;
const sonnet = entry('claude-sonnet-5-6', 'Sonnet 5.6'), haiku = entry('claude-haiku-5-5', 'Haiku 5.5'), opus = entry('claude-opus-5-6', 'Opus 5.6');
/** This computer's own sign-in offers no Opus; the added subscription does (seen on the owner's Mac, 24 Dec). */
const CLAUDE = `#!/bin/sh
if [ "$1" = auth ]; then echo '{"loggedIn":true}'; exit; fi
cat > /dev/null
if [ -z "$CLAUDE_CONFIG_DIR" ]; then ${answer(sonnet, haiku)}; else ${answer(opus, sonnet, haiku)}; fi
`;

test('chat model menu lists the Claude models of every signed-in subscription', async () => withTeam(async ({ owner, browser }) => {
  const page = await browser.newPage(); page.setDefaultTimeout(12_000);
  await page.goto(owner + '/board/p/team', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#parallel-model optgroup');
  const groups = await page.$$eval('#parallel-model optgroup:not([data-subscriptions])', els => els.map(g => [(g as HTMLOptGroupElement).label, [...g.children].map(o => o.textContent)]));
  expect(groups).toEqual([['Claude', ['Opus 5.6', 'Sonnet 5.6', 'Haiku 5.5']], ['GPT', ['gpt-6.3-astra']]]);
  expect(await fetch(owner + '/api/rays/team/model').then(r => r.json())).toMatchObject({ provider: 'codex', saved: 'gpt-6.3-astra' });
}, { prepare: dir => {
  writeFileSync(path.join(dir, 'bin', 'claude'), CLAUDE, { mode: 0o755 });
  writeFileSync(path.join(dir, 'workspaces', 'team', '.board', 'model-catalog.json'), JSON.stringify({ 'chatgpt-plan': { at: Date.now(), models: [{ id: 'gpt-6.3-astra', name: 'gpt-6.3-astra' }] } }));
  // Every subscription is marked out of quota: the menu lists its models all the same.
  const limits = path.join(dir, 'data', 'subscriptions', 'limits'); mkdirSync(limits, { recursive: true });
  for (const [provider, id] of [['claude', 'own'], ['claude', 'backup'], ['codex', 'plan']])
    writeFileSync(path.join(limits, provider + '-' + createHash('sha256').update(id!).digest('hex').slice(0, 24) + '.json'), JSON.stringify({ until: Date.now() + 3_600_000 }));
  return {};
} }), 38_000);
