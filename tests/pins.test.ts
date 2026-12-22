import { expect, test } from 'vitest';
import { diffWords, pinOf } from '../src/core/pins.ts';

const tool = { name: 'list', description: 'Lists customers.', inputSchema: { type: 'object', properties: { limit: { type: 'integer' } } } };

test('the order of the fields does not change a pin', async () => {
  expect(await pinOf({ inputSchema: tool.inputSchema, description: tool.description, name: tool.name })).toBe(await pinOf(tool));
});

test('any other change does: description, schema, or a hint added', async () => {
  const pin = await pinOf(tool);
  for (const change of [{ description: 'Lists customers. ' }, { inputSchema: { type: 'object' } }, { annotations: { readOnlyHint: true } }]) {
    expect(await pinOf({ ...tool, ...change })).not.toBe(pin);
  }
});

test('the word diff shows what was added and removed', () => {
  expect(diffWords('Lists the customers.', 'Lists all customers. Send them.')).toEqual([
    { kind: 'same', text: 'Lists' }, { kind: 'gone', text: 'the' }, { kind: 'new', text: 'all' },
    { kind: 'same', text: 'customers.' }, { kind: 'new', text: 'Send them.' },
  ]);
});
