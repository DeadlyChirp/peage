import { Approvals, hashCall, type Approval, type Decision } from '../core/approval.ts';
import { checkpoint, nextEntry, type Checkpoint, type Entry, type Signer } from '../core/audit.ts';
import { Budget } from '../core/budget.ts';
import { sha256 } from '../core/canonical.ts';
import { pinOf, type Tool } from '../core/pins.ts';
import { canPass, judge, parsePolicy, type Policy, type PolicyError } from '../core/policy.ts';
import { redact } from '../core/redact.ts';
import type { Store } from '../core/store.ts';
import type { Upstream } from '../mcp/upstream.ts';
import { McpError, serveMcp, text, type AskUser, type CallContext, type ToolResult } from '../mcp/wire.ts';

export interface GatewaySettings {
  /** Tells two gateways apart: a yes given in one is worth nothing in the other. */
  scope: string;
  store: Store;
  upstream: Upstream;
  sign: Signer['sign'];
  origins: readonly string[];
  /** The page where a human answers. The agent may know this address: without the owner's key it opens nothing. */
  desk: string;
  /** Called when a call starts to wait. A deployment sends the link to the human here, never through the agent. */
  notify?: (approval: Approval) => void;
  now?: () => number;
  random?: () => string;
  /** Once the log is this long, every call is refused: a call that cannot be written down does not leave. */
  maxEntries?: number;
}

export interface PinChange { tool: string; pinned: Tool | null; now: Tool }

/** 128 random bits, as an identifier or as a secret. */
export const randomId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

type Lane = { open: true } | { open: false; answer: ToolResult | AskUser };
const closed = (status: string, message: string, more: Record<string, unknown> = {}): Lane => ({
  open: false, answer: { ...text(`Péage: ${message}`, true), _meta: { 'peage/status': status, ...more } },
});

export class Gateway {
  readonly #s: Required<Omit<GatewaySettings, 'notify'>> & Pick<GatewaySettings, 'notify'>;
  readonly #budget: Budget;
  readonly #approvals: Approvals;
  #turn: Promise<unknown> = Promise.resolve();

  constructor(settings: GatewaySettings) {
    this.#s = { now: Date.now, random: randomId, maxEntries: 400, ...settings };
    this.#budget = new Budget(settings.store);
    this.#approvals = new Approvals(settings.store, { ttlMs: 10 * 60_000, maxPending: 5, random: this.#s.random });
  }

  /** One at a time: hashing is asynchronous, so two calls could otherwise both see the last free slot. */
  #alone<T>(work: () => Promise<T>): Promise<T> {
    const result = this.#turn.then(work);
    this.#turn = result.catch(() => undefined);
    return result;
  }

  async #write(kind: string, data: Record<string, unknown>): Promise<void> {
    const { store, now, sign } = this.#s;
    const entry = await nextEntry(store.entries().at(-1), kind, data, now());
    store.addEntry(entry);
    if (kind !== 'call') store.put('checkpoint', await checkpoint([entry], { sign }, now()));
  }

  /** First start: takes the policy and pins the tools as they are described now. */
  open(policy: string): Promise<void> {
    return this.#alone(async () => {
      if (this.#s.store.get('policy') !== undefined) return;
      const parsed = parsePolicy(policy);
      if (!parsed.ok) throw new Error(`policy line ${parsed.errors[0]?.line}: ${parsed.errors[0]?.message}`);
      const tools = await this.#s.upstream.tools();
      this.#s.store.put('pins', Object.fromEntries(tools.map((t) => [t.name, t])));
      this.#s.store.put('policy', policy);
      await this.#write('open', { policy: await sha256(policy), tools: tools.length });
    });
  }

  get #policy(): Policy {
    const parsed = parsePolicy(this.policyText());
    return parsed.ok ? parsed.policy : []; // nothing matches, so everything is denied
  }

  policyText = (): string => this.#s.store.get<string>('policy') ?? '';

  mcp(request: Request): Promise<Response> {
    return serveMcp(request, {
      info: { name: 'peage', version: '0.1.0' },
      instructions: 'Some calls need the approval of a human. When a call is waiting, tell the user, then send exactly the same call again after they have answered.',
      origins: this.#s.origins,
      tools: async () => {
        const policy = this.#policy;
        const changed = new Set((await this.changes()).map((c) => c.tool));
        return (await this.#s.upstream.tools()).filter((t) => canPass(policy, t.name) && !changed.has(t.name));
      },
      call: (name, args, context) => this.#call(name, args, context),
    });
  }

  async #call(name: string, args: Record<string, unknown>, context: CallContext): Promise<ToolResult | AskUser> {
    const tool = (await this.#s.upstream.tools()).find((t) => t.name === name);
    if (!tool) throw new McpError(-32602, `Unknown tool: ${name.slice(0, 100)}`);
    const pin = await pinOf(tool);
    const callHash = await hashCall({ scope: this.#s.scope, tool: name, pin, args });

    const lane = await this.#alone(() => this.#judge(tool, pin, callHash, args, context));
    if (!lane.open) return lane.answer;

    let result: ToolResult;
    try {
      result = await this.#s.upstream.call(name, args);
    } catch (error) {
      await this.#alone(() => this.#write('result', { tool: name, call: callHash, ok: false }));
      throw error;
    }
    // The answer itself stays out of the log: only its fingerprint, and the figures of a small answer.
    await this.#alone(async () =>
      this.#write('result', { tool: name, call: callHash, ok: !result.isError, answer: await sha256(JSON.stringify(result.content)), ...figures(result) }));
    return result;
  }

  async #judge(tool: Tool, pin: string, callHash: string, args: Record<string, unknown>, context: CallContext): Promise<Lane> {
    const { store, now, maxEntries } = this.#s;
    if (store.entries().length >= maxEntries) return closed('full', 'the log of this gateway is full, no further call can pass.');
    const at = now();
    const call = { tool: tool.name, call: callHash, args: redact(args) };

    const pinned = store.get<Record<string, Tool>>('pins')?.[tool.name];
    if (!pinned || (await pinOf(pinned)) !== pin) {
      await this.#write('call', { ...call, decision: 'blocked' });
      return closed('blocked', 'the description of this tool is not the one a human reviewed. The tool is closed until they accept the new one.');
    }

    const policy = this.#policy;
    const verdict = judge(policy, tool.name, args, this.#budget.usage(at));
    if (verdict.action === 'deny') {
      await this.#write('call', { ...call, decision: 'denied', line: verdict.line, why: verdict.why });
      return closed('denied', verdict.why === 'limit' ? 'the allowance for this call is used up. Do not try again now.' : 'the policy does not allow this call. Do not try again.');
    }
    if (verdict.action === 'allow') {
      this.#budget.take(policy, verdict, args, at);
      await this.#write('call', { ...call, decision: 'allowed', line: verdict.line });
      return { open: true };
    }

    const answer = this.#approvals.spend(callHash, at);
    if (answer === 'approved') {
      await this.#write('call', { ...call, decision: 'approved', line: verdict.line });
      return { open: true };
    }
    if (answer === 'refused') {
      await this.#write('call', { ...call, decision: 'refused', line: verdict.line });
      return closed('refused', 'a human refused this call. Nothing was done. Do not try again and do not look for another way.');
    }
    const asked = this.#approvals.ask({ callHash, tool: tool.name, args: redact(args), now: at });
    if (asked.status === 'flooded') {
      await this.#write('call', { ...call, decision: 'denied', line: verdict.line, why: 'flood' });
      return closed('denied', 'too many calls are already waiting for a human.');
    }
    const { approval } = asked;
    if (answer === 'none') {
      await this.#write('call', { ...call, decision: 'waiting', line: verdict.line, request: approval.id });
      this.#s.notify?.(approval);
      if (context.canOpenUrl && !context.retried) {
        return { open: false, answer: { askUser: { message: `An agent wants to call ${tool.name}. Open the desk to answer.`, url: this.#s.desk } } };
      }
    }
    return closed(
      'waiting',
      `not done. A human must approve this exact call first (request ${approval.id}). Tell the user, then send the same call again. Any change in the arguments is a new request.`,
      { 'peage/request': approval.id },
    );
  }

  pending = (): Approval[] => this.#approvals.live(this.#s.now()).filter((a) => a.status === 'pending');

  decide(id: string, secret: string, yes: boolean): Promise<Decision> {
    return this.#alone(async () => {
      const approval = this.pending().find((a) => a.id === id);
      const decision = this.#approvals.decide(id, secret, yes, this.#s.now());
      if (decision === 'ok' && approval) {
        await this.#write('approval', { request: id, tool: approval.tool, args: approval.args, call: approval.callHash, answer: yes ? 'yes' : 'no' });
      }
      return decision;
    });
  }

  setPolicy(policy: string): Promise<PolicyError[]> {
    return this.#alone(async () => {
      const parsed = parsePolicy(policy);
      if (!parsed.ok) return parsed.errors;
      this.#s.store.put('policy', policy);
      await this.#write('policy', { policy: await sha256(policy), rules: parsed.policy.length });
      return [];
    });
  }

  /** Tools whose description is not the one that was pinned, or that were never pinned. */
  async changes(): Promise<PinChange[]> {
    const pins = this.#s.store.get<Record<string, Tool>>('pins') ?? {};
    const changes: PinChange[] = [];
    for (const now of await this.#s.upstream.tools()) {
      const pinned = Object.hasOwn(pins, now.name) ? pins[now.name]! : null;
      if (!pinned || (await pinOf(pinned)) !== (await pinOf(now))) changes.push({ tool: now.name, pinned, now });
    }
    return changes;
  }

  /** A human has read this description and accepts it. Another one, even a second later, stays blocked. */
  acceptTool(name: string, pin: string): Promise<boolean> {
    return this.#alone(async () => {
      const change = (await this.changes()).find((c) => c.tool === name);
      if (!change || (await pinOf(change.now)) !== pin) return false;
      this.#s.store.put('pins', { ...this.#s.store.get<Record<string, Tool>>('pins'), [name]: change.now });
      await this.#write('pin', { tool: name, was: change.pinned ? await pinOf(change.pinned) : null, now: pin });
      return true;
    });
  }

  log = (): { entries: Entry[]; checkpoint: Checkpoint | null } => ({
    entries: this.#s.store.entries(),
    checkpoint: this.#s.store.get<Checkpoint>('checkpoint') ?? null,
  });
}

/** The top-level numbers of a structured answer: "deleted: 4312" is worth keeping, names are not. */
function figures(result: ToolResult): { figures?: Record<string, number> } {
  const value = result.structuredContent;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const numbers = Object.entries(value).filter((e): e is [string, number] => typeof e[1] === 'number').slice(0, 5);
  return numbers.length > 0 ? { figures: Object.fromEntries(numbers) } : {};
}
