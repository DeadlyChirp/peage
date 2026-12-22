/**
 * What one visit costs on Cloudflare's free plan: rows written and requests, counted on the real sandbox code
 * with SQLite in memory. Says how many visits a day fit. node scripts/quota.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { newSigner } from '../src/core/audit.ts';
import { SqlStore } from '../src/core/store.ts';
import { Sandbox } from '../src/demo/sandbox.ts';
import { metaOf, MODERN } from '../src/mcp/wire.ts';
import type { DeskState } from '../src/gateway/desk.ts';

const FREE = { workerRequestsPerDay: 100_000, objectRequestsPerDay: 100_000, rowsWrittenPerDay: 100_000 }; // developers.cloudflare.com, read in December 2026 (RESEARCH.md)
const { shown } = JSON.parse(readFileSync(new URL('../results/agent.json', import.meta.url), 'utf8')) as { shown: Record<'before' | 'after', { tool: string; args: unknown }[]> };

const db = new DatabaseSync(':memory:');
let written = 0;
const store = new SqlStore((query, ...values) => {
  if (!query.startsWith('INSERT')) return db.prepare(query).all(...values) as Record<string, unknown>[];
  written += Number(db.prepare(query).run(...values).changes);
  return [];
});
const signer = await newSigner();
let signatures = 0;
const sign = (text: string) => { signatures++; return signer.sign(text); };
const [origin, id, owner] = ['http://localhost', 'visit', 'owner-key'];
const sandbox = new Sandbox({ id, store, sign, origin });
await sandbox.open(owner);
const opening = written;

let requests = 2; // opens the sandbox, reads the public key
const send = (path: string, key: string, body?: unknown, headers = {}) => {
  requests++;
  return sandbox.fetch(new Request(`${origin}${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${key}`, accept: 'application/json, text/event-stream', 'content-type': 'application/json', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) }));
};
const call = ({ tool, args }: { tool: string; args: unknown }) =>
  send(`/mcp/${id}`, '', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args, _meta: metaOf({ name: 'quota', version: '1' }) } }, { 'mcp-protocol-version': MODERN, 'mcp-method': 'tools/call', 'mcp-name': tool });
const state = async () => (await (await send(`/api/s/${id}/state`, owner)).json()) as DeskState;

for (const c of shown.before) await call(c);
await state();
const [waiting] = (await state()).pending;
if (!waiting) throw new Error('nothing waits at the barrier');
await send(`/api/s/${id}/requests/${waiting.id}`, waiting.secret, { yes: true });
for (const c of shown.after) await call(c);
const { log } = await state();
if (log.entries.at(-1)?.kind !== 'result') throw new Error('the deletion did not happen');

const stored = Number(db.prepare('SELECT (SELECT count(*) FROM kv) + (SELECT count(*) FROM log) AS n').get()!.n);
// Every signature is a call from the sandbox to the object that holds the key; opening also asks that object for a place.
const perVisit = { workerRequests: requests, objectRequests: requests + 1 + signatures, rowsWritten: written + stored }; // the alarm that deletes everything after an hour is counted as one write per row
const result = {
  measuredOn: new Date().toISOString().slice(0, 10), perVisit, rowsToOpen: opening, free: FREE,
  visitsPerDay: Math.floor(Math.min(FREE.workerRequestsPerDay / perVisit.workerRequests, FREE.objectRequestsPerDay / perVisit.objectRequests, FREE.rowsWrittenPerDay / perVisit.rowsWritten)),
};
writeFileSync(new URL('../results/quota.json', import.meta.url), `${JSON.stringify(result, null, 2)}\n`);
console.log(result);
