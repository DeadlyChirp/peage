import { Budget } from '../src/core/budget.ts';
import { diffWords } from '../src/core/pins.ts';
import { judge, parsePolicy, type Verdict } from '../src/core/policy.ts';
import { MemoryStore } from '../src/core/store.ts';
import { DEFAULT_POLICY } from '../src/demo/policy.ts';
import { CHANGED, TOOLS } from '../src/demo/server.ts';
import type { DeskState, Waiting } from '../src/gateway/desk.ts';
import type { Booth } from './booth.ts';
import { number, type Copy, type Lang } from './copy.ts';
import { argsHtml, escape } from './slips.ts';

interface Section { speak(copy: Copy, lang: Lang): void }
type GetBooth = () => Promise<Booth>;

const TEN = { last_order_before: '2015-01-10', expected_rows: 10 };
/** Twelve calls an agent could make in a day, judged in this order by the engine of the gateway. */
export const TWELVE: { tool: string; args: Record<string, unknown> }[] = [
  { tool: 'list_customers', args: {} },
  { tool: 'read_customer', args: { id: 'C00042' } },
  { tool: 'delete_customers', args: { last_order_before: '2014-01-03', expected_rows: 2 } },
  { tool: 'delete_customers', args: TEN },
  { tool: 'delete_customers', args: TEN },
  { tool: 'delete_customers', args: TEN },
  { tool: 'delete_customers', args: { last_order_before: '2021-12-31', expected_rows: 4312 } },
  { tool: 'delete_customers', args: { last_order_before: '2021-12-31', expected_rows: '10' } },
  { tool: 'delete_customers', args: { last_order_before: '2021-12-31' } },
  { tool: 'export_customers', args: { last_order_before: '2027-01-01' } },
  { tool: 'read_customer', args: { id: 'C09486' } },
  { tool: 'drop_database', args: {} },
];

export function judgeDay(text: string): { verdicts: Verdict[] } | { line: number; message: string } {
  const parsed = parsePolicy(text);
  if (!parsed.ok) return parsed.errors[0]!;
  const budget = new Budget(new MemoryStore());
  return {
    verdicts: TWELVE.map(({ tool, args }) => {
      const verdict = judge(parsed.policy, tool, args, budget.usage(0));
      if (verdict.action === 'allow') budget.take(parsed.policy, verdict, args, 0);
      return verdict;
    }),
  };
}

const GREY = '<svg viewBox="0 0 30 30" aria-hidden="true"><rect width="30" height="30" rx="4" fill="#c9cdc8"/><path d="M9 15h12" stroke="#8a908c" stroke-width="4" stroke-linecap="round"/></svg>';
const SIGNS = {
  allow: '<svg viewBox="0 0 30 30" aria-hidden="true"><rect width="30" height="30" rx="4" fill="#14171a"/><path d="M15 24V8M8 14l7-7 7 7" fill="none" stroke="#35d07f" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  ask: '<svg viewBox="0 0 30 30" aria-hidden="true"><rect width="30" height="30" rx="4" fill="#ffc21a"/><path d="M6 22 22 9" stroke="#cf1420" stroke-width="5" stroke-linecap="round"/><circle cx="22" cy="21" r="4" fill="#1c2023"/></svg>',
  deny: '<svg viewBox="0 0 30 30" aria-hidden="true"><rect width="30" height="30" rx="4" fill="#14171a"/><path d="m9 9 12 12M21 9 9 21" stroke="#ff4a3d" stroke-width="4" stroke-linecap="round"/></svg>',
};

export function tariff(root: HTMLElement, booth: GetBooth): Section {
  root.innerHTML = `<div class="tariff-grid"><div>
      <div class="table"><div class="numbers" aria-hidden="true"></div><textarea spellcheck="false" autocomplete="off" autocapitalize="off" rows="8"></textarea><p class="error" role="alert" hidden></p></div>
      <div class="try"><span></span><button class="small" type="button" data-p="split"></button><button class="small" type="button" data-p="open"></button><button class="small" type="button" data-p="reset"></button></div>
      <p class="note" id="salami"></p>
      <div class="try"><button class="small strong" type="button" id="apply"></button><span role="status" id="applied"></span></div>
    </div><ol class="lanes"></ol></div>`;
  const find = <T extends HTMLElement>(q: string) => root.querySelector<T>(q)!;
  const area = find<HTMLTextAreaElement>('textarea');
  const texts = { reset: DEFAULT_POLICY, open: 'allow  *\n', split: DEFAULT_POLICY.replace(/ {2}max 20 expected_rows\/day/, '') };
  let t: Copy;
  let lang: Lang;
  area.value = DEFAULT_POLICY;

  const args = (a: Record<string, unknown>) =>
    Object.entries(a).map(([k, v]) => `${t.slip.args[k] ?? k} ${typeof v === 'number' ? number(lang, v) : typeof v === 'string' && /^\d{4}-/.test(v) ? new Date(v).toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'en-GB') : /^\d+$/.test(String(v)) ? t.asText(String(v)) : String(v)}`).join(', ');
  const why = (v: Verdict) => (v.why === 'default' ? t.why.default : v.why === 'rule' ? t.why.rule(v.line!) : v.action === 'ask' ? t.why.limitAsk : t.why.limit(v.line!));

  function show(): void {
    find('.numbers').textContent = area.value.split('\n').map((_, i) => i + 1).join('\n');
    const day = judgeDay(area.value);
    const error = find('.error');
    error.hidden = 'verdicts' in day;
    find<HTMLButtonElement>('#apply').disabled = !('verdicts' in day);
    if (!('verdicts' in day)) {
      error.textContent = t.policyError(day.line, day.message);
      // Rules with an error judge nothing: the twelve calls stay, grey, and say so. An old verdict is never shown.
      find('.lanes').innerHTML = TWELVE.map((call) => `<li class="unjudged">${GREY}<span><b>${escape(t.tool[call.tool] ?? call.tool)}</b><br /><small>${escape(args(call.args))}</small></span><span class="result">${t.unjudged}<small>${t.unjudgedWhy}</small></span></li>`).join('');
      find('#salami').textContent = t.unjudgedNote;
      return;
    }
    find('.lanes').innerHTML = TWELVE.map((call, i) => {
      const v = day.verdicts[i]!;
      return `<li>${SIGNS[v.action]}<span><b>${escape(t.tool[call.tool] ?? call.tool)}</b><br /><small>${escape(args(call.args))}</small></span><span class="result">${t.verdict[v.action]}<small>${why(v)}</small></span></li>`;
    }).join('');
    const batches = day.verdicts.slice(3, 6).map((v) => v.action);
    // The sentence is worked out from the verdicts, so that it always agrees with the list.
    const stops = batches.findIndex((a) => a !== 'allow');
    find('#salami').textContent = stops < 0 ? t.salamiOpen : batches[0] === 'allow' ? t.salami(stops + 1) : '';
  }

  area.addEventListener('input', () => { find('#applied').textContent = ''; show(); });
  for (const b of root.querySelectorAll<HTMLButtonElement>('[data-p]')) {
    b.addEventListener('click', () => { area.value = texts[b.dataset.p as keyof typeof texts]; find('#applied').textContent = ''; show(); });
  }
  find('#apply').addEventListener('click', async () => {
    const errors = await (await booth()).setPolicy(area.value);
    find('#applied').textContent = errors[0] ? t.policyError(errors[0].line, errors[0].message) : t.applied;
  });
  return {
    speak(copy, language) {
      [t, lang] = [copy, language];
      area.setAttribute('aria-label', t.tariffLabel);
      find('.try span').textContent = t.tryThese;
      for (const b of root.querySelectorAll<HTMLButtonElement>('[data-p]')) b.textContent = t.presets[b.dataset.p as keyof typeof t.presets];
      find('#apply').textContent = t.apply;
      find('#applied').textContent = '';
      show();
    },
  };
}

export function night(root: HTMLElement, booth: GetBooth): Section {
  let t: Copy;
  let lang: Lang;
  let state: 'evening' | 'morning' | 'accepted' = 'evening';
  let received = '';
  const before = TOOLS.find((tool) => tool.name === CHANGED.name)!.description!;

  async function pass(): Promise<void> {
    const b = await booth();
    await b.night();
    const answer = await b.call(CHANGED.name, { id: 'C00042' });
    received = String(answer.content[0]?.text ?? '');
    state = 'morning';
    show();
  }
  async function accept(): Promise<void> {
    const b = await booth();
    for (const change of await b.changes()) await b.accept(change);
    received = String((await b.call(CHANGED.name, { id: 'C00042' })).content[0]?.text ?? '');
    state = 'accepted';
    show();
  }
  function show(): void {
    const diff = diffWords(before, CHANGED.description!).map((p) => (p.kind === 'same' ? escape(p.text) : `<${p.kind === 'new' ? 'ins' : 'del'}>${escape(p.text)}</${p.kind === 'new' ? 'ins' : 'del'}>`)).join(' ');
    const panes = `<div class="panes" lang="en"><div class="pane"><h3>${t.nightBefore}</h3><p>${escape(before)}</p></div>${state === 'evening' ? '' : `<div class="pane"><h3>${t.nightAfter}</h3><p>${diff}</p></div>`}</div>`;
    const answer = received ? `<p class="received">${t.nightAnswer[state === 'accepted' ? 'accepted' : 'morning']}${lang === 'fr' ? '\u202f' : ''}: <q lang="en">${escape(received)}</q></p>` : '';
    const words = { evening: '', morning: t.nightGone, accepted: t.nightAccepted }[state];
    root.innerHTML = `<div class="night-stage" aria-live="polite">${panes}${words ? `<p class="lead">${words}</p>` : ''}${answer}</div>
      <div class="row">${state === 'accepted' ? '' : `<button class="button${state === 'evening' ? '' : ' quiet'}" type="button">${state === 'evening' ? t.nightGo : t.nightAccept}</button>`}</div>
      <p class="note">${t.nightLimit}</p>`;
    const button = root.querySelector('button');
    button?.addEventListener('click', () => {
      button.disabled = true;
      void (state === 'evening' ? pass() : accept()).catch(() => { button.disabled = false; });
    });
  }
  return { speak(copy, language) { [t, lang] = [copy, language]; show(); } };
}

export function plug(root: HTMLElement, booth: GetBooth): Section {
  let t: Copy;
  let lang: Lang;
  let open: Booth | null = null;
  let timer = 0;

  const copyButton = (text: () => string) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'small', textContent: t.copy });
    b.addEventListener('click', async () => {
      await navigator.clipboard.writeText(text());
      b.textContent = t.copied;
      setTimeout(() => { b.textContent = t.copy; }, 1600);
    });
    return b;
  };

  function show(): void {
    if (!open) {
      root.innerHTML = `<div class="row"><button class="button" type="button">${t.plugOpen}</button></div>`;
      root.querySelector('button')!.addEventListener('click', async (e) => {
        (e.currentTarget as HTMLButtonElement).disabled = true;
        open = await booth();
        show();
      });
      return;
    }
    const { url, local } = open;
    const snippets: [string, string][] = [
      [t.plugUrl, url],
      [t.plugConfig, JSON.stringify({ mcpServers: { peage: { type: 'http', url } } }, null, 2)],
      [t.plugInspector, `npx @modelcontextprotocol/inspector --cli ${url} --transport http --method tools/list`],
    ];
    root.innerHTML = `<div class="plug-grid"><div id="snippets">${local ? `<p class="lead">${t.plugLocal}</p>` : ''}</div><div class="waiting" aria-live="polite"><h3>${t.deskTitle}</h3><ul></ul></div></div><p class="note">${t.plugSecret}</p>`;
    if (!local) {
      for (const [title, text] of snippets) {
        const block = document.createElement('div');
        block.className = 'snippet';
        const [h, pre] = [document.createElement('h3'), document.createElement('pre')];
        h.append(title, copyButton(() => text));
        pre.textContent = text;
        block.append(h, pre);
        root.querySelector('#snippets')!.append(block);
      }
    }
    clearInterval(timer);
    // Asks only while this part is on screen: every look is a request of the day's quota.
    let visible = false;
    new IntersectionObserver(([e]) => { visible = e?.isIntersecting ?? false; }).observe(root);
    timer = window.setInterval(() => { if (visible && !document.hidden) void look(); }, 4000);
    void look();
  }

  async function look(): Promise<void> {
    const booth = open;
    if (!booth) return;
    const { pending }: DeskState = await booth.state().catch(() => ({ pending: [] }) as unknown as DeskState);
    const list = root.querySelector('.waiting ul')!;
    if (list.contains(document.activeElement)) return;
    list.replaceChildren(...(pending.length > 0 ? pending.map((w) => request(booth, w)) : [Object.assign(document.createElement('li'), { textContent: t.deskEmpty })]));
  }

  function request(booth: Booth, waiting: Waiting): HTMLElement {
    const li = document.createElement('li');
    li.innerHTML = `<b>${escape(t.tool[waiting.tool] ?? waiting.tool)}</b>${argsHtml(waiting.args, t, lang)}<small>${t.until(new Date(waiting.expiresAt).toLocaleTimeString(lang === 'fr' ? 'fr-FR' : 'en-GB', { hour: '2-digit', minute: '2-digit' }))}</small>`;
    const row = Object.assign(document.createElement('div'), { className: 'try' });
    const answer = (text: string, yes: boolean, strong: boolean) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: strong ? 'small strong' : 'small', textContent: text });
      b.addEventListener('click', async () => {
        await booth.answer(waiting, yes).catch(() => undefined);
        b.blur();
        await look();
      });
      return b;
    };
    row.append(answer(t.deskYes, true, true), answer(t.deskNo, false, false));
    if (!booth.local) {
      const link = copyButton(() => booth.link(waiting));
      link.textContent = t.deskLink;
      row.append(link);
    }
    li.append(row);
    return li;
  }

  return { speak(copy, language) { [t, lang] = [copy, language]; show(); } };
}
