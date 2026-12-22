import type { Store } from '../src/core/store.ts';

interface Day { date: string; opened: number; hours: Record<string, number> }

/** How many sandboxes may open: a ceiling per day for everybody, and one per visitor and hour. */
export class Admission {
  readonly #store: Store;
  readonly #limits: { perDay: number; perVisitor: number };
  constructor(store: Store, limits: { perDay: number; perVisitor: number }) {
    this.#store = store;
    this.#limits = limits;
  }

  admit(visitor: string, now: number): 'ok' | 'visitor' | 'day' {
    const moment = new Date(now).toISOString();
    const stored = this.#store.get<Day>('day');
    const day = stored?.date === moment.slice(0, 10) ? stored : { date: moment.slice(0, 10), opened: 0, hours: {} };
    const slot = `${moment.slice(11, 13)} ${visitor}`;
    if ((day.hours[slot] ?? 0) >= this.#limits.perVisitor) return 'visitor';
    if (day.opened >= this.#limits.perDay) return 'day';
    day.opened += 1;
    day.hours[slot] = (day.hours[slot] ?? 0) + 1;
    this.#store.put('day', day);
    return 'ok';
  }
}
