import { readFileSync } from 'node:fs';
import { createApp } from './app.ts';
import { listen } from './http.ts';

const need = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is missing, see README`);
  return value;
};
const { env } = process;
const port = Number(env.PORT ?? 8840);

const { handle } = await createApp({
  upstream: need('PEAGE_UPSTREAM'),
  agentToken: need('PEAGE_AGENT_TOKEN'),
  ownerToken: need('PEAGE_OWNER_TOKEN'),
  policy: readFileSync(env.PEAGE_POLICY ?? 'node/policy.txt', 'utf8'),
  database: env.PEAGE_DB ?? 'peage.db',
  publicUrl: env.PEAGE_PUBLIC_URL ?? `http://localhost:${port}`,
  pages: env.PEAGE_PAGES ?? 'dist',
  ...(env.PEAGE_UPSTREAM_TOKEN ? { upstreamToken: env.PEAGE_UPSTREAM_TOKEN } : {}),
  ...(env.PEAGE_NOTIFY_URL ? { notifyUrl: env.PEAGE_NOTIFY_URL } : {}),
});
const { server } = await listen(handle, port, env.HOST ?? '127.0.0.1');
console.log(`peage on ${env.HOST ?? '127.0.0.1'}:${port}, in front of ${env.PEAGE_UPSTREAM}`);
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => server.close(() => process.exit(0)));
