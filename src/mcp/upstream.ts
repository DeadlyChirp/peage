import type { Tool } from '../core/pins.ts';
import { LEGACY, McpError, metaOf, MODERN, type Info, type ToolResult } from './wire.ts';

/** The server behind the gateway. */
export interface Upstream {
  tools(): Promise<Tool[]>;
  call(name: string, args: Record<string, unknown>): Promise<ToolResult>;
}

export type Fetch = (request: Request) => Promise<Response>;
export interface UpstreamOptions {
  fetch: Fetch;
  /** The gateway's own credentials for this server. What the agent sent to the gateway never gets here. */
  headers?: Record<string, string>;
  timeoutMs?: number;
}

type Json = Record<string, unknown>;
interface Reply { status: number; session: string | null; result?: Json; error?: { code: number; message: string } }

const ME: Info = { name: 'peage', version: '0.1.0' };
const MODERN_ERRORS = [-32020, -32021, -32022];

/** Speaks 2026-07-28, and falls back to the older handshake when the server does not know it. */
export function httpUpstream(url: string, { fetch, headers = {}, timeoutMs = 30_000 }: UpstreamOptions): Upstream {
  let id = 0;
  let era: Promise<{ version: string; session: string | null }> | null = null;

  async function post(method: string, params: Json | undefined, extra: Record<string, string>, notify = false): Promise<Reply> {
    const wanted = ++id;
    const response = await fetch(new Request(url, {
      method: 'POST',
      redirect: 'manual', // a redirect would carry the credentials somewhere else
      signal: AbortSignal.timeout(timeoutMs),
      headers: { ...headers, 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...extra },
      body: JSON.stringify({ jsonrpc: '2.0', ...(notify ? {} : { id: wanted }), method, params }),
    }));
    const message = notify ? null : lastMessage(await response.text(), wanted);
    return { status: response.status, session: response.headers.get('mcp-session-id'), result: message?.result as Json, error: message?.error as Reply['error'] };
  }

  const modern = (method: string, params: Json) =>
    post(method, { ...params, _meta: metaOf(ME) }, {
      'mcp-protocol-version': MODERN, 'mcp-method': method, ...(typeof params.name === 'string' ? { 'mcp-name': encodeHeader(params.name) } : {}),
    });

  async function detect() {
    const found = await modern('server/discover', {});
    if (found.result || (found.error && MODERN_ERRORS.includes(found.error.code))) return { version: MODERN, session: null };
    const hello = await post('initialize', { protocolVersion: LEGACY[0], capabilities: {}, clientInfo: ME }, {});
    if (!hello.result) throw new McpError(-32603, `the server behind the gateway answered ${hello.status}`);
    const version = String(hello.result.protocolVersion);
    await post('notifications/initialized', undefined, legacyHeaders(version, hello.session), true);
    return { version, session: hello.session };
  }

  async function ask(method: string, params: Json): Promise<Json> {
    era ??= detect();
    const known = await era.catch((error: unknown) => {
      era = null;
      throw error;
    });
    const reply = known.version === MODERN ? await modern(method, params) : await post(method, params, legacyHeaders(known.version, known.session));
    if (reply.status === 404 && known.session) era = null; // the old session has ended, the next call opens a new one
    if (reply.error) throw new McpError(reply.error.code, reply.error.message);
    if (!reply.result) throw new McpError(-32603, `the server behind the gateway answered ${reply.status}`);
    return reply.result;
  }

  return {
    async tools() {
      const tools: Tool[] = [];
      let cursor: unknown;
      do {
        const page = await ask('tools/list', cursor === undefined ? {} : { cursor });
        tools.push(...(page.tools as Tool[]));
        cursor = page.nextCursor;
      } while (cursor !== undefined && tools.length < 1000);
      return tools;
    },
    call: async (name, args) => (await ask('tools/call', { name, arguments: args })) as ToolResult,
  };
}

const legacyHeaders = (version: string, session: string | null): Record<string, string> => ({
  'mcp-protocol-version': version, ...(session ? { 'mcp-session-id': session } : {}),
});

const encodeHeader = (value: string): string =>
  /^[\x21-\x7e]([\x20-\x7e]*[\x21-\x7e])?$/.test(value) && !value.startsWith('=?base64?')
    ? value
    : `=?base64?${btoa(String.fromCharCode(...new TextEncoder().encode(value)))}?=`;

/** The response to our request, from a JSON body or from the end of an event stream. Progress messages are dropped. */
function lastMessage(body: string, id: number): Json | null {
  const texts = body.trimStart().startsWith('{')
    ? [body]
    : body.split(/\r?\n\r?\n/).map((event) => event.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('\n'));
  for (const t of texts.reverse()) {
    try {
      const message = JSON.parse(t) as Json;
      if (message.id === id || (message.error && message.id === undefined)) return message;
    } catch { /* an empty event, or an error page from something that is not an MCP server */ }
  }
  return null;
}
