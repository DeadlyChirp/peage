import { beforeEach, expect, test } from 'vitest';
import { Approvals, hashCall } from '../src/core/approval.ts';
import { MemoryStore } from '../src/core/store.ts';

const TTL = 600_000;
let approvals: Approvals;
let n: number;
beforeEach(() => {
  n = 0;
  approvals = new Approvals(new MemoryStore(), { ttlMs: TTL, maxPending: 3, random: () => `r${n++}` });
});
const ask = (callHash: string, now = 0) => {
  const asked = approvals.ask({ callHash, tool: 'del', args: {}, now });
  if (asked.status !== 'pending') throw new Error(asked.status);
  return asked.approval;
};

test('a pending call stays closed until a human answers', () => {
  ask('h');
  expect(approvals.spend('h', 1)).toBe('pending');
});

test('a yes opens the same call once, and only once', () => {
  const a = ask('h');
  expect(approvals.decide(a.id, a.secret, true, 1)).toBe('ok');
  expect(approvals.spend('h', 2)).toBe('approved');
  expect(approvals.spend('h', 3)).toBe('none');
});

test('a yes for one call says nothing about another', () => {
  const a = ask('h');
  approvals.decide(a.id, a.secret, true, 1);
  expect(approvals.spend('other', 2)).toBe('none');
});

test('changing one argument, the tool, the sandbox or the tool description changes the hash', async () => {
  const call = { scope: 's', tool: 'del', pin: 'p', args: { before: '2022-01-01', rows: 4312 } };
  const hash = await hashCall(call);
  expect(await hashCall({ ...call, args: { rows: 4312, before: '2022-01-01' } })).toBe(hash);
  for (const other of [{ args: { ...call.args, rows: 4313 } }, { tool: 'del2' }, { scope: 's2' }, { pin: 'p2' }]) {
    expect(await hashCall({ ...call, ...other })).not.toBe(hash);
  }
});

test('the secret of the link is needed, the identifier alone is not enough', () => {
  const a = ask('h');
  expect(approvals.decide(a.id, 'guess', true, 1)).toBe('forbidden');
  expect(approvals.decide(a.id, a.id, true, 1)).toBe('forbidden');
  expect(approvals.spend('h', 2)).toBe('pending');
});

test('an answer cannot be changed or given twice', () => {
  const a = ask('h');
  approvals.decide(a.id, a.secret, false, 1);
  expect(approvals.decide(a.id, a.secret, true, 2)).toBe('answered');
  expect(approvals.spend('h', 3)).toBe('refused');
});

test('a no holds for the same call until it expires, so the agent cannot insist', () => {
  const a = ask('h');
  approvals.decide(a.id, a.secret, false, 1);
  expect(approvals.spend('h', TTL - 1)).toBe('refused');
  expect(approvals.spend('h', TTL)).toBe('none');
});

test('an expired request can no longer be answered, and an expired yes opens nothing', () => {
  const late = ask('h');
  expect(approvals.decide(late.id, late.secret, true, TTL)).toBe('expired');
  const b = ask('i', TTL);
  approvals.decide(b.id, b.secret, true, TTL + 1);
  expect(approvals.spend('i', 2 * TTL)).toBe('none');
});

test('asking again for the same call does not create a second request', () => {
  expect(ask('h', 5).id).toBe(ask('h', 0).id);
});

test('an agent cannot bury the human under requests', () => {
  for (const h of ['a', 'b', 'c']) ask(h);
  expect(approvals.ask({ callHash: 'd', tool: 'del', args: {}, now: 1 }).status).toBe('flooded');
});
