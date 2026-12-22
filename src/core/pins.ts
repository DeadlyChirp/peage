import { canonical, sha256 } from './canonical.ts';

export interface Tool { name: string; description?: string; inputSchema: Record<string, unknown>; [field: string]: unknown }

/** The fingerprint of everything the server says about a tool. */
export const pinOf = (tool: Tool): Promise<string> => sha256(canonical(tool));

export interface Piece { kind: 'same' | 'gone' | 'new'; text: string }

/** Word by word, longest common subsequence. Descriptions are short, so the table stays small. */
export function diffWords(before: string, after: string): Piece[] {
  const a = before.split(/\s+/).filter(Boolean);
  const b = after.split(/\s+/).filter(Boolean);
  const table = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) table[i]![j] = a[i] === b[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
  }
  const pieces: Piece[] = [];
  const push = (kind: Piece['kind'], word: string) => {
    const last = pieces.at(-1);
    if (last?.kind === kind) last.text += ` ${word}`;
    else pieces.push({ kind, text: word });
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { push('same', a[i]!); i++; j++; }
    else if (i < a.length && (j >= b.length || table[i + 1]![j]! >= table[i]![j + 1]!)) push('gone', a[i++]!);
    else push('new', b[j++]!);
  }
  return pieces;
}
