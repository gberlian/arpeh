import { test, expect } from 'bun:test';
import { parseToolArgs } from './claude-code.ts';

const bs = String.fromCharCode(92), q = String.fromCharCode(34);
test('a backslash that JSON does not escape in tool arguments is read as a literal backslash', () => {
  expect(parseToolArgs('{' + q + 'command' + q + ':' + q + 'grep a' + bs + '?b' + q + '}')).toEqual({ command:'grep a' + bs + '?b' });
  expect(parseToolArgs('{' + q + 'n' + q + ':1}')).toEqual({ n:1 });
});
