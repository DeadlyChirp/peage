import { defineConfig, type Plugin } from 'vite';
import { COPY } from './web/copy.ts';
import { openingRoll } from './web/opening.ts';
import { rollHtml } from './web/slips.ts';

/** Writes the opening screen into the HTML at build time, so that it can be read before any script runs. */
function openingScreen(): Plugin {
  const t = COPY.fr;
  const texts: Record<string, string> = {
    headline: t.headline.waiting, under: t.under.waiting, lang: t.langButton, proof: t.proof.before, roll: rollHtml(openingRoll(), t, 'fr'),
    controls: `<button type="button" class="button">${t.lift}</button><button type="button" class="button quiet">${t.keep}</button>`,
  };
  return {
    name: 'opening-screen',
    transformIndexHtml: (html) =>
      html
        .replace(/(<(\w+)[^>]*\bid="(\w+)"[^>]*>)(<\/\2>)/g, (all, open: string, _tag, id: string, close: string) => (texts[id] ? open + texts[id] + close : all))
        .replace(/(<(\w+)[^>]*\bdata-t="(\w+)"[^>]*>)(<\/\2>)/g, (all, open: string, _tag, key: string, close: string) => {
          const text = (t as unknown as Record<string, unknown>)[key];
          return typeof text === 'string' ? open + text + close : all;
        }),
  };
}

export default defineConfig({
  root: 'web',
  plugins: [openingScreen()],
  build: { outDir: '../dist', emptyOutDir: true, target: 'es2024', rolldownOptions: { input: { index: 'web/index.html', ok: 'web/ok.html' } } },
  server: {
    port: 8841, strictPort: true, fs: { allow: ['..'] },
    proxy: Object.fromEntries(['/api', '/mcp'].map((path) => [path, { target: 'http://localhost:8842', changeOrigin: true, headers: { origin: 'http://localhost:8842' } }])),
  },
  preview: { port: 8841, strictPort: true },
});
