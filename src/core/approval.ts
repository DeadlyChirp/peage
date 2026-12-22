import { canonical, sha256 } from './canonical.ts';
import type { Store } from './store.ts';

export interface Approval {
  id: string;
  /** Goes in the link sent to the human. Never in a tool result, never in the log. */
  secret: string;
  callHash: string;
  tool: string;
  args: unknown;
  status: 'pending' | 'approved' | 'refused';
  createdAt: number;
  expiresAt: number;
}

export interface ApprovalSettings { ttlMs: number; maxPending: number; random: () => string }
export type Asked = { status: 'pending'; approval: Approval } | { status: 'flooded' };
export type Decision = 'ok' | 'forbidden' | 'answered' | 'expired';

/** What a yes is worth: this tool as described today, these exact arguments, in this sandbox. */
export const hashCall = (call: { scope: string; tool: string; pin: string; args: unknown }): Promise<string> => sha256(canonical(call));

/** Same time whatever the first wrong character is. */
export function sameSecret(a: string, b: string): boolean {
  let different = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) different |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1));
  return different === 0;
}

export class Approvals {
  readonly #store: Store;
  readonly #settings: ApprovalSettings;
  constructor(store: Store, settings: ApprovalSettings) {
    this.#store = store;
    this.#settings = settings;
  }

  /** Requests that still count. */
  live(now: number): Approval[] {
    return (this.#store.get<Approval[]>('approvals') ?? []).filter((a) => a.expiresAt > now);
  }

  ask(call: { callHash: string; tool: string; args: unknown; now: number }): Asked {
    const live = this.live(call.now);
    const same = live.find((a) => a.callHash === call.callHash && a.status === 'pending');
    if (same) return { status: 'pending', approval: same };
    if (live.filter((a) => a.status === 'pending').length >= this.#settings.maxPending) return { status: 'flooded' };
    const { callHash, tool, args, now } = call;
    const approval: Approval = {
      id: this.#settings.random(), secret: this.#settings.random(), callHash, tool, args,
      status: 'pending', createdAt: now, expiresAt: now + this.#settings.ttlMs,
    };
    this.#store.put('approvals', [...live, approval]);
    return { status: 'pending', approval };
  }

  decide(id: string, secret: string, yes: boolean, now: number): Decision {
    const all = this.#store.get<Approval[]>('approvals') ?? [];
    const approval = all.find((a) => a.id === id);
    if (!approval || !sameSecret(approval.secret, secret)) return 'forbidden';
    if (approval.status !== 'pending') return 'answered';
    if (approval.expiresAt <= now) return 'expired';
    approval.status = yes ? 'approved' : 'refused';
    this.#store.put('approvals', all);
    return 'ok';
  }

  /** Looks for an answer to this exact call. A yes is consumed by reading it. */
  spend(callHash: string, now: number): 'approved' | 'refused' | 'pending' | 'none' {
    const live = this.live(now);
    const found = live.find((a) => a.callHash === callHash);
    if (!found) return 'none';
    if (found.status === 'approved') {
      this.#store.put('approvals', live.filter((a) => a !== found));
      return 'approved';
    }
    return found.status;
  }
}
