import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DECISION_ANSWER_MAX, overAnswerLimit } from './decision-limits.ts';
import { ask, DecisionService, wait } from './decisions.ts';
import { decisionAnswered } from './pickup.ts';
import { boardContext } from './harness/context.ts';
import { decisionAnswerRead } from './harness/board-tools.ts';
import { createProjectChat, sendToChat, startQueuedTurn } from './harness/project-chats.ts';

async function workspace(run: (root: string, folder: string) => Promise<void> | void) {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'decision-limit-'))), folder = path.join(root, 'demo');
  try { mkdirSync(folder); writeFileSync(path.join(folder, 'GOALS.md'), '# Demo\n'); await run(root, folder); }
  finally { rmSync(root, { recursive: true, force: true }); }
}

test('one limit covers a whole answer, and an answer saved before it still opens', () => workspace((root, folder) => {
  expect(overAnswerLimit(DECISION_ANSWER_MAX)).toBe('');
  expect(overAnswerLimit(DECISION_ANSWER_MAX + 1)).toStartWith('1 character over');
  const service = new DecisionService(root), most = 'ж'.repeat(DECISION_ANSWER_MAX);
  const one = ask(folder, 'Colour', 'Which?', [{ key: 'a', label: 'A' }]);
  expect(() => service.answer('demo', one.id, '', most + 'ж')).toThrow('1 character over');
  expect(service.answer('demo', one.id, '', most).note).toBe(most);
  expect(decisionAnswered(folder, one.id)).toBe(true);
  const two = ask(folder, 'Two', '', [], true, undefined, undefined, [{ key: 'x', question: 'X?', text: true }, { key: 'y', question: 'Y?', text: true }]);
  expect(() => service.answer('demo', two.id, { x: { note: most }, y: { note: 'z' } }, '')).toThrow('1 character over');
  const old = ask(folder, 'Old', 'Which?', [{ key: 'a', label: 'A' }]);
  writeFileSync(path.join(folder, 'decisions', 'pending', old.id + '.answer.json'), JSON.stringify({ key: '', note: most + 'old', at: '2026-12-01T10:00:00Z' }));
  expect(wait(folder, old.id)?.note).toEndWith('old');
  expect(service.list(['demo'], [old.id])[0]?.state).toBe('answered');
}));

test('the agent list marks a long answer as shortened, shows only the current one, and the answer tool gives it all', () => workspace((root, folder) => {
  const service = new DecisionService(root), d = ask(folder, 'Colour', 'Which?', [{ key: 'a', label: 'A' }]);
  service.answer('demo', d.id, '', 'replaced words');
  service.answer('demo', d.id, '', 'word '.repeat(1000) + 'last words', true);
  const list = boardContext(root, 'demo', []);
  expect(list).toContain('(shortened; decision_answer_read ' + d.id + ' gives it in full)');
  expect(list).not.toContain('replaced words');
  expect(decisionAnswerRead(folder, d.id)).toContain('last words');
}));

test('long answers waiting in a chat start one by one instead of blocking it', () => workspace(async (root, folder) => {
  mkdirSync(path.join(folder, '.board'), { recursive: true });
  writeFileSync(path.join(folder, '.board', 'harness.json'), JSON.stringify({ provider: 'codex', auth: 'oauth' }));
  for (const args of [['init', '-q'], ['config', 'user.name', 'T'], ['config', 'user.email', 't@localhost'], ['add', '.'], ['commit', '-qm', 'Start']]) execFileSync('git', args, { cwd: folder, stdio: 'pipe' });
  const chat = await createProjectChat(root, 'demo', { title: 'Long' }), id = randomUUID();
  const turns = path.join(folder, '.board', 'harness', 'chats', chat.id, 'turns'), file = path.join(turns, id + '.json');
  mkdirSync(turns, { recursive: true });
  const busy = { id, at: new Date().toISOString(), text: 'Working', pid: process.pid };
  writeFileSync(file, JSON.stringify(busy));
  const seen: string[] = [], start = ((_r: string, _w: string, _c: string, input: { text: string }) => { seen.push(input.text); return { id: randomUUID() }; }) as never;
  const sent = ['a'.repeat(100_000), 'b'.repeat(40_000), 'c'.repeat(40_000), 'short one', 'short two'];
  for (const text of sent) { expect(sendToChat(root, 'demo', chat.id, text, start)).toBe('queued'); await Bun.sleep(5); }
  writeFileSync(file, JSON.stringify({ ...busy, answer: 'done' }));
  while (startQueuedTurn(root, 'demo', chat.id, start));
  expect(seen).toEqual([sent[0]!, sent[1]!, sent.slice(2).join('\n\n')]);
}));
