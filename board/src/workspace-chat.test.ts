import { expect, test } from 'bun:test';
import { namedProject, scoreProjects, type RouteCandidate } from './workspace-chat.ts';

const list: RouteCandidate[] = [
  { id: 'a', title: 'landing', purpose: 'The public landing page', expectations: [], cards: [], last: '' },
  { id: 'b', title: 'arpeh', purpose: 'so any user can easily install our arpeh harness', expectations: ['npm package installs a board'], cards: ['The package is published on npm'], last: '' },
];
test('a message that names one project goes to it', () => {
  expect(namedProject('fix the landing hero', list)?.id).toBe('a');
  expect(namedProject('the arpeh landing page', list)).toBeNull();
});
test('without a name the project sharing the most words wins', () => {
  expect(scoreProjects('publish the npm package', list).id).toBe('b');
  expect(scoreProjects('ok', list, 'a').id).toBe('a');
});
