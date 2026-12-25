import fs from 'node:fs';
import path from 'node:path';
import {
  expect,
  mergeTests,
  test as base,
  type Page,
} from '@playwright/test';
import {
  test,
} from 'playwright-clean-run';

/**
 * Open a page of `pages/`, which the test serves itself
 *
 * @param page page of the test
 * @param name file name without its extension
 */
async function open(page: Page, name: string): Promise<void> {
  await page.context().route('**/*', async route => {
    const file = path.join(import.meta.dirname, 'pages', `${path.basename(new URL(route.request().url()).pathname)}.html`);
    await (fs.existsSync(file) ? route.fulfill({contentType: 'text/html', body: fs.readFileSync(file, 'utf8')}) : route.fulfill({status: 404, body: 'missing'}));
  });
  await page.goto(`/${name}`);
}

test('clean', async ({page}) => {
  await open(page, 'clean');
});

test('console error @off', async ({page}) => {
  await open(page, 'console-error');
});

test('uncaught error', async ({page}) => {
  await open(page, 'uncaught-error');
  await expect(page).toHaveTitle('thrown');
});

test('not found', async ({page}) => {
  await open(page, 'not-found');
  await expect(page).toHaveTitle('404');
});

test('popup', async ({page}) => {
  await open(page, 'opens-popup');
  const popupPromise = page.waitForEvent('popup');
  await page.getByRole('heading').click();
  const popup = await popupPromise;
  await popup.waitForLoadState();
});

test('secrets', async ({page}) => {
  await open(page, 'secrets');
});

test('no page', () => {
  expect(1 + 1).toBe(2);
});

test('no request', async ({page}) => {
  await page.setContent('<h1>Shop</h1>');
});

test('failed', async ({page}) => {
  await open(page, 'console-error');
  throw new Error('the assertion of the test');
});

test('expected to fail', async ({page}) => {
  test.fail();
  await open(page, 'console-error');
  throw new Error('the assertion of the test');
});

test.describe('turned off', () => {
  test.use({cleanRun: false});

  test('off by test.use', async ({page}) => {
    await open(page, 'console-error');
  });
});

const merged = mergeTests(base.extend<{shop: Page}>({
  async shop({page}, use) {
    await open(page, 'clean');
    await use(page);
    // The page still counts while the fixtures of the user end
    await page.goto('/console-error');
  },
}), test);

merged('merged', async ({shop}) => {
  await expect(shop.getByRole('heading')).toHaveText('Shop');
});
