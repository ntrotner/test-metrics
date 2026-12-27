import http from 'node:http';
import {
  expect,
  mergeTests,
  test as base,
  type Page,
} from '@playwright/test';
import {
  customChecks,
} from './custom-checks';
import {
  open,
} from './open-page';
import {
  test,
  type CleanRunTestOptions,
} from 'playwright-clean-run';

/**
 * Name of the broken checks
 */
const priceKind = 'app:price';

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

test('second context', async ({page, browser, watchContext}) => {
  await open(page, 'clean');
  const second = await browser.newContext();
  watchContext(second);
  const secondPage = await second.newPage();
  // The relative URL only opens with the `baseURL` of the config
  await open(secondPage, 'console-error');
  await expect(secondPage).toHaveURL('http://clean-run.test/console-error');
  await second.close();
});

test('context closed early', async ({page, browser, watchContext}) => {
  const second = await browser.newContext();
  watchContext(second);
  const secondPage = await second.newPage();
  await open(secondPage, 'uncaught-error');
  await expect(secondPage).toHaveTitle('thrown');
  await second.close();
  await open(page, 'clean');
});

// A second listener would take every GET for a duplicate of itself
test('watched twice', async ({page, context, browser, watchContext}) => {
  const second = await browser.newContext();
  watchContext(context);
  watchContext(second);
  const secondPage = await second.newPage();
  await open(page, 'polling');
  await open(secondPage, 'polling');
  watchContext(context);
  watchContext(second);
  await expect(page).toHaveTitle('done');
  await expect(secondPage).toHaveTitle('done');
  await second.close();
});

test('watched twice with an error', async ({browser, watchContext}) => {
  const second = await browser.newContext();
  watchContext(second);
  watchContext(second);
  await open(await second.newPage(), 'console-error');
  await second.close();
});

test('own context only', async ({browser, watchContext}) => {
  const own = await browser.newContext();
  watchContext(own);
  await open(await own.newPage(), 'clean');
  await own.close();
});

test('watched with a blank page', async ({browser, watchContext}) => {
  const own = await browser.newContext();
  // Its page has done nothing yet
  const page = await own.newPage();
  watchContext(own);
  await open(page, 'console-error');
  await own.close();
});

test('watched late', async ({page, browser, watchContext}) => {
  await open(page, 'clean');
  const second = await browser.newContext();
  try {
    await open(await second.newPage(), 'console-error');
    watchContext(second);
  } finally {
    await second.close();
  }
});

test.describe('turned off for further contexts', () => {
  test.use({cleanRun: false});

  test('watch turned off', async ({browser, watchContext}) => {
    const second = await browser.newContext();
    await open(await second.newPage(), 'console-error');
    watchContext(second);
    await second.close();
  });
});

test.describe('observing', () => {
  test.use({cleanRun: {observe: true}});

  test('observed', async ({page}) => {
    await openSeeded(page);
  });

  test('observed secrets', async ({page}) => {
    await open(page, 'secrets');
    await expect(page).toHaveTitle('done');
  });

  test('observed no request', async ({page}) => {
    await page.setContent('<script>console.error("The cart is broken")</script>');
  });

  test('observed but failed', async ({page}) => {
    await openSeeded(page);
    throw new Error('the assertion of the test');
  });
});

test.describe('observing with a text', () => {
  // @ts-expect-error -- a config in JavaScript can hold a text
  test.use({cleanRun: {observe: 'true'}});

  test('observe not a boolean', () => {
    throw new Error('the test has to fail before it starts');
  });
});

/**
 * Open the page `custom-checks`, which logs a deprecation and sends a request to an old API
 *
 * @param page page of the test
 */
async function openCustomChecks(page: Page): Promise<void> {
  await open(page, 'custom-checks');
  await expect(page).toHaveTitle('done');
}

test('check of the config @checks', async ({page}) => {
  await openCustomChecks(page);
});

test.describe('checking with own checks', () => {
  test.use({cleanRunChecks: customChecks});

  test('custom checks', async ({page}) => {
    await openCustomChecks(page);
  });

  test('custom checks in a watched context', async ({page, browser, watchContext}) => {
    await open(page, 'clean');
    const second = await browser.newContext();
    watchContext(second);
    await openCustomChecks(await second.newPage());
    await second.close();
  });
});

test.describe('ignoring what own checks find', () => {
  test.use({cleanRunChecks: customChecks, cleanRun: {ignore: {url: [/^\/v1\/:id\/clean$/], message: ['Deprecated:']}}});

  test('custom checks ignored', async ({page}) => {
    await openCustomChecks(page);
  });
});

test.describe('observing what own checks find', () => {
  test.use({cleanRunChecks: customChecks, cleanRun: {observe: true}});

  test('custom checks observed', async ({page}) => {
    await openCustomChecks(page);
  });
});

/**
 * Checks whose name has an uppercase letter
 */
const misnamedChecks: CleanRunTestOptions['cleanRunChecks'] = Object.fromEntries([['App:price', () => {
  throw new Error('a check with an invalid name must not be called');
}]]);

test.describe('checking with an invalid name', () => {
  test.use({cleanRunChecks: misnamedChecks});

  test('invalid check name', () => {
    throw new Error('the test has to fail before it starts');
  });
});

test.describe('turned off with an invalid name', () => {
  test.use({cleanRun: false, cleanRunChecks: misnamedChecks});

  test('invalid check turned off', async ({page}) => {
    await open(page, 'console-error');
  });
});

test.describe('checking with a text', () => {
  // @ts-expect-error -- a config in JavaScript can hold a text
  test.use({cleanRunChecks: {[priceKind]: 'price'}});

  test('check not a function', () => {
    throw new Error('the test has to fail before it starts');
  });
});

// Both join their secret, as Playwright could print this source: `e2e.mjs` looks for the joined text
test.describe('checking with a check that throws', () => {
  test.use({
    cleanRunChecks: {
      [priceKind]() {
        throw new Error(['thrown', 'Secret4a'].join(''));
      },
    },
  });

  test('check that throws', async ({page}) => {
    await open(page, 'clean');
  });
});

test.describe('checking with an async check', () => {
  test.use({
    cleanRunChecks: {
      async [priceKind]() {
        throw new Error(['rejected', 'Secret5b'].join(''));
      },
    },
  });

  test('check that rejects', async ({page}) => {
    await open(page, 'clean');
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
