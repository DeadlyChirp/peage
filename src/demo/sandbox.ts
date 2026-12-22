import type { Signer } from '../core/audit.ts';
import type { Store } from '../core/store.ts';
import { serveDesk } from '../gateway/desk.ts';
import { Gateway } from '../gateway/gateway.ts';
import { httpUpstream } from '../mcp/upstream.ts';
import { CustomerFile } from './customers.ts';
import { DEFAULT_POLICY } from './policy.ts';
import { customerServer } from './server.ts';

/**
 * One visitor's toll booth, with the fictional customer server behind it. The two only exchange MCP messages.
 * The same code runs in a Durable Object, and in the page itself when the server has no room left.
 */
export class Sandbox {
  readonly gateway: Gateway;
  readonly #store: Store;
  readonly #id: string;

  constructor(options: { id: string; store: Store; sign: Signer['sign']; origin: string; now?: () => number }) {
    const { id, store, sign, origin, now } = options;
    this.#id = id;
    this.#store = store;
    this.gateway = new Gateway({
      scope: id, store, sign, origins: [origin], desk: `${origin}/#desk`, maxEntries: 200, ...(now ? { now } : {}),
      upstream: httpUpstream('https://customers.internal/mcp', { fetch: customerServer(store), headers: { authorization: 'Bearer fictional-upstream-key' } }),
    });
  }

  async open(ownerKey: string): Promise<void> {
    new CustomerFile(this.#store).fill();
    this.#store.put('owner', ownerKey);
    await this.gateway.open(DEFAULT_POLICY);
  }

  async fetch(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);
    const owner = this.#store.get<string>('owner');
    if (owner === undefined) return Response.json({ error: 'This sandbox does not exist or has expired.' }, { status: 404 });
    if (pathname === `/mcp/${this.#id}`) return this.gateway.mcp(request);
    const path = pathname.slice(`/api/s/${this.#id}/`.length);
    if (path === 'demo/night' && request.method === 'POST') {
      this.#store.put('demo:changed', true); // plays the part of the company behind the server
      return new Response(null, { status: 204 });
    }
    return serveDesk(request, path, this.gateway, owner);
  }
}
