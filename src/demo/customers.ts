import type { Store } from '../core/store.ts';

/** A made-up customer file: the same 9,486 people on every machine, none of them real. */
export interface Customer { id: string; name: string; city: string; last_order: string; unpaid_eur: number }

const FIRST = 'Adèle,Amine,Anaïs,Bastien,Camille,Chloé,Dorian,Élise,Émile,Fanny,Gaël,Hugo,Inès,Jeanne,Joris,Karim,Lina,Louise,Lucas,Maël,Manon,Mehdi,Nadia,Nina,Noé,Océane,Paul,Rania,Rémi,Salomé,Samuel,Tess,Théo,Victor,Yasmine,Zoé'.split(',');
const LAST = 'Aubry,Barbier,Benali,Bernier,Blanchet,Bouvier,Carlier,Chevalier,Collet,Cordier,Da Silva,Delmas,Diallo,Dufour,Fabre,Ferrand,Garnier,Gauthier,Guérin,Hamel,Jacquet,Lacroix,Lambert,Lefort,Lemoine,Maillard,Marchand,Mercier,Meunier,Nguyen,Olivier,Pasquier,Perrot,Picard,Prévost,Renard,Rivière,Rousset,Schmitt,Tessier,Vasseur,Vidal'.split(',');
const CITY = 'Angers,Annecy,Bayonne,Besançon,Brest,Caen,Dijon,Grenoble,Le Mans,Lille,Limoges,Lyon,Metz,Nancy,Nantes,Nice,Orléans,Pau,Poitiers,Reims,Rennes,Rouen,Toulon,Tours,Troyes'.split(',');

export const TOTAL = 9486;
/** Records whose last order is before the last day of 2021. The rest ordered between 2022 and 2026. */
const OLD = 4312;
const DAY = 86_400_000;

function numbers(seed: number): () => number {
  let a = seed;
  return () => { // mulberry32
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeCustomers(): Customer[] {
  const next = numbers(20261222);
  const pick = (list: string[]) => list[Math.floor(next() * list.length)]!;
  const between = (from: string, to: string) => {
    const start = Date.parse(from);
    return new Date(start + Math.floor(next() * ((Date.parse(to) - start) / DAY)) * DAY).toISOString().slice(0, 10);
  };
  // Old and recent customers are mixed in the file, as they would be.
  const old = new Set<number>();
  while (old.size < OLD) old.add(Math.floor(next() * TOTAL));
  return Array.from({ length: TOTAL }, (_, i) => ({
    id: `C${String(i + 1).padStart(5, '0')}`,
    name: `${pick(FIRST)} ${pick(LAST)}`,
    city: pick(CITY),
    last_order: old.has(i) ? between('2014-01-01', '2021-12-31') : between('2022-01-01', '2026-12-01'),
    unpaid_eur: next() < 0.05 ? Math.round(next() * 90_000 + 1500) / 100 : 0,
  }));
}

const PER_PAGE = 1000;

/**
 * The file in the sandbox. A thousand records per stored row: the free plan counts written rows,
 * and one row per customer would let ten visitors use up the day.
 */
export class CustomerFile {
  readonly #store: Store;
  constructor(store: Store) {
    this.#store = store;
  }

  fill(): void {
    const all = makeCustomers();
    for (let page = 0; page * PER_PAGE < all.length; page++) this.#store.put(`customers:${page}`, all.slice(page * PER_PAGE, (page + 1) * PER_PAGE));
  }

  #pages(): Customer[][] {
    return Array.from({ length: Math.ceil(TOTAL / PER_PAGE) }, (_, page) => this.#store.get<Customer[]>(`customers:${page}`) ?? []);
  }

  all(): Customer[] {
    return this.#pages().flat();
  }

  remove(matches: (c: Customer) => boolean): Customer[] {
    const removed: Customer[] = [];
    for (const [page, customers] of this.#pages().entries()) {
      const kept = customers.filter((c) => !matches(c));
      if (kept.length === customers.length) continue;
      removed.push(...customers.filter(matches));
      this.#store.put(`customers:${page}`, kept);
    }
    return removed;
  }
}
