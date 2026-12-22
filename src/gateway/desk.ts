import { sameSecret } from '../core/approval.ts';
import { pinOf } from '../core/pins.ts';
import type { Gateway, PinChange } from './gateway.ts';

/** The human side of the gateway. Two keys: the owner's opens everything, the secret of a link answers one request. */
export interface Waiting { id: string; secret: string; tool: string; args: unknown; expiresAt: number }
export interface DeskState { policy: string; pending: Waiting[]; log: ReturnType<Gateway['log']> }
export type ChangedTool = PinChange & { pin: string };

const reply = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const MAX_BODY = 8_000;

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  const body = await request.text();
  if (body.length > MAX_BODY) return null;
  try {
    const value: unknown = JSON.parse(body);
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** `path` is what follows the address of the desk: `state`, `policy`, `tools`, `requests/<id>`. */
export async function serveDesk(request: Request, path: string, gateway: Gateway, ownerKey: string): Promise<Response> {
  const key = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
  if (path.startsWith('requests/')) return serveRequest(request, path.slice('requests/'.length), key, gateway);

  if (!sameSecret(ownerKey, key)) return reply(401, { error: 'key' });
  const route = `${request.method} ${path}`;
  if (route === 'GET state') {
    const pending = gateway.pending().map(({ id, secret, tool, args, expiresAt }) => ({ id, secret, tool, args, expiresAt }));
    return reply(200, { policy: gateway.policyText(), pending, log: gateway.log() } satisfies DeskState);
  }
  if (route === 'GET tools') {
    return reply(200, await Promise.all((await gateway.changes()).map(async (c): Promise<ChangedTool> => ({ ...c, pin: await pinOf(c.now) }))));
  }
  const body = await readBody(request);
  if (!body) return reply(400, { error: 'JSON expected' });
  if (route === 'PUT policy') {
    if (typeof body.policy !== 'string') return reply(400, { error: 'policy must be text' });
    const errors = await gateway.setPolicy(body.policy);
    return errors.length > 0 ? reply(422, { errors }) : reply(200, { ok: true });
  }
  if (route === 'POST tools') {
    const done = await gateway.acceptTool(String(body.tool), String(body.pin));
    return done ? reply(200, { ok: true }) : reply(409, { error: 'changed' });
  }
  return reply(404, { error: 'unknown' });
}

async function serveRequest(request: Request, id: string, key: string, gateway: Gateway): Promise<Response> {
  if (request.method === 'GET') {
    const waiting = gateway.pending().find((a) => a.id === id);
    if (!waiting || !sameSecret(waiting.secret, key)) return reply(404, { error: 'unknown' });
    return reply(200, { tool: waiting.tool, args: waiting.args, expiresAt: waiting.expiresAt });
  }
  const body = await readBody(request);
  if (request.method !== 'POST' || typeof body?.yes !== 'boolean') return reply(400, { error: 'yes must be true or false' });
  const decision = await gateway.decide(id, key, body.yes);
  return decision === 'ok' ? reply(200, { ok: true }) : reply({ forbidden: 404, answered: 409, expired: 410 }[decision], { error: decision });
}
