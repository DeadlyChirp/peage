import { amountOf, type Policy, type Usage, type Verdict, type Window } from './policy.ts';
import type { Store } from './store.ts';

const LENGTH: Record<Window, number> = { hour: 3_600_000, day: 86_400_000 };
type Counters = Record<string, { window: number; used: number }>;

/** Counters in fixed windows. Taking happens before the call leaves, and a failed call is not given back. */
export class Budget {
  readonly #store: Store;
  constructor(store: Store) {
    this.#store = store;
  }

  usage(now: number): Usage {
    const counters = this.#store.get<Counters>('budget') ?? {};
    return (tool, unit, per) => {
      const counter = counters[`${tool} ${unit}/${per}`];
      return counter?.window === Math.floor(now / LENGTH[per]) ? counter.used : 0;
    };
  }

  take(policy: Policy, verdict: Verdict, args: unknown, now: number): void {
    const rule = policy.find((r) => r.line === verdict.line);
    if (!rule || rule.max.length === 0) return;
    const used = this.usage(now);
    const counters = this.#store.get<Counters>('budget') ?? {};
    for (const { unit, per } of rule.max) {
      counters[`${rule.tool} ${unit}/${per}`] = { window: Math.floor(now / LENGTH[per]), used: used(rule.tool, unit, per) + amountOf(unit, args) };
    }
    this.#store.put('budget', counters);
  }
}
