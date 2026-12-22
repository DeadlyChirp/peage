/**
 * What the gateway costs: the same call directly and through it, over HTTP on this machine, one after the other.
 *   node scripts/bench.ts [calls]
 */
import { writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../node/app.ts';
import { listen } from '../node/http.ts';
import { judge, parsePolicy } from '../src/core/policy.ts';
import { DEFAULT_POLICY } from '../src/demo/policy.ts';
import { httpUpstream } from '../src/mcp/upstream.ts';
import { serveMcp, text } from '../src/mcp/wire.ts';

const calls = Number(process.argv[2] ?? 1000);
const [agentToken, ownerToken] = ['bench-agent-token-000000000', 'bench-owner-token-000000000'];
const tool = { name: 'hello', description: 'Says hello.', inputSchema: { type: 'object' } };
const behind = await listen((r) => serveMcp(r, { info: { name: 'b', version: '1' }, origins: [], tools: async () => [tool], call: async () => text('hello') }), 0, '127.0.0.1');
const { handle } = await createApp({ upstream: `http://127.0.0.1:${behind.port}/mcp`, agentToken, ownerToken, policy: 'allow hello max 1000000 calls/day', database: join(tmpdir(), `peage-bench-${process.pid}.db`), publicUrl: 'http://localhost' });
const front = await listen(handle, 0, '127.0.0.1');

const direct = httpUpstream(`http://127.0.0.1:${behind.port}/mcp`, { fetch });
const through = httpUpstream(`http://127.0.0.1:${front.port}/mcp`, { fetch, headers: { authorization: `Bearer ${agentToken}` } });
const times: Record<'direct' | 'through', number[]> = { direct: [], through: [] };
for (let i = -100; i < calls; i++) { // the first hundred only warm up, and the two are mixed so that a busy machine slows both
  for (const [name, target] of [['direct', direct], ['through', through]] as const) {
    const start = performance.now();
    const answer = await target.call('hello', {});
    if (answer.isError) throw new Error(JSON.stringify(answer));
    if (i >= 0) times[name].push(performance.now() - start);
  }
}
const at = (list: number[], p: number) => Math.round(list.toSorted((a, b) => a - b)[Math.floor(list.length * p)]! * 100) / 100;
const summary = (list: number[]) => ({ p50: at(list, 0.5), p95: at(list, 0.95) });

const parsed = parsePolicy(DEFAULT_POLICY);
if (!parsed.ok) throw new Error('policy');
const args = { last_order_before: '2021-12-31', expected_rows: 4312 };
const started = performance.now();
let judged = 0;
while (performance.now() - started < 1000) for (let i = 0; i < 1000; i++, judged++) judge(parsed.policy, 'delete_customers', args, () => 0);
const decisionsPerSecond = Math.round(judged / ((performance.now() - started) / 1000));

const result = { measuredOn: new Date().toISOString().slice(0, 10), machine: cpus()[0]?.model.trim(), node: process.version, calls, direct: summary(times.direct), throughGateway: summary(times.through), decisionsPerSecond };
writeFileSync(new URL('../results/bench.json', import.meta.url), `${JSON.stringify(result, null, 2)}\n`);
console.log(result);
behind.server.close();
front.server.close();
process.exit(0);
