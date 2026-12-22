import { canonical, sha256 } from './canonical.ts';

/** One line of the log. `hash` covers everything else, including the hash of the line before. */
export interface Entry { seq: number; at: number; kind: string; data: Record<string, unknown>; prev: string; hash: string }

/** A signature over "the log had at least this many entries and this last fingerprint at this time". */
export interface Checkpoint { seq: number; hash: string; at: number; signature: string }

export interface Signer { publicKey: JsonWebKey; privateKey: JsonWebKey; sign(text: string): Promise<string> }

/**
 * `whole`: nothing wrong found. `broken`: entries whose printed fingerprint is not the one recomputed.
 * `stamp`: what the signed checkpoint says, which is the only witness against a cut end or a full rewrite.
 */
export interface Verdict {
  whole: boolean;
  broken: number[];
  stamp: 'ok' | 'none' | 'missing-entries' | 'other-log' | 'bad-signature';
}

const digest = ({ seq, at, kind, data, prev }: Omit<Entry, 'hash'>): Promise<string> => sha256(canonical({ seq, at, kind, data, prev }));

export async function nextEntry(last: Entry | undefined, kind: string, data: Record<string, unknown>, at: number): Promise<Entry> {
  const entry = { seq: (last?.seq ?? -1) + 1, at, kind, data, prev: last?.hash ?? '' };
  return { ...entry, hash: await digest(entry) };
}

export async function append(log: Entry[], kind: string, data: Record<string, unknown>, at: number): Promise<void> {
  log.push(await nextEntry(log.at(-1), kind, data, at));
}

/** What an attacker with write access would do: renumber and recompute every fingerprint. */
export async function reseal(log: Entry[]): Promise<Entry[]> {
  const sealed: Entry[] = [];
  for (const entry of log) await append(sealed, entry.kind, entry.data, entry.at);
  return sealed;
}

const ECDSA = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const SIGN = { name: 'ECDSA', hash: 'SHA-256' } as const;
const bytes = (text: string) => new TextEncoder().encode(text);
const statement = (c: Omit<Checkpoint, 'signature'>) => canonical({ at: c.at, hash: c.hash, seq: c.seq });

export async function newSigner(): Promise<Signer> {
  const pair = (await crypto.subtle.generateKey(ECDSA, true, ['sign', 'verify'])) as CryptoKeyPair;
  return openSigner((await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey);
}

export async function openSigner(privateKey: JsonWebKey): Promise<Signer> {
  const key = await crypto.subtle.importKey('jwk', privateKey, ECDSA, false, ['sign']);
  const { kty, crv, x, y } = privateKey;
  return {
    privateKey,
    publicKey: { kty, crv, x, y } as JsonWebKey,
    sign: async (text) => btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign(SIGN, key, bytes(text))))),
  };
}

export async function checkpoint(log: Entry[], signer: Pick<Signer, 'sign'>, at: number): Promise<Checkpoint> {
  const last = log.at(-1);
  if (!last) throw new Error('nothing to sign');
  const stamp = { seq: last.seq, hash: last.hash, at };
  return { ...stamp, signature: await signer.sign(statement(stamp)) };
}

/** The fingerprints as they should be, going down from the first entry. */
export async function recompute(log: Entry[]): Promise<string[]> {
  const hashes: string[] = [];
  for (const [seq, entry] of log.entries()) hashes.push(await digest({ ...entry, seq, prev: hashes.at(-1) ?? '' }));
  return hashes;
}

export async function verify(log: Entry[], stamp: Checkpoint | null, publicKey: JsonWebKey): Promise<Verdict> {
  const hashes = await recompute(log);
  const broken = log.flatMap((entry, i) => (entry.hash === hashes[i] && entry.seq === i && entry.prev === (hashes[i - 1] ?? '') ? [] : [i]));
  const state = stamp ? await readStamp(log, stamp, publicKey) : 'none';
  return { whole: broken.length === 0 && (state === 'ok' || state === 'none'), broken, stamp: state };
}

async function readStamp(log: Entry[], stamp: Checkpoint, publicKey: JsonWebKey): Promise<Verdict['stamp']> {
  const key = await crypto.subtle.importKey('jwk', publicKey, ECDSA, false, ['verify']);
  const signature = Uint8Array.from(atob(stamp.signature), (c) => c.charCodeAt(0));
  if (!(await crypto.subtle.verify(SIGN, key, signature, bytes(statement(stamp))))) return 'bad-signature';
  if (log.length <= stamp.seq) return 'missing-entries';
  return log[stamp.seq]?.hash === stamp.hash ? 'ok' : 'other-log';
}
