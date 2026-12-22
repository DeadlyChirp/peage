import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { newSigner } from '../src/core/audit.ts';
import { MemoryStore, type Store } from '../src/core/store.ts';
import { Sandbox } from '../src/demo/sandbox.ts';

export const ORIGIN = 'https://peage.test';
export const signer = await newSigner();
export const BIG = { last_order_before: '2022-01-01', expected_rows: 4312 };

export interface Visit { id: string; key: string; sandbox: Sandbox; store: Store; clock: { now: number }; url: string }

export async function visit(id = 'a1', store: Store = new MemoryStore()): Promise<Visit> {
  const clock = { now: Date.parse('2026-12-22T10:00:00Z') };
  const sandbox = new Sandbox({ id, store, sign: signer.sign, origin: ORIGIN, now: () => clock.now });
  await sandbox.open(`owner-${id}`);
  return { id, key: `owner-${id}`, sandbox, store, clock, url: `${ORIGIN}/mcp/${id}` };
}

export const through = (handle: (request: Request) => Promise<Response>) => (input: string | URL | Request, init?: RequestInit) => handle(new Request(input, init));

/** The official client, speaking 2026-07-28. */
export async function connect(url: string, handle: (request: Request) => Promise<Response>, options: ConstructorParameters<typeof Client>[1] = {}) {
  const client = new Client({ name: 'test', version: '1' }, { versionNegotiation: { mode: { pin: '2026-07-28' } }, ...options });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { fetch: through(handle) }));
  return client;
}

export const desk = (v: Visit, method: string, path: string, key = v.key, body?: unknown) =>
  v.sandbox.fetch(new Request(`${ORIGIN}/api/s/${v.id}/${path}`, {
    method, headers: { authorization: `Bearer ${key}` }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }));

/** What a human does: open the desk, find the waiting call, answer it. */
export async function answer(v: Visit, yes: boolean): Promise<void> {
  const { pending } = (await (await desk(v, 'GET', 'state')).json()) as { pending: { id: string; secret: string }[] };
  const [first] = pending;
  if (!first) throw new Error('nothing is waiting');
  const response = await desk(v, 'POST', `requests/${first.id}`, first.secret, { yes });
  if (!response.ok) throw new Error(`answer refused: ${response.status}`);
}
