import { beforeAll, beforeEach, expect, test } from 'vitest';
import { append, checkpoint, newSigner, reseal, verify, type Checkpoint, type Entry, type Signer } from '../src/core/audit.ts';

let signer: Signer;
let log: Entry[];
let stamp: Checkpoint;
beforeAll(async () => { signer = await newSigner(); });
beforeEach(async () => {
  log = [];
  await append(log, 'open', { policy: 'x' }, 1000);
  await append(log, 'call', { tool: 'list', decision: 'allow' }, 1001);
  await append(log, 'approval', { id: 'a', answer: 'yes' }, 1002);
  await append(log, 'result', { tool: 'del', ok: true }, 1003);
  stamp = await checkpoint(log, signer, 1004);
});
const check = (entries: Entry[], c: Checkpoint | null = stamp) => verify(entries, c, signer.publicKey);

test('an untouched log is whole', async () => {
  expect(await check(log)).toEqual({ whole: true, broken: [], stamp: 'ok' });
});

test('editing one entry breaks it and every entry after it', async () => {
  const forged = structuredClone(log);
  (forged[2]!.data as { answer: string }).answer = 'no';
  expect(await check(forged)).toMatchObject({ whole: false, broken: [2, 3] });
});

test('changing only the time of an entry is seen too', async () => {
  const forged = structuredClone(log);
  forged[1]!.at += 1;
  expect(await check(forged)).toMatchObject({ whole: false, broken: [1, 2, 3] });
});

test('deleting an entry in the middle breaks everything after the hole', async () => {
  expect(await check(log.toSpliced(2, 1))).toMatchObject({ whole: false, broken: [2] });
});

test('swapping two entries is seen', async () => {
  expect(await check([log[0]!, log[2]!, log[1]!, log[3]!])).toMatchObject({ whole: false, broken: [1, 2, 3] });
});

test('cutting the end leaves a valid chain, and only the signed checkpoint shows it', async () => {
  const cut = log.slice(0, 2);
  expect(await check(cut, null)).toEqual({ whole: true, broken: [], stamp: 'none' });
  expect(await check(cut)).toEqual({ whole: false, broken: [], stamp: 'missing-entries' });
});

test('recomputing every fingerprint after a forgery gives a valid chain, and only the checkpoint shows it', async () => {
  const forged = structuredClone(log);
  (forged[2]!.data as { answer: string }).answer = 'no';
  const rebuilt = await reseal(forged);
  expect(await check(rebuilt, null)).toMatchObject({ whole: true });
  expect(await check(rebuilt)).toEqual({ whole: false, broken: [], stamp: 'other-log' });
});

test('a checkpoint signed by someone else is refused', async () => {
  const forged = await reseal(log.slice(0, 2));
  expect(await check(forged, await checkpoint(forged, await newSigner(), 1005))).toEqual({ whole: false, broken: [], stamp: 'bad-signature' });
});

test('moving a checkpoint to another entry breaks its signature', async () => {
  expect((await check(log, { ...stamp, seq: 1, hash: log[1]!.hash })).stamp).toBe('bad-signature');
});

test('entries written after the last checkpoint are still whole', async () => {
  await append(log, 'call', { tool: 'list' }, 1006);
  expect(await check(log)).toEqual({ whole: true, broken: [], stamp: 'ok' });
});
