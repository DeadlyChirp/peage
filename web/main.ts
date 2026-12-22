import { COPY, type Copy, type Lang } from './copy.ts';
import { Gate } from './gate.ts';
import { limits } from './limits.ts';
import { night, plug, tariff } from './sections.ts';

const asked = new URLSearchParams(location.search).get('lang') ?? localStorage.getItem('lang');
let lang: Lang = asked === 'en' ? 'en' : 'fr';

const byId = (id: string) => document.getElementById(id)!;
const gate = new Gate(byId('gate'), COPY[lang], lang);
const booth = () => gate.booth();
const sections = [tariff(byId('tariff'), booth), night(byId('night'), booth), plug(byId('plug'), booth)];

function speak(): void {
  const t: Copy = COPY[lang];
  document.documentElement.lang = lang;
  document.title = t.title;
  for (const node of document.querySelectorAll<HTMLElement>('[data-t]')) node.textContent = String(t[node.dataset.t as keyof Copy]);
  const button = byId('lang');
  button.textContent = t.langButton;
  button.setAttribute('aria-label', t.langLabel);
  button.lang = lang === 'fr' ? 'en' : 'fr';
  gate.speak(t, lang);
  for (const section of sections) section.speak(t, lang);
  limits(byId('limits'), t, lang);
}

byId('lang').addEventListener('click', () => {
  lang = lang === 'fr' ? 'en' : 'fr';
  localStorage.setItem('lang', lang);
  speak();
});
speak();
