import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { sameSecret } from '../src/core/approval.ts';
import { newSigner, openSigner } from '../src/core/audit.ts';
import { SqlStore } from '../src/core/store.ts';
import { serveDesk } from '../src/gateway/desk.ts';
import { Gateway } from '../src/gateway/gateway.ts';
import { httpUpstream } from '../src/mcp/upstream.ts';

export interface Settings {
  upstream: string;
  upstreamToken?: string;
  /** What an agent shows to call tools. */
  agentToken: string;
  /** What a human shows to see the desk. Never give it to the agent. */
  ownerToken: string;
  policy: string;
  database: string;
  publicUrl: string;
  /** Receives `{ text, link }` when a call starts to wait: a chat webhook, a mail relay. */
  notifyUrl?: string;
  /** Folder of the built page, for the approval link. */
  pages?: string;
}

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const SAFE = {
  'content-security-policy': "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
};

/** One gateway in front of one server, on Node and SQLite. */
export async function createApp(settings: Settings): Promise<{ handle: (request: Request) => Promise<Response>; gateway: Gateway }> {
  const { agentToken, ownerToken, publicUrl, notifyUrl, pages } = settings;
  if (agentToken.length < 24 || ownerToken.length < 24 || agentToken === ownerToken) throw new Error('PEAGE_AGENT_TOKEN and PEAGE_OWNER_TOKEN must differ and have at least 24 characters');
  const db = new DatabaseSync(settings.database);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL'); // one wait for the disk per write instead of three, and a power cut still loses nothing that was answered
  const store = new SqlStore((query, ...values) => db.prepare(query).all(...values) as Record<string, unknown>[]);

  const known = store.get<JsonWebKey>('key');
  const signer = known ? await openSigner(known) : await newSigner();
  if (!known) store.put('key', signer.privateKey);

  const gateway = new Gateway({
    scope: 'main', store, sign: signer.sign, origins: [new URL(publicUrl).origin], desk: `${publicUrl}/ok.html`, maxEntries: 100_000,
    upstream: httpUpstream(settings.upstream, { fetch, headers: settings.upstreamToken ? { authorization: `Bearer ${settings.upstreamToken}` } : {} }),
    notify: ({ id, secret, tool }) => {
      const link = `${publicUrl}/ok.html#main.${id}.${secret}`;
      if (!notifyUrl) return console.log(`${tool} is waiting for a human: ${link}`);
      fetch(notifyUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: `${tool} is waiting for a human`, link }) })
        .catch((error: unknown) => console.error('the notification did not leave', error));
    },
  });
  await gateway.open(settings.policy);

  async function handle(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === '/health') return new Response('ok');
    if (pathname === '/mcp') {
      const token = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
      return sameSecret(agentToken, token) ? gateway.mcp(request) : new Response(null, { status: 401, headers: { 'www-authenticate': 'Bearer' } });
    }
    if (pathname === '/api/key') return Response.json(signer.publicKey);
    if (pathname.startsWith('/api/s/main/')) return serveDesk(request, pathname.slice('/api/s/main/'.length), gateway, ownerToken);
    if (pages && request.method === 'GET' && (pathname === '/ok.html' || /^\/(assets|fonts)\//.test(pathname))) {
      const body = await readFile(join(pages, normalize(pathname))).catch(() => null);
      if (body) return new Response(new Uint8Array(body), { headers: { 'content-type': TYPES[extname(pathname)] ?? 'application/octet-stream', ...SAFE } });
    }
    return new Response('not found', { status: 404 });
  }
  return { handle, gateway };
}
