import { Client as OldClient } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport as OldTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { McpServer as OldServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';
import { SqlStore } from '../src/core/store.ts';
import { TOOLS } from '../src/demo/server.ts';
import { httpUpstream } from '../src/mcp/upstream.ts';
import { metaOf, MODERN, serveMcp, text, type McpServer } from '../src/mcp/wire.ts';
import { answer, BIG, ORIGIN, through, visit } from './helpers.ts';

const LIST = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_customers', arguments: {}, _meta: metaOf({ name: 't', version: '1' }) } };
const GOOD = { 'content-type': 'application/json', 'mcp-protocol-version': MODERN, 'mcp-method': 'tools/call', 'mcp-name': 'list_customers' };

async function post(headers: Record<string, string>, body: unknown = LIST, method = 'POST') {
  const v = await visit();
  const response = await v.sandbox.fetch(new Request(v.url, { method, headers, ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}) }));
  const answered = await response.text();
  return { status: response.status, code: answered ? (JSON.parse(answered) as { error?: { code: number } }).error?.code : undefined, entries: v.sandbox.gateway.log().entries.length, answered };
}
const without = (name: keyof typeof GOOD) => Object.fromEntries(Object.entries(GOOD).filter(([k]) => k !== name));

test('a correct 2026-07-28 request passes', async () => {
  expect(await post(GOOD)).toMatchObject({ status: 200, code: undefined, entries: 3 });
});

test.each([
  ['a header that names another tool', { ...GOOD, 'mcp-name': 'read_customer' }, 400, -32020],
  ['a header that names another method', { ...GOOD, 'mcp-method': 'tools/list' }, 400, -32020],
  ['no Mcp-Name', without('mcp-name'), 400, -32020],
  ['no Mcp-Method', without('mcp-method'), 400, -32020],
  ['no version header, while the body claims one', without('mcp-protocol-version'), 400, -32020],
  ['an old version header, while the body claims the new one', { ...GOOD, 'mcp-protocol-version': '2025-11-25' }, 400, -32020],
  ['a page from another site', { ...GOOD, origin: 'https://evil.example' }, 403, -32600],
  ['a page with an opaque origin', { ...GOOD, origin: 'null' }, 403, -32600],
  ['a form posted by a page', { ...GOOD, 'content-type': 'text/plain' }, 415, -32600],
])('refused before anything is judged: %s', async (_, headers, status, code) => {
  expect(await post(headers)).toMatchObject({ status, code, entries: 1 });
});

test('a page of the gateway itself is accepted', async () => {
  expect((await post({ ...GOOD, origin: ORIGIN })).status).toBe(200);
});

test('a name wrapped in base64 is compared once unwrapped', async () => {
  expect((await post({ ...GOOD, 'mcp-name': `=?base64?${btoa('list_customers')}?=` })).status).toBe(200);
  expect((await post({ ...GOOD, 'mcp-name': `=?base64?${btoa('read_customer')}?=` })).code).toBe(-32020);
});

test('an unknown version is refused with the list of those that are spoken', async () => {
  const v = '2031-01-01';
  const body = structuredClone(LIST);
  body.params._meta['io.modelcontextprotocol/protocolVersion'] = v;
  const { status, code, answered } = await post({ ...GOOD, 'mcp-protocol-version': v }, body);
  expect([status, code]).toEqual([400, -32022]);
  expect(JSON.parse(answered)).toMatchObject({ error: { data: { supported: expect.arrayContaining([MODERN, '2025-11-25']), requested: v } } });
});

test('missing capabilities, broken JSON, a batch, a GET and an unknown method get the answer the specification asks for', async () => {
  const bare = structuredClone(LIST) as { params: { _meta: Record<string, unknown> } };
  delete bare.params._meta['io.modelcontextprotocol/clientCapabilities'];
  expect(await post(GOOD, bare)).toMatchObject({ status: 400, code: -32602 });
  expect(await post(GOOD, '{')).toMatchObject({ status: 400, code: -32700 });
  expect(await post(GOOD, [LIST])).toMatchObject({ status: 400, code: -32600 });
  expect((await post(GOOD, null, 'GET')).status).toBe(405);
  expect(await post({ ...GOOD, 'mcp-method': 'sampling/x' }, { ...LIST, method: 'sampling/x' })).toMatchObject({ status: 404, code: -32601 });
});

test('the official client of the previous generation works too, handshake included', async () => {
  const v = await visit();
  const client = new OldClient({ name: 'old', version: '1' });
  await client.connect(new OldTransport(new URL(v.url), { fetch: through((r) => v.sandbox.fetch(r)) }));
  expect((await client.listTools()).tools).toHaveLength(3);
  expect((await client.callTool({ name: 'delete_customers', arguments: BIG })).isError).toBe(true);
  await answer(v, true);
  expect((await client.callTool({ name: 'delete_customers', arguments: BIG })).structuredContent).toMatchObject({ deleted: 4312 });
});

test('a server that only knows the old handshake and its sessions can stand behind the gateway', async () => {
  const seen: string[] = [];
  const server = new OldServer({ name: 'old', version: '1' });
  server.registerTool('hello', { description: 'Says hello.' }, () => ({ content: [{ type: 'text', text: 'hello from 2025' }] }));
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: () => 'session-1' });
  await server.connect(transport);
  const upstream = httpUpstream('https://old.test/mcp', {
    fetch: (r) => { seen.push(r.headers.get('mcp-session-id') ?? '-'); return transport.handleRequest(r); },
  });
  expect((await upstream.tools()).map((t) => t.name)).toEqual(['hello']);
  expect((await upstream.call('hello', {})).content[0]).toMatchObject({ text: 'hello from 2025' });
  expect(seen.at(-1)).toBe('session-1');
});

test('the token of the client never reaches the server behind; the gateway shows its own', async () => {
  const { Gateway } = await import('../src/gateway/gateway.ts');
  const { MemoryStore } = await import('../src/core/store.ts');
  const received: string[] = [];
  const behind: McpServer = { info: { name: 'b', version: '1' }, origins: [], tools: async () => TOOLS.slice(0, 1), call: async () => text('ok') };
  const gateway = new Gateway({
    scope: 's', store: new MemoryStore(), sign: async () => '', origins: [], desk: '',
    upstream: httpUpstream('https://b.test/mcp', {
      headers: { authorization: 'Bearer of-the-gateway' },
      fetch: async (r) => { received.push(JSON.stringify([...r.headers])); return serveMcp(r, behind); },
    }),
  });
  await gateway.open('allow *');
  const response = await gateway.mcp(new Request('https://g.test/mcp', { method: 'POST', headers: { ...GOOD, authorization: 'Bearer of-the-agent', cookie: 'c=1' }, body: JSON.stringify(LIST) }));
  expect(response.status).toBe(200);
  expect(received.length).toBeGreaterThan(2);
  expect(received.every((h) => h.includes('of-the-gateway'))).toBe(true);
  expect(received.join()).not.toMatch(/of-the-agent|cookie/);
});

test('on SQLite the visit goes the same way', async () => {
  const db = new DatabaseSync(':memory:');
  const v = await visit('sql', new SqlStore((query, ...values) => db.prepare(query).all(...values) as Record<string, unknown>[]));
  const client = new OldClient({ name: 'old', version: '1' });
  await client.connect(new OldTransport(new URL(v.url), { fetch: through((r) => v.sandbox.fetch(r)) }));
  await client.callTool({ name: 'delete_customers', arguments: BIG });
  await answer(v, true);
  expect((await client.callTool({ name: 'delete_customers', arguments: BIG })).structuredContent).toMatchObject({ deleted: 4312, left: 5174 });
  expect(v.sandbox.gateway.log().entries.map((e) => e.seq)).toEqual([0, 1, 2, 3, 4]);
});
