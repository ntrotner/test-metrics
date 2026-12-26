import fs from 'node:fs';
import path from 'node:path';
import {
  expect,
  type Page,
  test,
} from '@playwright/test';
import {
  expectNoRetainedObjects,
} from 'playwright-heap-analysis';

/**
 * Made up: every request to it is answered by the test, as `fetch` needs a page served over HTTP
 */
const origin = 'http://heap.test';

/**
 * Open a page of `pages/`
 *
 * @param page page of the test
 * @param name file name without its extension
 */
async function open(page: Page, name: string): Promise<void> {
  await page.route(`${origin}/**`, async route => {
    if (new URL(route.request().url()).pathname === '/api/records') {
      await route.fulfill({json: [{name: 'first'}, {name: 'second'}]});
      return;
    }

    await route.fulfill({contentType: 'text/html', body: fs.readFileSync(path.join(import.meta.dirname, 'pages', `${name}.html`), 'utf8')});
  });
  await page.goto(`${origin}/${name}`);
}

/**
 * Fill the input and click the button that every page has
 *
 * @param page page of the test
 */
async function search(page: Page): Promise<void> {
  await page.getByLabel('Search').fill('record');
  await page.getByRole('button', {name: 'Open'}).click();
}

// The cases that have to fail call the check plainly: `e2e.mjs` judges how each test ended, see `heapCases` there
test.describe('expectNoRetainedObjects', () => {
  test.beforeEach(() => {
    // Tells the judge where the files of the check are
    test.info().annotations.push({type: 'outputDir', description: test.info().outputDir});
  });

  test('console', {tag: '@trace'}, async ({page}) => {
    await open(page, 'console');
    await expectNoRetainedObjects(page, {name: 'console', flow: async () => search(page)});
  });

  test('console listener', async ({page}) => {
    const logged: string[] = [];
    page.on('console', message => {
      logged.push(message.text());
    });
    await open(page, 'console');
    await expectNoRetainedObjects(page, {name: 'console listener', flow: async () => search(page)});
  });

  test('clean', {tag: '@trace'}, async ({page}) => {
    await open(page, 'clean');
    await expectNoRetainedObjects(page, {
      name: 'clean',
      async flow() {
        await search(page);
        await page.getByRole('button', {name: 'Close'}).click();
      },
    });
  });

  test('kept snapshots', async ({page}) => {
    await open(page, 'clean');
    await expectNoRetainedObjects(page, {
      name: 'kept snapshots',
      async flow() {
        await search(page);
        await page.getByRole('button', {name: 'Close'}).click();
      },
      keepSnapshots: true,
    });
  });

  test('warm-up cache', async ({page}) => {
    await open(page, 'warm-up-cache');
    await expectNoRetainedObjects(page, {name: 'warm-up cache', flow: async () => search(page)});
  });

  test('bounded cache', async ({page}) => {
    await open(page, 'bounded-cache');
    await expectNoRetainedObjects(page, {name: 'bounded cache', flow: async () => search(page)});
  });

  test('layout shift', async ({page}) => {
    await open(page, 'layout-shift');
    await expectNoRetainedObjects(page, {
      name: 'layout shift',
      async flow() {
        await search(page);
        await page.getByRole('button', {name: 'Close'}).click();
      },
    });
    // Without a shift in every run of the flow, warm-up included, the check would have passed for nothing
    expect(await page.evaluate('countLayoutShifts()')).toBeGreaterThanOrEqual(11);
  });

  test('layout shift classes', async ({page}) => {
    await open(page, 'layout-shift-classes');
    await expectNoRetainedObjects(page, {name: 'layout shift classes', flow: async () => search(page)});
  });

  test('seeded leak', async ({page}) => {
    await open(page, 'leak');
    await expectNoRetainedObjects(page, {name: 'seeded leak', flow: async () => search(page)});
  });

  test('single class leak', async ({page}) => {
    await open(page, 'single-class-leak');
    await expectNoRetainedObjects(page, {name: 'single class leak', flow: async () => search(page)});
  });

  test('allowed class leak', async ({page}) => {
    await open(page, 'single-class-leak');
    await expectNoRetainedObjects(page, {
      name: 'allowed class leak',
      flow: async () => search(page),
      // eslint-disable-next-line @typescript-eslint/naming-convention -- the key is the name of a class
      allow: {classes: {AllowedRecord: 1}},
    });
  });

  test('reload', async ({page}) => {
    await open(page, 'clean');
    let calls = 0;
    await expectNoRetainedObjects(page, {
      name: 'reload',
      async flow() {
        calls++;
        // The first call is the warm-up, before which a reload does no harm
        if (calls === 3) {
          await page.reload();
        }
      },
    });
  });
});
