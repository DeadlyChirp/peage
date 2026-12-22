import type { Checkpoint, Entry, Verdict } from '../src/core/audit.ts';
import { number, type Copy, type Lang } from './copy.ts';

export const escape = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export interface Roll {
  entries: Entry[];
  checkpoint: Checkpoint | null;
  /** Filled in once the fingerprints have been checked in this browser. */
  verdict?: Verdict;
  hashes?: string[];
  /** The ticket with the visitor's own answer. It can be rubbed out as long as the log is whole. */
  target?: number;
  rubbed?: number;
}

type Data = Record<string, unknown>;

const value = (v: unknown, lang: Lang): string =>
  typeof v === 'number' ? number(lang, v)
  : typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(v).toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'en-GB')
  : typeof v === 'string' ? v.slice(0, 40) : JSON.stringify(v).slice(0, 40);

function rows(data: Data, names: Record<string, string>, lang: Lang): string {
  return Object.entries(data).slice(0, 4).map(([k, v]) => `<div><dt>${escape(names[k] ?? k)}</dt><dd>${escape(value(v, lang))}</dd></div>`).join('');
}

/** What a human is about to approve: every argument, however many there are. */
export const argsHtml = (args: unknown, t: Copy, lang: Lang): string =>
  `<dl class="args">${Object.entries((args ?? {}) as Data).map(([k, v]) => `<div><dt>${escape(t.slip.args[k] ?? k)}</dt><dd>${escape(typeof v === 'number' || (typeof v === 'string' && v.length <= 40 && !/^\d+$/.test(v)) ? value(v, lang) : JSON.stringify(v))}</dd></div>`).join('')}</dl>`;

/** What a ticket says: a title, a few lines, and one word in large type. */
function describe({ kind, data }: Entry, t: Copy, lang: Lang): { title: string; lines: string; word: string; tone: string } {
  const s = t.slip;
  const tool = t.tool[String(data.tool)] ?? String(data.tool ?? '');
  const args = rows((data.args ?? {}) as Data, s.args, lang);
  if (kind === 'call') {
    const decision = String(data.decision) as 'allowed';
    return { title: tool, lines: args, word: s[decision] ?? decision, tone: decision === 'allowed' || decision === 'approved' ? 'go' : 'stop' };
  }
  if (kind === 'approval') {
    const answer = String(data.answer);
    return { title: s.you, lines: args, word: answer === 'yes' ? s.yes : answer === 'no' ? s.no : '', tone: 'you' };
  }
  if (kind === 'result') {
    const figures = (data.figures ?? {}) as Data;
    const main = ['deleted', 'total'].find((k) => k in figures);
    const { [main ?? '']: big, ...others } = figures;
    return { title: s.result, lines: rows(others, s.figures, lang), word: main ? `${value(big, lang)} ${s.figures[main]}` : data.ok ? 'OK' : s.failed, tone: 'plain' };
  }
  if (kind === 'open') return { title: s.open, lines: '', word: s.rules(Number(data.tools ?? 0)), tone: 'plain' };
  return { title: kind === 'pin' ? s.pin : s.policy, lines: kind === 'pin' ? escape(tool) : '', word: 'OK', tone: 'plain' };
}

const print = (hash: string) => (hash ? hash.slice(0, 8) : '········');

export function rollHtml(roll: Roll, t: Copy, lang: Lang): string {
  const broken = new Set(roll.verdict?.broken);
  const slips = roll.entries.map((entry, i) => {
    const { title, lines, word, tone } = describe(entry, t, lang);
    const time = entry.at ? new Date(entry.at).toLocaleTimeString(lang === 'fr' ? 'fr-FR' : 'en-GB') : '';
    const wrong = broken.has(i);
    const state = [tone, wrong ? 'wrong' : '', i === roll.target ? (roll.verdict?.whole ? 'mine target' : 'mine') : '', i === roll.rubbed ? 'rubbed' : ''].join(' ');
    return `<li class="slip ${state}" data-seq="${i}">
      <p class="no"><span>${t.slip.number} ${entry.seq + 1}</span><time>${time}</time></p>
      <h3>${escape(title)}</h3>
      <dl>${lines}</dl>
      <p class="word">${escape(word)}</p>
      <p class="print"><span>${print(entry.prev)}</span><span aria-hidden="true">›</span><b>${print(entry.hash)}</b>${wrong && roll.hashes ? `<i>${t.slip.should} ${print(roll.hashes[i] ?? '')}</i>` : ''}</p>
      ${wrong ? `<p class="false">${t.slip.forged}</p>` : ''}
    </li>`;
  });
  if (roll.checkpoint) {
    const bad = roll.verdict !== undefined && roll.verdict.stamp !== 'ok';
    slips.push(`<li class="stamp${bad ? ' bad' : ''}"><p>${bad ? t.slip.stampBad : t.slip.stamp}</p><b>${t.slip.number} ${roll.checkpoint.seq + 1}</b><span>${print(roll.checkpoint.hash)}</span></li>`);
  }
  return slips.join('');
}
