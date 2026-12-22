import type { Tool } from '../core/pins.ts';

/**
 * The server side of MCP over Streamable HTTP, for tools only: the stateless protocol of 2026-07-28,
 * and the `initialize` handshake of the three versions before it, answered without keeping a session.
 * https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http
 */
export const MODERN = '2026-07-28';
export const LEGACY: readonly string[] = ['2025-11-25', '2025-06-18', '2025-03-26'];

const META = 'io.modelcontextprotocol';
export const metaOf = (info: Info, capabilities: Json = {}): Json => ({
  [`${META}/protocolVersion`]: MODERN, [`${META}/clientInfo`]: info, [`${META}/clientCapabilities`]: capabilities,
});

type Json = Record<string, unknown>;
export interface Info { name: string; version: string }
export interface ToolResult { content: { type: string; [field: string]: unknown }[]; isError?: boolean; structuredContent?: unknown; _meta?: Json; [field: string]: unknown }
/** The client can open a page for its user (`canOpenUrl`), and may already have done so for this call (`retried`). */
export interface CallContext { canOpenUrl: boolean; retried: boolean }
export interface AskUser { askUser: { message: string; url: string } }

export class McpError extends Error {
  readonly code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

export interface McpServer {
  info: Info;
  instructions?: string;
  /** Web pages allowed to call this server. A request without an Origin header does not come from a page. */
  origins: readonly string[];
  tools(): Promise<Tool[]>;
  call(name: string, args: Json, context: CallContext): Promise<ToolResult | AskUser>;
}

const MAX_BODY = 64_000;
const HEADERS = { 'cache-control': 'no-store' };
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
export const text = (t: string, isError = false): ToolResult => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError } : {}) });

function failure(status: number, code: number, message: string, id?: unknown, data?: unknown): Response {
  return Response.json({ jsonrpc: '2.0', ...(id === undefined ? {} : { id }), error: { code, message, ...(data ? { data } : {}) } }, { status, headers: HEADERS });
}

/** `Mcp-Name` may carry any text, wrapped as =?base64?...?= when it is not plain ASCII. */
function decodeHeader(value: string | null): string | null {
  const wrapped = value && /^=\?base64\?(.*)\?=$/.exec(value)?.[1];
  if (wrapped === null || wrapped === undefined || wrapped === '') return value;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(wrapped), (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
}

export async function serveMcp(request: Request, server: McpServer): Promise<Response> {
  const origin = request.headers.get('origin');
  if (origin !== null && !server.origins.includes(origin)) return failure(403, -32600, 'this Origin may not call this server');
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST', ...HEADERS } });
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return failure(415, -32600, 'Content-Type must be application/json');

  const body = await request.text();
  if (body.length > MAX_BODY) return failure(413, -32600, 'the message is too long');
  let message: unknown;
  try {
    message = JSON.parse(body);
  } catch {
    return failure(400, -32700, 'the body is not JSON');
  }
  if (!isObject(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') return failure(400, -32600, 'one JSON-RPC request per POST');
  const { id, method } = message;
  if (id === undefined) return new Response(null, { status: 202, headers: HEADERS });
  if (typeof id !== 'string' && typeof id !== 'number') return failure(400, -32600, 'the id must be a string or a number');
  const params = isObject(message.params) ? message.params : {};

  const era = readEra(request.headers, id, method, params);
  if (era instanceof Response) return era;
  try {
    return era === 'modern' ? await modern(server, id, method, params) : await legacy(server, id, method, params);
  } catch (error) {
    if (error instanceof McpError) return failure(200, error.code, error.message, id);
    console.error('mcp request failed', error);
    return failure(200, -32603, 'internal error', id);
  }
}

/**
 * Which protocol is spoken, or why the request is refused. A gateway must not let the headers say one thing
 * and the body another: whatever read the headers on the way would have judged a different call.
 */
function readEra(headers: Headers, id: string | number, method: string, params: Json): 'modern' | 'legacy' | Response {
  const meta = isObject(params._meta) ? params._meta : {};
  const announced = headers.get('mcp-protocol-version');
  const claimed = meta[`${META}/protocolVersion`];
  const mismatch = (name: string) => failure(400, -32020, `Header mismatch: ${name} does not match the body`, id);

  if (announced === null || LEGACY.includes(announced)) return claimed === undefined ? 'legacy' : mismatch('MCP-Protocol-Version');
  if (claimed !== undefined && claimed !== announced) return mismatch('MCP-Protocol-Version');
  if (announced !== MODERN) return failure(400, -32022, 'Unsupported protocol version', id, { supported: [MODERN, ...LEGACY], requested: announced });
  if (claimed === undefined || !isObject(meta[`${META}/clientCapabilities`])) return failure(400, -32602, `params._meta needs ${META}/protocolVersion and ${META}/clientCapabilities`, id);
  if (headers.get('mcp-method') !== method) return mismatch('Mcp-Method');
  if (method === 'tools/call' && decodeHeader(headers.get('mcp-name')) !== params.name) return mismatch('Mcp-Name');
  return 'modern';
}

async function modern(server: McpServer, id: string | number, method: string, params: Json): Promise<Response> {
  const answer = (result: Json) =>
    Response.json({ jsonrpc: '2.0', id, result: { resultType: 'complete', ...result, _meta: { ...(result._meta as Json | undefined), [`${META}/serverInfo`]: server.info } } }, { headers: HEADERS });
  if (method === 'server/discover') {
    return answer({ supportedVersions: [MODERN], capabilities: { tools: {} }, instructions: server.instructions, ttlMs: 60_000, cacheScope: 'private' });
  }
  if (method === 'tools/list') return answer({ tools: await server.tools(), ttlMs: 0, cacheScope: 'private' });
  if (method === 'tools/call') {
    const capabilities = (params._meta as Json)[`${META}/clientCapabilities`] as Json;
    const canOpenUrl = isObject(capabilities.elicitation) && isObject(capabilities.elicitation.url);
    const result = await call(server, params, { canOpenUrl, retried: isObject(params.inputResponses) });
    if (!('askUser' in result)) return answer(result);
    return answer({ resultType: 'input_required', inputRequests: { approval: { method: 'elicitation/create', params: { mode: 'url', ...(result as AskUser).askUser } } } });
  }
  return failure(404, -32601, `Method not found: ${method}`, id);
}

async function legacy(server: McpServer, id: string | number, method: string, params: Json): Promise<Response> {
  const answer = (result: unknown) => Response.json({ jsonrpc: '2.0', id, result }, { headers: HEADERS });
  if (method === 'initialize') {
    const asked = params.protocolVersion;
    const protocolVersion = typeof asked === 'string' && LEGACY.includes(asked) ? asked : LEGACY[0];
    return answer({ protocolVersion, capabilities: { tools: {} }, serverInfo: server.info, instructions: server.instructions });
  }
  if (method === 'ping') return answer({});
  if (method === 'tools/list') return answer({ tools: await server.tools() });
  // Without a session there is no memory of what this client said it can do, so it is asked for nothing.
  if (method === 'tools/call') return answer(await call(server, params, { canOpenUrl: false, retried: false }));
  return failure(200, -32601, `Method not found: ${method}`, id);
}

function call(server: McpServer, params: Json, context: CallContext): Promise<ToolResult | AskUser> {
  const { name, arguments: args = {} } = params;
  if (typeof name !== 'string' || !isObject(args)) throw new McpError(-32602, 'a tool name and an object of arguments are expected');
  return server.call(name, args, context);
}
