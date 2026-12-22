import { describe, expect, test } from 'vitest';
import { judge, parsePolicy, type Usage } from '../src/core/policy.ts';

const fresh: Usage = () => 0;
const rules = (text: string) => {
  const parsed = parsePolicy(text);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
  return parsed.policy;
};
const verdict = (text: string, tool: string, args: Record<string, unknown> = {}, used: Usage = fresh) => judge(rules(text), tool, args, used);

describe('judging a call', () => {
  test('a tool no rule mentions is denied', () => {
    expect(verdict('allow list_customers', 'drop_database')).toEqual({ action: 'deny', line: null, why: 'default' });
  });

  test('an empty policy denies everything', () => {
    expect(verdict('', 'list_customers').action).toBe('deny');
  });

  test('the first matching rule wins, not the most permissive or the most precise', () => {
    expect(verdict('ask delete_*\nallow delete_customers', 'delete_customers')).toMatchObject({ action: 'ask', line: 1 });
    expect(verdict('allow delete_customers\nask delete_*', 'delete_customers')).toMatchObject({ action: 'allow', line: 1 });
  });

  test.each([
    ['read_*', 'read_customer', true],
    ['read_*', 'spread_customer', false],
    ['read', 'read_customer', false],
    ['*', 'anything', true],
    ['*_customers', 'delete_customers', true],
    ['read.customer', 'read_customer', false],
  ])('the pattern %s on %s: %s', (pattern, tool, matches) => {
    expect(verdict(`allow ${pattern}`, tool).action).toBe(matches ? 'allow' : 'deny');
  });

  test.each([
    ['expected_rows <= 10', { expected_rows: 10 }, true],
    ['expected_rows <= 10', { expected_rows: 11 }, false],
    ['expected_rows < 10', { expected_rows: 10 }, false],
    ['expected_rows >= 10', { expected_rows: 10 }, true],
    ['expected_rows > 10', { expected_rows: 10 }, false],
    ['city = Lyon', { city: 'Lyon' }, true],
    ['city != Lyon', { city: 'Lyon' }, false],
    ['before < 2016-01-01', { before: '2015-12-31' }, true],
    ['before < 2016-01-01', { before: '2022-01-01' }, false],
    ['filter.city = Lyon', { filter: { city: 'Lyon' } }, true],
    ['expected_rows <= 10 and city = Lyon', { expected_rows: 3, city: 'Paris' }, false],
  ])('allow when %s, with %j: %s', (condition, args, matches) => {
    expect(verdict(`allow t when ${condition}`, 't', args).action).toBe(matches ? 'allow' : 'deny');
  });

  test('an allow rule does not apply when the argument it checks is missing or has another type', () => {
    for (const args of [{}, { n: '5' }, { n: null }, { n: Number.NaN }]) expect(verdict('allow t when n <= 10', 't', args).action).toBe('deny');
  });

  test('a deny or ask rule does apply then, so leaving the argument out is no way around it', () => {
    expect(verdict('deny t when n > 10\nallow t', 't', {})).toMatchObject({ action: 'deny', line: 1 });
    expect(verdict('ask t when n > 10\nallow t', 't', { n: '99' })).toMatchObject({ action: 'ask', line: 1 });
    expect(verdict('ask t when n > 10\nallow t', 't', { n: 3 })).toMatchObject({ action: 'allow', line: 2 });
  });

  test('an argument name cannot reach the prototype', () => {
    expect(verdict('allow t when constructor.name != x', 't', {}).action).toBe('deny');
  });
});

describe('allowances', () => {
  const text = 'allow del when rows <= 10 max 20 rows/day\nallow del\nask del';

  test('a used-up allowance goes to the next ask rule and skips every later allow', () => {
    expect(verdict(text, 'del', { rows: 10 }, () => 10)).toMatchObject({ action: 'allow', line: 1 });
    expect(verdict(text, 'del', { rows: 10 }, () => 11)).toEqual({ action: 'ask', line: 3, why: 'limit' });
  });

  test('with no ask rule after it, a used-up allowance is a refusal', () => {
    expect(verdict('allow list max 60 calls/hour\nallow *', 'list', {}, () => 60)).toEqual({ action: 'deny', line: 1, why: 'limit' });
  });

  test('a negative amount cannot refill an allowance', () => {
    expect(verdict('allow del max 20 rows/day', 'del', { rows: -5 }).action).toBe('deny');
  });
});

describe('reading the file', () => {
  test('comments and blank lines keep the line numbers', () => {
    expect(verdict('# opening hours\n\nallow t  # fine', 't')).toMatchObject({ action: 'allow', line: 3 });
  });

  test('every bad line is reported with its number, and no policy comes out', () => {
    const parsed = parsePolicy('allow t\npermit t\nallow\nallow t when\nallow t when n ~ 3\nask t max 3 calls/week\ndeny t max 3 calls/day');
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.errors.map((e) => e.line)).toEqual([2, 3, 4, 5, 6, 7]);
  });
});
