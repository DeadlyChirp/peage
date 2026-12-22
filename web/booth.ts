import type { ChangedTool, DeskState, Waiting } from '../src/gateway/desk.ts';
import { metaOf, MODERN, type ToolResult } from '../src/mcp/wire.ts';

/**
 * This visitor's barrier, seen from the page. The page plays two parts, each with its own key: the agent
 * (`call`, only knows the MCP address) and the human (`answer`, `state`, holds the owner's key).
 */
/** Why the barrier runs inside the page: too many opened from this address, the day's quota is used, or no answer. */
export type Refusal = 'visitor' | 'day' | 'down';

export interface Booth {
  /** False on the server. */
  local: Refusal | false;
  url: string;
  link(waiting: Waiting): string;
  call(tool: string, args: Record<string, unknown>): Promise<ToolResult>;
  state(): Promise<DeskState>;
  answer(waiting: Waiting, yes: boolean): Promise<void>;
  setPolicy(policy: string): Promise<{ line: number; message: string }[]>;
  night(): Promise<void>;
  changes(): Promise<ChangedTool[]>;
  accept(change: ChangedTool): Promise<void>;
  publicKey: JsonWebKey;
}

export interface Address { id: string; ownerKey: string; publicKey: JsonWebKey; local: Refusal | false; send: (request: Request) => Promise<Response> }

const TIMEOUT = 8000;
const send = (request: Request) => fetch(new Request(request, { signal: AbortSignal.timeout(TIMEOUT) }));

/** On the server when it has room, otherwise the same code inside the page. */
export async function openBooth(): Promise<Booth> {
  try {
    const opened = await send(new Request(new URL('/api/sandbox', location.href), { method: 'POST' }));
    if (!opened.ok) throw new Error(`no room: ${opened.status}`);
    const { id, ownerKey, full } = (await opened.json()) as { id?: string; ownerKey?: string; full?: 'visitor' | 'day' };
    if (!id || !ownerKey) return openLocalBooth(full ?? 'down');
    const key = await send(new Request(new URL('/api/key', location.href)));
    if (!key.ok) throw new Error(`no key: ${key.status}`);
    return at({ id, ownerKey, publicKey: (await key.json()) as JsonWebKey, local: false, send });
  } catch {
    return openLocalBooth('down');
  }
}

export const openLocalBooth = async (why: Refusal): Promise<Booth> => at(await (await import('./local.ts')).openLocal(why));

function at({ id, ownerKey, publicKey, local, send }: Address): Booth {
  const url = new URL(`/mcp/${id}`, location.href).href;
  let requests = 0;

  async function desk<T>(method: string, path: string, body?: unknown, key = ownerKey): Promise<T> {
    const response = await send(new Request(new URL(`/api/s/${id}/${path}`, location.href), {
      method, headers: { authorization: `Bearer ${key}` }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }));
    if (!response.ok && response.status !== 422) throw new Error(`${path}: ${response.status}`);
    return (response.status === 204 ? undefined : await response.json()) as T;
  }

  return {
    local, url, publicKey,
    // After the #, so it reaches no server and no log on the way.
    link: (w) => new URL(`/ok.html#${id}.${w.id}.${w.secret}`, location.href).href,
    async call(tool, args) {
      const response = await send(new Request(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': MODERN, 'mcp-method': 'tools/call', 'mcp-name': tool },
        body: JSON.stringify({ jsonrpc: '2.0', id: ++requests, method: 'tools/call', params: { name: tool, arguments: args, _meta: metaOf({ name: 'peage-page', version: '1' }) } }),
      }));
      const { result, error } = (await response.json()) as { result?: ToolResult; error?: { message: string } };
      if (!result) throw new Error(error?.message ?? `mcp: ${response.status}`);
      return result;
    },
    state: () => desk('GET', 'state'),
    answer: (w, yes) => desk('POST', `requests/${w.id}`, { yes }, w.secret),
    setPolicy: async (policy) => (await desk<{ errors?: { line: number; message: string }[] }>('PUT', 'policy', { policy })).errors ?? [],
    night: () => desk('POST', 'demo/night', {}),
    changes: () => desk('GET', 'tools'),
    accept: ({ tool, pin }) => desk('POST', 'tools', { tool, pin }),
  };
}
