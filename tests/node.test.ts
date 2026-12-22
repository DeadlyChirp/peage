import { afterEach, expect, test } from 'vitest';
import type { Server } from 'node:http';
import { createApp } from '../node/app.ts';
import { listen } from '../node/http.ts';
import { MemoryStore } from '../src/core/store.ts';
import { CustomerFile } from '../src/demo/customers.ts';
import { DEFAULT_POLICY } from '../src/demo/policy.ts';
import { customerServer } from '../src/demo/server.ts';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { BIG } from './helpers.ts';

const AGENT = 'agent-token-agent-token-1';
const OWNER = 'owner-token-owner-token-1';
const servers: Server[] = [];
afterEach(() => { for (const s of servers.splice(0)) s.close(); });
const serve = async (handle: (r: Request) => Promise<Response>) => {
  const { server, port } = await listen(handle, 0, '127.0.0.1');
  servers.push(server);
  return `http://127.0.0.1:${port}`;
};

test('over real sockets: agent, gateway, server behind, and the link that reaches the human by another way', async () => {
  const store = new MemoryStore();
  new CustomerFile(store).fill();
  const upstream = await serve(customerServer(store));
  const links: string[] = [];
  const hook = await serve(async (r) => { links.push(((await r.json()) as { link: string }).link); return new Response(null, { status: 204 }); });
  const { handle } = await createApp({ upstream: `${upstream}/mcp`, agentToken: AGENT, ownerToken: OWNER, policy: DEFAULT_POLICY, database: ':memory:', publicUrl: 'https://peage.test', notifyUrl: hook });
  const url = await serve(handle);

  expect((await fetch(`${url}/mcp`, { method: 'POST', body: '{}' })).status).toBe(401);
  expect((await fetch(`${url}/api/s/main/state`, { headers: { authorization: `Bearer ${AGENT}` } })).status).toBe(401);

  const client = new Client({ name: 't', version: '1' }, { versionNegotiation: { mode: 'auto' } });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`), { requestInit: { headers: { authorization: `Bearer ${AGENT}` } } }));
  expect((await client.callTool({ name: 'delete_customers', arguments: BIG })).isError).toBe(true);
  await expect.poll(() => links.length).toBe(1);
  const [, id, secret] = new URL(links[0]!).hash.slice(1).split('.');
  expect((await fetch(`${url}/api/s/main/requests/${id}`, { method: 'POST', headers: { authorization: `Bearer ${secret}` }, body: '{"yes":true}' })).status).toBe(200);
  expect((await client.callTool({ name: 'delete_customers', arguments: BIG })).structuredContent).toMatchObject({ deleted: 4312 });
  await client.close();
});

test('it does not start with a weak token, or the same one for the agent and the human', async () => {
  const settings = { upstream: 'http://127.0.0.1:1/mcp', policy: '', database: ':memory:', publicUrl: 'https://p.test' };
  await expect(createApp({ ...settings, agentToken: 'short', ownerToken: OWNER })).rejects.toThrow('24');
  await expect(createApp({ ...settings, agentToken: OWNER, ownerToken: OWNER })).rejects.toThrow('differ');
});
