import http from 'node:http';
import {
  expect,
  mergeTests,
  test as base,
  type Page,
} from '@playwright/test';
import {
  open,
} from './open-page';
import {
  test,
} from 'playwright-clean-run';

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

// Their baselines are committed in `clean-run.spec.ts-clean-run/`
test('known entries pass', async ({page}) => {
  await open(page, 'known-entries');
  await expect(page).toHaveTitle('done');
});

test('malformed baseline', async ({page}) => {
  await open(page, 'clean');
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

/**
 * Open the page `seeded`, which logs an error, gets a 404 and sends the same GET twice at once
 *
 * @param page page of the test
 */
async function openSeeded(page: Page): Promise<void> {
  await open(page, 'seeded');
  await expect(page).toHaveTitle('done');
}

test('ignored by the config @ignoring', async ({page}) => {
  await open(page, 'console-error');
});

test.describe('ignoring something else', () => {
  test.use({cleanRun: {ignore: {url: ['/other', 'The cart'], message: ['/missing', /checkout/]}}});

  // `use` of the project `ignoring` is replaced as a whole, so its pattern does not count here
  test('unrelated ignore @ignoring', async ({page}) => {
    await openSeeded(page);
  });
});

test.describe('ignoring everything the page does wrong', () => {
  test.use({cleanRun: {ignore: {url: ['/missing', /^\/clean$/g], message: ['The cart is broken']}}});

  test('all ignored', async ({page}) => {
    await openSeeded(page);
  });

  test('ignored but failed', async ({page}) => {
    await openSeeded(page);
    throw new Error('the assertion of the test');
  });
});

test.describe('ignoring secrets', () => {
  test.use({cleanRun: {ignore: {url: [':id'], message: ['api.clean-run.test', 'masked', '[jwt]', 'no session']}}});

  test('secrets ignored', async ({page}) => {
    await open(page, 'secrets');
    await expect(page).toHaveTitle('done');
  });
});

test.describe('ignoring every URL', () => {
  test.use({cleanRun: {ignore: {url: ['/']}}});

  test('catch-all URL', () => {
    throw new Error('the test has to fail before it starts');
  });
});

test.describe('ignoring every message', () => {
  test.use({cleanRun: {ignore: {message: ['The cart', /.*/]}}});

  test('catch-all message', () => {
    throw new Error('the test has to fail before it starts');
  });
});

test.describe('checking warnings', () => {
  test.use({cleanRun: {extraKinds: ['console-warning']}});

  test('warning', async ({page}) => {
    await open(page, 'clean');
  });
});

/**
 * Open the page `third-party`, which warns and sends requests to three other origins
 *
 * @param page page of the test
 */
async function openThirdParty(page: Page): Promise<void> {
  await open(page, 'third-party');
  await expect(page).toHaveTitle('done');
}

test('third party unchecked', async ({page}) => {
  await openThirdParty(page);
});

test.describe('checking warnings and hosts', () => {
  test.use({cleanRun: {extraKinds: ['console-warning', 'unexpected-host']}});

  test('third party', async ({page}) => {
    await openThirdParty(page);
  });
});

test.describe('checking hosts', () => {
  test.use({cleanRun: {extraKinds: ['unexpected-host']}});

  // The page itself goes to the other origin, which makes it one of the app
  test('visited origin', async ({page}) => {
    await open(page, 'clean');
    await page.goto('http://other.test/clean');
  });
});

test.describe('ignoring warnings and hosts', () => {
  test.use({
    cleanRun: {
      extraKinds: ['console-warning', 'unexpected-host'],
      ignore: {url: ['http://cdn.clean-run.test/', 'http://frame.clean-run.test/', ':id'], message: ['masked']},
    },
  });

  test('extra kinds ignored', async ({page}) => {
    await openThirdParty(page);
  });
});

test.describe('checking an unknown kind', () => {
  // @ts-expect-error -- a config in JavaScript can hold a misspelled kind
  test.use({cleanRun: {extraKinds: ['console-warnings']}});

  test('unknown kind', () => {
    throw new Error('the test has to fail before it starts');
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
