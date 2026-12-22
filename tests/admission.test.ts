import { expect, test } from 'vitest';
import { MemoryStore } from '../src/core/store.ts';
import { Admission } from '../worker/admission.ts';

const HOUR = 3_600_000;
const NOON = Date.parse('2026-12-22T12:00:00Z');
const open = () => new Admission(new MemoryStore(), { perDay: 5, perVisitor: 2 });

test('one visitor cannot take every sandbox of the day', () => {
  const a = open();
  expect([1, 2, 3].map(() => a.admit('x', NOON))).toEqual(['ok', 'ok', 'visitor']);
  expect(a.admit('y', NOON)).toBe('ok');
});

test('a visitor may come back an hour later', () => {
  const a = open();
  a.admit('x', NOON);
  a.admit('x', NOON);
  expect(a.admit('x', NOON + HOUR)).toBe('ok');
});

test('the day has a ceiling for everybody, and starts again at midnight UTC', () => {
  const a = open();
  for (const v of ['a', 'b', 'c', 'd', 'e']) a.admit(v, NOON);
  expect(a.admit('f', NOON)).toBe('day');
  expect(a.admit('f', NOON + 13 * HOUR)).toBe('ok');
});

test('refused visitors do not use up the day', () => {
  const a = open();
  for (let i = 0; i < 20; i++) a.admit('x', NOON);
  expect(a.admit('y', NOON)).toBe('ok');
});
