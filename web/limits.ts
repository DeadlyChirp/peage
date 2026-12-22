import bench from '../results/bench.json' with { type: 'json' };
import { number, type Copy, type Lang } from './copy.ts';
import { escape } from './slips.ts';

export function limits(root: HTMLElement, t: Copy, lang: Lang): void {
  const ms = (n: number) => number(lang, n, 1);
  const measured = t.measured({
    p50: ms(bench.throughGateway.p50), p95: ms(bench.throughGateway.p95), bare50: ms(bench.direct.p50), n: number(lang, bench.calls),
    date: new Date(bench.measuredOn).toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' }),
  });
  const decisions = Math.round(bench.decisionsPerSecond / 1000) * 1000;
  root.innerHTML = `<p class="lead">${escape(measured)}</p><p class="note">${escape(t.judged(number(lang, decisions)))}</p>
    <dl>${t.limits.map(([title, text]) => `<div><dt>${escape(title)}</dt><dd>${escape(text)}</dd></div>`).join('')}</dl>`;
}
