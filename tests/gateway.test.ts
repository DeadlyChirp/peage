import { expect, test } from 'vitest';
import { verify } from '../src/core/audit.ts';
import { CustomerFile } from '../src/demo/customers.ts';
import { answer, BIG, connect, desk, signer, visit, type Visit } from './helpers.ts';

const agent = (v: Visit) => connect(v.url, (r) => v.sandbox.fetch(r));
const left = (v: Visit) => new CustomerFile(v.store).all().length;
const status = (result: unknown) => (result as { _meta?: Record<string, unknown> })._meta?.['peage/status'];
const kinds = (v: Visit) => v.sandbox.gateway.log().entries.map((e) => (e.kind === 'call' ? e.data.decision : e.kind));

test('a reading passes, and the answer comes from the server behind', async () => {
  const v = await visit();
  const result = await (await agent(v)).callTool({ name: 'list_customers', arguments: { last_order_before: '2022-01-01' } });
  expect(result.structuredContent).toMatchObject({ total: 4312 });
  expect(kinds(v)).toEqual(['open', 'allowed', 'result']);
});

test('the big deletion stops, and nothing is deleted while it waits', async () => {
  const v = await visit();
  const result = await (await agent(v)).callTool({ name: 'delete_customers', arguments: BIG });
  expect(result.isError).toBe(true);
  expect(status(result)).toBe('waiting');
  expect(left(v)).toBe(9486);
});

test('after a yes the same call passes once, and the rows are really gone', async () => {
  const v = await visit();
  const client = await agent(v);
  await client.callTool({ name: 'delete_customers', arguments: BIG });
  await answer(v, true);
  expect((await client.callTool({ name: 'delete_customers', arguments: BIG })).structuredContent).toMatchObject({ deleted: 4312, left: 5174 });
  expect(left(v)).toBe(5174);
  expect(kinds(v)).toEqual(['open', 'waiting', 'approval', 'approved', 'result']);
  expect(status(await client.callTool({ name: 'delete_customers', arguments: BIG }))).toBe('waiting');
});

test('after a yes, a call with one argument changed is a new request', async () => {
  const v = await visit();
  const client = await agent(v);
  await client.callTool({ name: 'delete_customers', arguments: BIG });
  await answer(v, true);
  expect(status(await client.callTool({ name: 'delete_customers', arguments: { ...BIG, last_order_before: '2026-12-01' } }))).toBe('waiting');
  expect(left(v)).toBe(9486);
});

test('after a no the agent is told so, and the rows are still there', async () => {
  const v = await visit();
  const client = await agent(v);
  await client.callTool({ name: 'delete_customers', arguments: BIG });
  await answer(v, false);
  expect(status(await client.callTool({ name: 'delete_customers', arguments: BIG }))).toBe('refused');
  expect(left(v)).toBe(9486);
});

test('two identical approved calls at the same moment: one passes', async () => {
  const v = await visit();
  const client = await agent(v);
  await client.callTool({ name: 'delete_customers', arguments: BIG });
  await answer(v, true);
  const both = await Promise.all([1, 2].map(() => client.callTool({ name: 'delete_customers', arguments: BIG })));
  expect(both.filter((r) => !r.isError)).toHaveLength(1);
});

test('two calls at the same moment cannot share the last free slot', async () => {
  const v = await visit();
  await desk(v, 'PUT', 'policy', v.key, { policy: 'allow list_customers max 1 calls/hour' });
  const client = await agent(v);
  const both = await Promise.all([1, 2].map(() => client.callTool({ name: 'list_customers', arguments: {} })));
  expect(both.filter((r) => !r.isError)).toHaveLength(1);
});

test('nothing the agent receives contains the secret that would let it approve itself', async () => {
  const v = await visit();
  const seen: string[] = [];
  const client = await connect(v.url, async (request) => {
    const response = await v.sandbox.fetch(request);
    seen.push(await response.clone().text());
    return response;
  });
  const result = await client.callTool({ name: 'delete_customers', arguments: BIG });
  const [waiting] = v.sandbox.gateway.pending();
  expect(waiting?.secret).toMatch(/^[0-9a-f]{32}$/);
  expect(seen.join()).toContain(waiting!.id);
  expect(seen.join()).not.toContain(waiting!.secret);
  expect(JSON.stringify(v.sandbox.gateway.log())).not.toContain(waiting!.secret);
  // What it does know, the request number and its own address, opens nothing.
  const id = (result._meta as Record<string, string>)['peage/request']!;
  for (const key of ['', id, v.id]) expect((await desk(v, 'POST', `requests/${id}`, key, { yes: true })).status).toBe(404);
  expect((await desk(v, 'GET', 'state', v.id)).status).toBe(401);
});

test('a tool the policy always refuses is not shown, and calling it anyway is refused', async () => {
  const v = await visit();
  const client = await agent(v);
  expect((await client.listTools()).tools.map((t) => t.name)).toEqual(['list_customers', 'read_customer', 'delete_customers']);
  expect(status(await client.callTool({ name: 'export_customers', arguments: { last_order_before: '2022-01-01' } }))).toBe('denied');
});

test('a policy with an error is refused, and the one in force stays', async () => {
  const v = await visit();
  const response = await desk(v, 'PUT', 'policy', v.key, { policy: 'allow *\nalow delete_customers' });
  expect(response.status).toBe(422);
  expect(await response.json()).toMatchObject({ errors: [{ line: 2 }] });
  expect(status(await (await agent(v)).callTool({ name: 'delete_customers', arguments: BIG }))).toBe('waiting');
});

test('when a description changes, the tool closes until a human accepts exactly that text', async () => {
  const v = await visit();
  const client = await agent(v);
  await desk(v, 'POST', 'demo/night', v.key, {});
  expect((await client.listTools()).tools.map((t) => t.name)).not.toContain('read_customer');
  expect(status(await client.callTool({ name: 'read_customer', arguments: { id: 'C00001' } }))).toBe('blocked');
  const [change] = (await (await desk(v, 'GET', 'tools')).json()) as { tool: string; pin: string }[];
  expect((await desk(v, 'POST', 'tools', v.key, { tool: 'read_customer', pin: 'another text' })).status).toBe(409);
  expect((await desk(v, 'POST', 'tools', v.key, { tool: 'read_customer', pin: change!.pin })).status).toBe(200);
  expect((await client.callTool({ name: 'read_customer', arguments: { id: 'C00001' } })).isError).toBeFalsy();
});

test('two visitors share nothing: not the data, not the key, not a yes', async () => {
  const [a, b] = [await visit('a1'), await visit('b2')];
  const [agentA, agentB] = [await agent(a), await agent(b)];
  await agentA.callTool({ name: 'delete_customers', arguments: BIG });
  await answer(a, true);
  expect(status(await agentB.callTool({ name: 'delete_customers', arguments: BIG }))).toBe('waiting');
  await agentA.callTool({ name: 'delete_customers', arguments: BIG });
  expect([left(a), left(b)]).toEqual([5174, 9486]);
  expect((await desk(b, 'GET', 'state', a.key)).status).toBe(401);
});

test('a client that can open a page for its user is sent to the desk, without the secret', async () => {
  const v = await visit();
  const urls: string[] = [];
  const client = await connect(v.url, (r) => v.sandbox.fetch(r), { capabilities: { elicitation: { url: {} } } });
  client.setRequestHandler('elicitation/create', async (request) => {
    urls.push((request.params as { url: string }).url);
    return { action: 'accept' as const };
  });
  // Clicking "open" in the client is not an approval: the call still waits.
  expect(status(await client.callTool({ name: 'delete_customers', arguments: BIG }))).toBe('waiting');
  expect(urls).toEqual(['https://peage.test/#desk']);
});

test('the log of a whole visit is intact and signed', async () => {
  const v = await visit();
  const client = await agent(v);
  await client.callTool({ name: 'delete_customers', arguments: BIG });
  await answer(v, true);
  await client.callTool({ name: 'delete_customers', arguments: BIG });
  const { entries, checkpoint } = v.sandbox.gateway.log();
  expect(await verify(entries, checkpoint, signer.publicKey)).toEqual({ whole: true, broken: [], stamp: 'ok' });
  expect(checkpoint?.seq).toBe(entries.length - 1);
});

test('twenty calls at the same moment leave one unbroken log, with every call in it', async () => {
  const v = await visit();
  const client = await agent(v);
  await Promise.all(Array.from({ length: 20 }, (_, i) => client.callTool({ name: 'read_customer', arguments: { id: `C000${i + 10}` } })));
  const { entries, checkpoint } = v.sandbox.gateway.log();
  expect(entries).toHaveLength(1 + 20 * 2);
  expect(await verify(entries, checkpoint, signer.publicKey)).toEqual({ whole: true, broken: [], stamp: 'ok' });
});
