import { test as base, expect, type Page } from '@playwright/test';

/** Each test is another visitor. Locally the Worker takes this header as it comes; Cloudflare always writes its own. */
const test = base.extend({
  extraHTTPHeaders: async ({}, use, info) => { await use({ 'cf-connecting-ip': `10.${info.testId.split('').slice(-3).map((c) => c.charCodeAt(0)).join('.')}` }); },
});

const errors = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const seen: string[] = [];
  errors.set(page, seen);
  page.on('console', (m) => { if (m.type() === 'error') seen.push(m.text()); });
  page.on('pageerror', (e) => seen.push(String(e)));
});
test.afterEach(async ({ page }) => {
  const [content, screen] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  expect(content, 'the page must not scroll sideways').toBeLessThanOrEqual(screen!);
});
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('the first screen is complete without any script', async ({ browser }) => {
  const page = await browser.newPage({ javaScriptEnabled: false });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('veut effacer 4 312 clients');
  await expect(page.locator('.slip').last()).toContainText('Arrêté');
  await expect(page.locator('.by')).toContainText('Projet personnel de Thanh Long TANG');
  await page.close();
});

test('touching anything before answering keeps the stopped ticket in view', async ({ page }) => {
  await page.goto('/');
  await page.locator('#headline').click();
  await expect(page.locator('#proof')).toContainText('En direct');
  await expect(page.locator('.slip').last()).toContainText('Arrêté');
  await expect(page.locator('.slip').last()).toBeVisible();
  await expect(page.locator('.stamp')).toHaveCount(0);
});

test('lift: the customers go, and rubbing out the yes shows', async ({ page }) => {
  await page.goto('/');
  await button(page, 'Lever la barrière').click();
  await expect(page.locator('#headline')).toHaveText(/4\s312 clients effacés/);
  await expect(page.locator('#proof')).toContainText('vos appels passent par le serveur');
  await expect(page.locator('.legend')).toHaveText(/Les 5\s174 autres clients/);
  await button(page, 'Gommer mon oui').click();
  await expect(page.locator('#under')).toContainText('3 sont faux');
  await expect(page.locator('.slip.wrong')).toHaveCount(3);
  await button(page, 'Recalculer tous les codes').click();
  await expect(page.locator('.slip.wrong')).toHaveCount(0);
  await expect(page.locator('.stamp')).toContainText('autre chose');
  await button(page, 'Remettre le vrai journal').click();
  await expect(page.locator('#headline')).toHaveText(/4\s312 clients effacés/);
  expect(errors.get(page)).toEqual([]);
});

test('keep it down: nobody is deleted, and the no is in the log', async ({ page }) => {
  await page.goto('/');
  await button(page, 'La laisser baissée').click();
  await expect(page.locator('#headline')).toContainText('toujours là');
  await expect(page.locator('.slip.mine')).toContainText('Non');
  await expect(page.locator('.slip').last()).toContainText('Refusé');
  expect(errors.get(page)).toEqual([]);
});

test('the arm can be lifted by hand, and falls back when it is not lifted enough', async ({ page, isMobile }) => {
  test.skip(isMobile, 'drawn with the mouse here; touch goes through the same pointer events');
  await page.goto('/');
  const arm = (await page.locator('#arm .hit').boundingBox())!;
  const [x, y] = [arm.x + 160, arm.y + arm.height / 2];
  const drag = async (up: number) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - up, { steps: 12 });
    await page.mouse.up();
  };
  await drag(40);
  await page.waitForTimeout(600);
  await expect(page.locator('#headline')).toContainText('veut effacer');
  await drag(420);
  await expect(page.locator('#headline')).toContainText('effacés');
});

test('with the keyboard only', async ({ page, isMobile }) => {
  test.skip(isMobile, 'no keyboard on the phone');
  await page.goto('/');
  for (let i = 0; i < 6 && (await page.evaluate(() => document.activeElement?.textContent)) !== 'La laisser baissée'; i++) await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.locator('#headline')).toContainText('toujours là');
});

for (const [full, said] of [['day', 'nombre de visites pour la journée'], ['visitor', 'depuis votre connexion']] as const) {
  test(`without room on the server (${full}) the same code runs inside the page, and the page says why`, async ({ page }) => {
    await page.route('**/api/sandbox', (route) => route.fulfill({ json: { full } }));
    await page.goto('/');
    await button(page, 'Lever la barrière').click();
    await expect(page.locator('#headline')).toContainText('effacés');
    await expect(page.locator('#proof')).toContainText(said);
    expect(errors.get(page)).toEqual([]);
  });
}

test('a booth that disappears in the middle does not leave the visitor in front of a dead screen', async ({ page }) => {
  await page.goto('/');
  await page.route('**/api/s/**', (route) => route.fulfill({ status: 404, body: '{}' }));
  await button(page, 'La laisser baissée').click();
  await expect(page.locator('#headline')).toContainText('toujours là');
});

test('the rates: opening everything lets the twelve calls through, a typo is named', async ({ page }) => {
  await page.goto('/');
  const lanes = page.locator('.lanes li');
  await expect(lanes).toHaveCount(12);
  await expect(lanes.filter({ hasText: 'interdit' })).toHaveCount(2);
  await button(page, 'Tout ouvrir').click();
  await expect(lanes.filter({ hasText: 'interdit' })).toHaveCount(0);
  await page.locator('.table textarea').fill('allwo *');
  await expect(page.locator('.tariff .error')).toBeVisible();
});

test('rules with an error judge nothing: no old verdict stays, the message is in French, and the sentence follows the list', async ({ page }) => {
  await page.goto('/');
  const lanes = page.locator('.lanes li');
  // The sentence says which packet stops: it must be the one where the list shows it.
  const stopped = await lanes.evaluateAll((items) => items.slice(3, 6).findIndex((li) => !li.textContent!.includes('passe')) + 1);
  expect(stopped).toBeGreaterThan(0);
  await expect(page.locator('#salami')).toContainText(['premier', 'deuxième', 'troisième'][stopped - 1]!);
  await button(page, 'Tout ouvrir').click();
  await page.locator('.table textarea').fill('alow *');
  await expect(page.locator('.tariff .error')).toContainText(/«\s*alow\s*»\s*n.existe pas\. Écrivez allow, ask ou deny\./);
  await expect(page.locator('.tariff .error')).not.toContainText('anglais');
  await expect(lanes).toHaveCount(12);
  await expect(lanes.filter({ hasText: 'pas jugé' })).toHaveCount(12);
  for (const word of ['passe,', 'demande', 'interdit']) await expect(page.locator('.lanes')).not.toContainText(word);
  await expect(page.locator('.lanes li.unjudged').first()).toBeVisible();
  // Mended rules judge again.
  await page.locator('.table textarea').fill('allow *');
  await expect(lanes.filter({ hasText: 'pas jugé' })).toHaveCount(0);
});

test('the overnight trap: the changed tool is closed until a human accepts the new sentence', async ({ page }) => {
  await page.goto('/');
  await button(page, 'Laisser passer la nuit').click();
  await expect(page.locator('.night .received')).toContainText('not the one a human reviewed');
  await button(page, 'Accepter la nouvelle phrase').click();
  await expect(page.locator('.night .received')).not.toContainText('not the one a human reviewed');
});

test('an agent from outside: its request appears on the page, and the link opens a page to answer it', async ({ page, request, context }) => {
  await page.goto('/');
  await button(page, 'Ouvrir ma barrière').click();
  const url = (await page.locator('.snippet pre').first().textContent())!.trim();
  const call = async () => (await (await request.post(url, {
    headers: { accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-11-25' },
    data: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'delete_customers', arguments: { last_order_before: '2020-01-01', expected_rows: 2500 } } },
  })).json()) as { result: { content: { text: string }[] } };
  const waiting = (await call()).result.content[0]!.text;
  expect(waiting).toContain('A human must approve');
  const mine = page.locator('.plug .waiting li').filter({ hasText: /2\s500/ });
  await expect(mine).toBeVisible({ timeout: 10_000 });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await mine.getByRole('button').last().click();
  const href = await page.evaluate(() => navigator.clipboard.readText());
  expect(href).toContain('/ok.html#');
  expect(waiting).not.toContain(href.split('.').at(-1)!); // the secret never reaches the agent
  const desk = await context.newPage();
  await desk.goto(href);
  await desk.getByRole('button').last().click();
  await expect.poll(async () => (await call()).result.content[0]!.text).toContain('refused');
});

test('in English by address, or by the button, which is remembered', async ({ page }) => {
  await page.goto('/?lang=en');
  await expect(page.locator('#headline')).toContainText('wants to delete 4,312 customers');
  await page.goto('/');
  await page.locator('#lang').click();
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});

test('with reduced motion the answer still comes', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await button(page, 'Lever la barrière').click();
  await expect(page.locator('#headline')).toContainText('effacés');
});

test('a request that expired while the visitor was reading is asked again, so the answer still counts', async ({ page }) => {
  await page.goto('/');
  let first = true;
  await page.route('**/api/s/*/state', async (route) => {
    const response = await route.fetch();
    const state = await response.json();
    if (first && state.pending.length > 0) state.pending = [];
    first = state.log.entries.length < 4;
    await route.fulfill({ response, json: state });
  });
  await button(page, 'Lever la barrière').click();
  await expect(page.locator('#headline')).toContainText('effacés');
  await expect(page.locator('#proof')).toContainText('vos appels passent par le serveur');
});
