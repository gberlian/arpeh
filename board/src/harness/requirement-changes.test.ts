import { expect, test } from 'bun:test';
import { changedCards } from './requirement-changes.ts';
import { turnProduced } from './turn-produced.ts';
import type { ChatEvent } from './project-chats.ts';

const id = '11111111-2222-4333-8444-555555555555', other = '21111111-2222-4333-8444-555555555555', project = '31111111-2222-4333-8444-555555555555';

test('each requirement tool names the card it changed, and a refused call names none', () => {
  const writer = ". The board's check writer is writing its check now and runs it once; read the result with board_status.";
  expect(changedCards('board_requirement_add', {}, 'Added card ' + id + ': The site loads.' + writer)).toEqual([{ id, text: 'The site loads.', change: 'added' }]);
  expect(changedCards('board_requirement_add', {}, 'Added card ' + id + ': The site loads. It has no check yet: write one with check_save.')).toEqual([{ id, text: 'The site loads', change: 'added' }]);
  expect(changedCards('board_card', {}, 'Writing a new check for card ' + id + ': The site loads. It runs once written; read the result with board_status.')).toEqual([{ id, text: 'The site loads', change: 'check' }]);
  expect(changedCards('board_card', {}, 'Choose delete or regenerate.')).toEqual([]);
  expect(changedCards('board_requirement_add', {}, 'This agent works only on its own project.')).toEqual([]);
  expect(changedCards('run', {}, 'Added card ' + id + ': printed by a command')).toEqual([]);
});

test('the starting requirements of a new project are listed, also for projects created before their cards were named', () => {
  const head = 'Created project Lib (ID ' + project + ') with its own repository and its own agent, and 2 requirement cards whose checks the board\'s check writer is writing.';
  const made = [{ id, text: 'It installs', change: 'added' as const, projectId: project }, { id: other, text: 'It adds numbers', change: 'added' as const, projectId: project }];
  expect(changedCards('project_create', {}, head + '\n- card ' + id + ': It installs\n- card ' + other + ': It adds numbers')).toEqual(made);
  expect(changedCards('project_create', { requirements: '- It installs\n2. It adds numbers\n' }, head, asked => asked === project ? [{ id: other, text: 'It adds numbers' }, { id, text: 'It installs' }] : [])).toEqual(made);
});

test('a card touched several times in a turn has one link that names the main change', () => {
  const call = (key: string, name: string, output: string): ChatEvent[] => [{ kind: 'start', id: key, name, input: { project: 'Lib' } }, { kind: 'end', id: key, output, failed: false }];
  const events = [...call('a', 'check_save', 'Saved the check of card ' + id + ': It installs.\nRan it: PASS in 1 s; 1 runs in the card\'s history.\nok'),
    ...call('b', 'requirement_edit', 'Card ' + id + ' of Lib now reads: It installs in a minute'), ...call('c', 'board_card', 'Writing a new check for card ' + id + ': It installs in a minute. It runs once written; read the result with board_status.')];
  expect(turnProduced(events, [], 'ws', undefined, () => [{ id: project, title: 'Lib' }])).toEqual([{ kind: 'requirement', id, projectId: project, text: 'It installs in a minute', change: 'edited' }]);
});
