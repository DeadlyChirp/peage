/** Walks through the page at two widths and keeps a picture of each moment. node scripts/shots.ts <folder> [url] [widths] */
import { chromium } from '@playwright/test';

const [out = 'shots', url = 'http://localhost:8842/', widths = '1280,375'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome' });
for (const width of widths.split(',').map(Number)) {
  const small = width < 700;
  const page = await browser.newPage({ viewport: { width, height: small ? 812 : 800 }, deviceScaleFactor: small ? 2 : 1, hasTouch: small, isMobile: small, locale: 'fr-FR' });
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  const shot = (name: string, fullPage = false) => page.screenshot({ path: `${out}/${width}-${name}.png`, fullPage });
  await page.goto(url, { waitUntil: 'load' });
  await shot('1-first');
  await page.getByRole('button', { name: 'Lever la barrière' }).click();
  await page.waitForTimeout(420);
  await shot('2-lifting');
  await page.getByRole('button', { name: 'Gommer mon oui' }).waitFor();
  await page.waitForTimeout(700);
  await shot('3-sweep');
  await page.waitForTimeout(2600);
  await shot('4-yes');
  await page.getByRole('button', { name: 'Gommer mon oui' }).click();
  await page.waitForTimeout(500);
  await shot('5-forged');
  await page.getByRole('button', { name: 'Refaire toutes les empreintes' }).click();
  await page.waitForTimeout(500);
  await shot('6-resealed');
  await page.getByRole('button', { name: 'Rejouer' }).click();
  await page.waitForTimeout(2500);
  await page.getByRole('button', { name: 'La laisser baissée' }).click();
  await page.getByRole('button', { name: 'Changer mon non en oui' }).waitFor();
  await page.waitForTimeout(400);
  await shot('7-no');
  await page.getByRole('button', { name: 'Laisser passer la nuit' }).click();
  await page.getByRole('button', { name: 'Accepter la nouvelle phrase' }).waitFor();
  await page.getByRole('button', { name: 'Ouvrir ma barrière' }).click();
  await page.waitForTimeout(800);
  await shot('8-full', true);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  console.log(width, 'sideways', overflow, 'errors', errors.length, errors.slice(0, 5), await page.locator('#proof').textContent());
  await page.close();
}
await browser.close();
