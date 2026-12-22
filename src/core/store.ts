import type { Entry } from './audit.ts';

/**
 * Everything a gateway remembers. Reads and writes are synchronous on purpose: both SQLite hosts
 * (Durable Object and Node) offer that, and it leaves no gap between checking a limit and using it.
 */
export interface Store {
  get<T>(key: string): T | undefined;
  put(key: string, value: unknown): void;
  entries(): Entry[];
  addEntry(entry: Entry): void;
}

export class MemoryStore implements Store {
  readonly #values = new Map<string, string>();
  readonly #log: Entry[] = [];

  get<T>(key: string): T | undefined {
    const text = this.#values.get(key);
    return text === undefined ? undefined : (JSON.parse(text) as T);
  }
  put(key: string, value: unknown): void {
    this.#values.set(key, JSON.stringify(value));
  }
  entries(): Entry[] {
    return structuredClone(this.#log);
  }
  addEntry(entry: Entry): void {
    this.#log.push(structuredClone(entry));
  }
}

/** The part of a SQLite connection that Durable Objects and node:sqlite have in common. */
export type Sql = (query: string, ...values: (string | number)[]) => Record<string, unknown>[];

export class SqlStore implements Store {
  readonly #sql: Sql;

  constructor(sql: Sql) {
    this.#sql = sql;
    sql('CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID');
    sql('CREATE TABLE IF NOT EXISTS log (seq INTEGER PRIMARY KEY, entry TEXT NOT NULL)');
  }

  get<T>(key: string): T | undefined {
    const row = this.#sql('SELECT value FROM kv WHERE key = ?', key)[0];
    return row === undefined ? undefined : (JSON.parse(row.value as string) as T);
  }
  put(key: string, value: unknown): void {
    this.#sql('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value));
  }
  entries(): Entry[] {
    return this.#sql('SELECT entry FROM log ORDER BY seq').map((row) => JSON.parse(row.entry as string) as Entry);
  }
  addEntry(entry: Entry): void {
    this.#sql('INSERT INTO log (seq, entry) VALUES (?, ?)', entry.seq, JSON.stringify(entry));
  }
}
