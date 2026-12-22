import { expect, test } from 'vitest';
import { Budget } from '../src/core/budget.ts';
import { judge, parsePolicy } from '../src/core/policy.ts';
import { MemoryStore } from '../src/core/store.ts';

const HOUR = 3_600_000;
const parsed = parsePolicy('allow list_* max 2 calls/hour\nallow del max 20 rows/day');
if (!parsed.ok) throw new Error('bad policy');
const { policy } = parsed;

function setup() {
  const budget = new Budget(new MemoryStore());
  const call = (tool: string, args: Record<string, unknown>, now: number) => {
    const verdict = judge(policy, tool, args, budget.usage(now));
    if (verdict.action === 'allow') budget.take(policy, verdict, args, now);
    return verdict.action;
  };
  return { budget, call };
}

test('calls are counted per hour, together for every tool under the same pattern', () => {
  const { call } = setup();
  expect([call('list_a', {}, 0), call('list_b', {}, 1), call('list_a', {}, 2)]).toEqual(['allow', 'allow', 'deny']);
});

test('the allowance comes back with the next window', () => {
  const { call } = setup();
  call('list_a', {}, 0);
  call('list_a', {}, 1);
  expect(call('list_a', {}, HOUR - 1)).toBe('deny');
  expect(call('list_a', {}, HOUR)).toBe('allow');
});

test('a big deletion cut into small ones is stopped by the sum', () => {
  const { call } = setup();
  expect([1, 2, 3].map((n) => call('del', { rows: 9 }, n))).toEqual(['allow', 'allow', 'deny']);
  expect(call('del', { rows: 2 }, 4)).toBe('allow');
});
