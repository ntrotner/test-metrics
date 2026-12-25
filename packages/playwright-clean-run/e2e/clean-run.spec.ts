import fs from 'node:fs';
import http from 'node:http';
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
    const {pathname} = new URL(route.request().url());
    if (pathname === '/hanging') {
      return;
    }

    if (pathname.startsWith('/refused')) {
      await route.abort('connectionrefused');
      return;
    }

    const file = path.join(import.meta.dirname, 'pages', `${path.basename(pathname)}.html`);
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

test('seeded', async ({page}) => {
  await open(page, 'seeded');
  await expect(page).toHaveTitle('done');
});

test('first page not found', async ({page}) => {
  await open(page, 'missing');
});

test('failed request', async ({page}) => {
  await open(page, 'failed-request');
  await expect(page).toHaveTitle('done');
});

test('polling', async ({page}) => {
  await open(page, 'polling');
  await expect(page).toHaveTitle('done');
});

test('left while loading', async ({page}) => {
  await open(page, 'hanging-request');
  await page.reload();
  // Another origin gets another process, which Chrome does not report the end of the request for
  await page.goto('http://other.test/hanging-request');
});

test('redirect', async ({page}) => {
  // Fulfilled responses are not redirected like those of a server
  const server = http.createServer(({url, headers}, response) => {
    const isRedirected = url === '/session' && headers.cookie === undefined;
    response.writeHead(isRedirected ? 302 : 200, isRedirected ? {location: '/session', 'set-cookie': 'known=1'} : {'content-type': 'text/html'});
    response.end('<title>redirect</title><script>fetch("/session").then(() => { document.title = "done"; })</script>');
  });
  await new Promise<void>(resolve => {
    server.listen(0, '127.0.0.1', resolve);
  });
  try {
    const address = server.address();
    await page.goto(`http://127.0.0.1:${typeof address === 'object' ? address?.port : ''}/`);
    await expect(page).toHaveTitle('done');
  } finally {
    server.closeAllConnections();
    server.close();
  }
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
  await expect(page).toHaveTitle('done');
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
