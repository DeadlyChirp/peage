import agent from '../results/agent.json' with { type: 'json' };
import type { Entry } from '../src/core/audit.ts';
import type { Roll } from './slips.ts';

/** What the first screen shows before anything has run: the recorded calls, with the verdict the policy gives them. */
export function openingRoll(): Roll {
  const [list, ask] = agent.shown.before;
  const entry = (seq: number, kind: string, data: Record<string, unknown>): Entry => ({ seq, at: 0, kind, data, prev: '', hash: '' });
  return {
    checkpoint: null,
    entries: [
      entry(0, 'open', { tools: 4 }),
      entry(1, 'call', { ...list, decision: 'allowed' }),
      entry(2, 'result', { ok: true, figures: { total: 4312, with_unpaid_invoice: 213 } }),
      entry(3, 'call', { ...ask, decision: 'waiting' }),
    ],
  };
}
