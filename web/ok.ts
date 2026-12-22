import { COPY } from './copy.ts';
import { argsHtml, escape } from './slips.ts';

/** The page behind an approval link: one request, two buttons. The secret stays after the # of the address. */
const lang = navigator.language.startsWith('fr') ? 'fr' : 'en';
const t = COPY[lang].ok;
const root = document.getElementById('ok')!;
const [sandbox = '', id = '', secret = ''] = location.hash.slice(1).split('.');
const url = `/api/s/${encodeURIComponent(sandbox)}/requests/${encodeURIComponent(id)}`;
const headers = { authorization: `Bearer ${secret}` };

const say = (text: string) => { root.innerHTML = `<h1>${escape(text)}</h1>`; };

async function show(): Promise<void> {
  const response = await fetch(url, { headers }).catch(() => null);
  if (!response?.ok) return say(t.gone);
  const { tool, args } = (await response.json()) as { tool: string; args: unknown };
  root.innerHTML = `<h1>${escape(t.title)}</h1><div class="waiting"><b>${escape(COPY[lang].tool[tool] ?? tool)}</b>${argsHtml(args, COPY[lang], lang)}</div>
    <div class="controls"><button class="button" type="button" data-yes="true">${escape(t.yes)}</button><button class="button quiet" type="button" data-yes="false">${escape(t.no)}</button></div><p>${escape(t.note)}</p>`;
  for (const button of root.querySelectorAll('button')) {
    button.addEventListener('click', async () => {
      const yes = button.dataset.yes === 'true';
      const done = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ yes }) }).catch(() => null);
      say(!done?.ok ? t.gone : yes ? t.doneYes : t.doneNo);
    });
  }
}
void show();
