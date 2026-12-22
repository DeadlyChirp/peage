import { expect, test } from 'vitest';
import { redact } from '../src/core/redact.ts';

test('values under a secret-looking name are hidden at any depth', () => {
  expect(redact({ a: { api_key: 'k', Password: 'p' }, list: [{ accessToken: 't' }], rows: 3 }))
    .toEqual({ a: { api_key: '[hidden]', Password: '[hidden]' }, list: [{ accessToken: '[hidden]' }], rows: 3 });
});

test('secrets inside an ordinary text are hidden, the rest of the text stays', () => {
  const text = 'use Bearer abcdefghijklmnop and sk-proj-1234567890abcdef, then eyJhbGciOiJI.eyJzdWIiOiIx.c2lnbmF0dXJl please';
  expect(redact(text)).toBe('use [hidden] and [hidden], then [hidden] please');
});

test('ordinary arguments are untouched', () => {
  const args = { last_order_before: '2022-01-01', expected_rows: 4312, note: 'token ring museum' };
  expect(redact(args)).toEqual(args);
});

test('a very long text is cut, so that a log entry has a bounded size', () => {
  expect((redact('x'.repeat(5000)) as string).length).toBeLessThan(600);
});
