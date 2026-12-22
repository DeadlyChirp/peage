import { DurableObject } from 'cloudflare:workers';
import { newSigner, openSigner, type Signer } from '../src/core/audit.ts';
import { sha256 } from '../src/core/canonical.ts';
import { SqlStore, type Sql } from '../src/core/store.ts';
import { Sandbox } from '../src/demo/sandbox.ts';
import { randomId } from '../src/gateway/gateway.ts';
import { Admission } from './admission.ts';

interface Env {
  ASSETS: Fetcher;
  SANDBOX: DurableObjectNamespace<SandboxObject>;
  BOOTH: DurableObjectNamespace<BoothObject>;
  PER_IP: RateLimit;
  SANDBOXES_PER_DAY: number;
  SANDBOXES_PER_VISITOR_HOUR: number;
}

const LIFETIME_MS = 3_600_000;
const sqlOf = (storage: DurableObjectStorage): Sql => (query, ...values) => storage.sql.exec(query, ...values).toArray();
const booth = (env: Env) => env.BOOTH.get(env.BOOTH.idFromName('site'));

/** One visitor: the gateway, its log and the fictional customer file. Deleted by an alarm after an hour. */
export class SandboxObject extends DurableObject<Env> {
  #sandbox: Sandbox | null = null;

  #open(id: string, origin: string): Sandbox {
    return (this.#sandbox ??= new Sandbox({ id, origin, store: new SqlStore(sqlOf(this.ctx.storage)), sign: async (text) => await booth(this.env).sign(text) }));
  }

  async start(id: string, origin: string, ownerKey: string): Promise<number> {
    const end = Date.now() + LIFETIME_MS;
    await this.ctx.storage.setAlarm(end);
    await this.#open(id, origin).open(ownerKey);
    return end;
  }

  override async fetch(request: Request): Promise<Response> {
    // An address nobody was given: answer without creating a table, so guessing costs no written row.
    if ((await this.ctx.storage.getAlarm()) === null) return expired();
    const url = new URL(request.url);
    return this.#open(sandboxId(url.pathname) ?? '', url.origin).fetch(request);
  }

  override async alarm(): Promise<void> {
    this.#sandbox = null;
    await this.ctx.storage.deleteAll();
  }
}

/** One for the site: counts sandboxes and holds the key that signs the logs, out of reach of the sandboxes. */
export class BoothObject extends DurableObject<Env> {
  readonly #store = new SqlStore(sqlOf(this.ctx.storage));
  #signer: Promise<Signer> | null = null;

  #key(): Promise<Signer> {
    return (this.#signer ??= (async () => {
      const known = this.#store.get<JsonWebKey>('key');
      if (known) return openSigner(known);
      const fresh = await newSigner();
      this.#store.put('key', fresh.privateKey);
      return fresh;
    })());
  }

  /** The counter keeps no address: a fingerprint made with a random value that is thrown away the next day. */
  async admit(address: string): Promise<'ok' | 'visitor' | 'day'> {
    const date = new Date().toISOString().slice(0, 10);
    let salt = this.#store.get<{ date: string; value: string }>('salt');
    if (salt?.date !== date) this.#store.put('salt', (salt = { date, value: randomId() }));
    const visitor = (await sha256(`${salt.value} ${address}`)).slice(0, 16);
    return new Admission(this.#store, { perDay: this.env.SANDBOXES_PER_DAY, perVisitor: this.env.SANDBOXES_PER_VISITOR_HOUR }).admit(visitor, Date.now());
  }
  async sign(text: string): Promise<string> {
    return (await this.#key()).sign(text);
  }
  async publicKey(): Promise<JsonWebKey> {
    return (await this.#key()).publicKey;
  }
}

const reply = (status: number, body: unknown, cache = 'no-store') => Response.json(body, { status, headers: { 'cache-control': cache } });
const expired = () => reply(404, { error: 'This sandbox does not exist or has expired.' });
const sandboxId = (path: string) => /^\/(?:mcp|api\/s)\/([0-9a-f]{32})(?:\/|$)/.exec(path)?.[1];

export default {
  async fetch(request, env) {
    const { pathname, origin } = new URL(request.url);
    const ip = request.headers.get('cf-connecting-ip') ?? 'local';
    if (!(await env.PER_IP.limit({ key: ip })).success) return reply(429, { error: 'Too many requests, wait a minute.' });

    if (pathname === '/api/key' && request.method === 'GET') return reply(200, await booth(env).publicKey(), 'public, max-age=3600');
    if (pathname === '/api/sandbox' && request.method === 'POST') {
      if (request.headers.get('sec-fetch-site') === 'cross-site') return reply(403, { error: 'origin' });
      const admitted = await booth(env).admit(ip);
      if (admitted !== 'ok') return reply(200, { full: admitted }); // an expected answer, not an error: the page then runs the same code itself
      const [id, ownerKey] = [randomId(), randomId()];
      const expiresAt = await env.SANDBOX.get(env.SANDBOX.idFromName(id)).start(id, origin, ownerKey);
      return reply(201, { id, ownerKey, expiresAt });
    }
    const id = sandboxId(pathname);
    if (id) return env.SANDBOX.get(env.SANDBOX.idFromName(id)).fetch(request);
    if (pathname.startsWith('/api/') || pathname.startsWith('/mcp')) return expired();
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
