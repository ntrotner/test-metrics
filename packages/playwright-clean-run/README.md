# playwright-clean-run

> Fail a Playwright test that passes its assertions while its page logs an error, does not catch one, or sends requests that fail or are needless.

**Not released yet.** The package is not on npm; the name is a proposal.

It exports one `test`, which compares what went wrong in the page with a committed baseline and fails on everything new. It needs no reporter, no config and no remote debugging port. The source is in the [test-metrics repository](https://github.com/ntrotner/test-metrics/tree/main/packages/playwright-clean-run).

## Requirements

- Node.js `>= 22`
- `@playwright/test` `>=1.50.0 <2.0.0`
- Chromium. A passed test in Firefox or WebKit fails until the check is [turned off](#turn-it-off) for it.

The package is ESM-only (`"type": "module"`).

## Install

Once it is released, under the proposed name:

```bash
npm install --save-dev playwright-clean-run
```

Until then, install the tarball that `pnpm pack` writes in `packages/playwright-clean-run/` of the repository, after `pnpm run build` at its root.

## Usage

This test is complete. Its assertion passes, but the test fails:

```ts
// shop.spec.ts
import {expect} from '@playwright/test';
import {test} from 'playwright-clean-run';

test('opens the shop', async ({page}) => {
  // Your test opens its own page here, e.g. with page.goto()
  await page.setContent(`
    <h1>Shop</h1>
    <img src="https://shop.test/logo.png">
    <script>console.error('The cart is broken');</script>
  `);

  await expect(page.getByRole('heading')).toHaveText('Shop');
});
```

```text
Error: The test passed, but its page produced new entries (2):
  console-error  The cart is broken
  request-failed  GET https://shop.test/logo.png net::ERR_NAME_NOT_RESOLVED
To accept them, run this test locally with UPDATE_CLEAN_RUN_BASELINE=1 and review the baseline diff.
```

`expect` comes from `@playwright/test`; this package only exports `test`.

If your specs already have a `test` with fixtures of their own, combine the two with `mergeTests`:

```ts
// fixtures.ts
import {mergeTests, test as base} from '@playwright/test';
import {test as cleanRun} from 'playwright-clean-run';

const app = base.extend<{shopName: string}>({
  shopName: 'Shop',
});

export const test = mergeTests(app, cleanRun);
export {expect} from '@playwright/test';
```

`withPerformance` of `playwright-performance-reporter` goes outermost, around the result of `mergeTests`.

### Watch further contexts

Only the `context` of the test is checked by itself. Pass a context you create with `browser.newContext()` to the fixture `watchContext`, right after you created it:

```ts
// shared-cart.spec.ts
import {expect} from '@playwright/test';
import {test} from 'playwright-clean-run';

test('shares the cart', async ({browser, page, watchContext}) => {
  const guest = await browser.newContext();
  watchContext(guest);
  const guestPage = await guest.newPage();

  await page.setContent('<h1>Cart</h1>');
  await guestPage.setContent(`
    <h1>Shared cart</h1>
    <img src="https://shop.test/logo.png">
    <script>console.error('The shared cart is broken');</script>
  `);

  await expect(page.getByRole('heading')).toHaveText('Cart');
  await expect(guestPage.getByRole('heading')).toHaveText('Shared cart');
  await guest.close();
});
```

```text
Error: The test passed, but its page produced new entries (2):
  console-error  The shared cart is broken
  request-failed  GET https://shop.test/logo.png net::ERR_NAME_NOT_RESOLVED
To accept them, run this test locally with UPDATE_CLEAN_RUN_BASELINE=1 and review the baseline diff.
```

A watched context is judged together with the `context` of the test: the same options, [custom checks](#custom-checks) and baseline, and an entry of both counts once. It still counts if you close it before the test ends. Watching a context twice, or the `context` of the test, changes nothing.

`watchContext` is synchronous and works in the test, in `beforeEach`, `afterEach` and in test-scoped fixtures, not in `beforeAll`. It throws:

- **If a page of the context already left `about:blank`**, as what happened before is lost:

  ```text
  Error: watchContext() of playwright-clean-run has to be called before a page of the context leaves about:blank, as what happened before is lost. Call it right after browser.newContext().
  ```

- **After the test was judged**, also for a context it watched before:

  ```text
  Error: watchContext() of playwright-clean-run was called after the test was judged. Call it during the test whose context it is.
  ```

**A context that several tests share** has to be watched in each of them, as a test stops listening once it is judged. That only works as long as its pages are at `about:blank`: once one of them left it, the next test is rejected. Create the context per test instead.

## Observe first

An existing suite may have many findings. With `cleanRun: {observe: true}` they are reported, but fail no test:

```ts
// shop.spec.ts
import {expect} from '@playwright/test';
import {test} from 'playwright-clean-run';

test.use({cleanRun: {observe: true}});

test('opens the shop', async ({page}) => {
  await page.setContent(`
    <h1>Shop</h1>
    <img src="https://shop.test/logo.png">
    <script>console.error('The cart is broken');</script>
  `);

  await expect(page.getByRole('heading')).toHaveText('Shop');
});
```

The test passes and prints:

```text
[PerformanceLogger] [2026-12-27T02:19:38.859Z] [warning] New entries observed (2), not failing the test:
  console-error  The cart is broken
  request-failed  GET https://shop.test/logo.png net::ERR_NAME_NOT_RESOLVED
```

It also gets the annotation `clean-run-observed` with the same text from `New entries observed` on, which the HTML and the JSON report show. To observe the whole suite, set the option in `use` of the [config](#options).

- **Only new entries are softened.** A test that loaded no page or sent no request, a browser other than Chromium, a malformed baseline, a mistake in the options and a [broken custom check](#mistakes-in-a-check) still fail.
- **Accepted entries are not reported**, as the baseline is still read.
- **No baseline is written or deleted**, also not with `UPDATE_CLEAN_RUN_BASELINE=1`, which is then not refused in CI either. Turn `observe` off to [accept](#accept-a-baseline) what is left.
- **A test that fails on its own** reports nothing.

Turn `observe` off once the findings are fixed, ignored or accepted. Until then the check stops nothing new.

## What it reports

A test that passes fails on everything the pages of its `context` and of the contexts it [watches](#watch-further-contexts), popups included, do wrong:

| Kind | What it is |
|------|------------|
| `console-error` | A `console.error()`. Chrome's own "Failed to load resource" is skipped, as the response is reported already. |
| `page-error` | An uncaught error or unhandled rejection. |
| `http-error` | A response with a status from 400 on. |
| `request-failed` | A request without a response, except those the page or a navigation gave up (`net::ERR_ABORTED`). |
| `duplicate-get` | A GET of `fetch` or `XMLHttpRequest` that starts while the same page still waits for the response of the same URL, query included. Polling one request after the other is fine. |

It also fails if all these contexts together loaded no page or sent no request, as nothing was checked then. A test that fails on its own, is skipped or is expected to fail (`test.fail()`) is left alone.

### Opt-in kinds

These are off by default. A test checks them if [`extraKinds`](#options) names them:

| Kind | What it is |
|------|------------|
| `console-warning` | A `console.warn()`, also of an iframe, a popup or a worker. Warnings that Chrome prints itself, e.g. about a deprecated API, are skipped, as they differ between its versions. |
| `unexpected-host` | An HTTP(S) request to another origin than the app's, also if it succeeds. Requests of iframes and the hops of a redirect count too. |

**The origins of the app** are the one of `baseURL` and the one of every document that the main frame of a page loaded during the test, popups and [watched contexts](#watch-further-contexts) included. The origin of an iframe is not one of them. The test is judged when it ends, so it does not matter whether the request or the document came first. If there is no such origin, e.g. as the page only got its content from `page.setContent()`, every requested origin is reported.

```ts
// coupon.spec.ts
import {expect} from '@playwright/test';
import {test} from 'playwright-clean-run';

test.use({cleanRun: {extraKinds: ['console-warning', 'unexpected-host']}});

test('shows the coupon', async ({page}) => {
  // Stands in for the server of a third party
  await page.route('https://stats.test/**', route => route.fulfill({contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>'}));
  await page.setContent(`
    <h1>Coupon</h1>
    <img src="https://stats.test/pixel.svg?visitor=42">
    <script>console.warn('The coupon API is deprecated');</script>
  `);

  await expect(page.getByRole('heading')).toHaveText('Coupon');
});
```

```text
Error: The test passed, but its page produced new entries (2):
  console-warning  The coupon API is deprecated
  unexpected-host  https://stats.test
To accept them, run this test locally with UPDATE_CLEAN_RUN_BASELINE=1 and review the baseline diff.
```

A baseline may hold an opt-in kind that its test does not enable. Like every accepted entry that does not occur, it does not fail the test, and the next update removes it.

## Custom checks

A check of your own finds what the built-in kinds do not know. You name it in the option `cleanRunChecks`, and what it reports fails a passing test like a built-in entry, with the same masking, baseline, [`ignore`](#ignore) and [`observe`](#observe-first).

A check is a function that adds listeners to the context and reports what they find:

```ts
// checks.ts
import type {CleanRunCheck} from 'playwright-clean-run';

export const deprecatedApi: CleanRunCheck = (context, report) => {
  context.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/v1/')) {
      report({url: request.url(), detail: 'use /v2 instead'});
    }
  });
};

export const deprecationLog: CleanRunCheck = (context, report) => {
  context.on('console', message => {
    if (message.text().startsWith('Deprecated:')) {
      report({message: message.text(), page: message.page()});
    }
  });
};
```

```ts
// price.spec.ts
import {expect} from '@playwright/test';
import {test} from 'playwright-clean-run';
import {deprecatedApi, deprecationLog} from './checks';

test.use({
  baseURL: 'https://shop.test',
  cleanRunChecks: {
    'shop:deprecated-api': deprecatedApi,
    'shop:deprecation-log': deprecationLog,
  },
});

test('shows the price', async ({page}) => {
  // Stands in for the server of the shop
  await page.route('https://shop.test/**', route => route.fulfill({contentType: 'text/html', body: '<h1>Shop</h1>'}));
  await page.route('https://shop.test/v1/**', route => route.fulfill({json: {price: 12}}));
  await page.goto('/');
  await page.evaluate(async () => {
    console.info('Deprecated: <old-price> of item 48213, use <price>');
    const response = await fetch('/v1/items/48213/price?session=3f2a9c1b');
    const {price} = await response.json();
    document.querySelector('h1')!.textContent = `Price: ${price}`;
  });

  await expect(page.getByRole('heading')).toHaveText('Price: 12');
});
```

```text
Error: The test passed, but its page produced new entries (2):
  shop:deprecated-api  /v1/items/:id/price use /v2 instead
  shop:deprecation-log  Deprecated: <old-price> of item :id, use <price>
To accept them, run this test locally with UPDATE_CLEAN_RUN_BASELINE=1 and review the baseline diff.
```

### Write a check

- **The name is the kind of its entries**: `namespace:kind`, with lowercase letters, digits and `-` on both sides of the one colon. It is printed and written as it is.
- **It is called once per context**, for the `context` of the test and for each one you [watch](#watch-further-contexts), before the test or `watchContext` goes on. Listen on the context, which also gets the events of its later pages. A check that needs the pages themselves also has to go through `context.pages()`: a watched context may have a blank page already, and a persistent context always has one, for which no `page` event comes.
- **It has to be synchronous.** Its listeners may be async, but a report that comes after the test was judged is dropped.
- **Its listeners must not throw.** Playwright prints such an error as it is, unmasked, and the test fails with it. Never put data of the page into an error, and handle the rejections of an async listener.
- **Report as little as possible, in a stable text.** What you report ends up in a committed file, and the masking only knows [some shapes of secrets](#what-it-prints-and-writes). Report no text of the page if a fixed `detail` says enough, and no durations or counts, as they are a new entry in every run.

A check only adds findings. A test whose pages loaded nothing still fails, whatever its checks report.

### What `report()` stores

| Finding | Stored text | `ignore` list |
|---------|-------------|---------------|
| `{message}` | The first line of the masked message | `message` |
| `{url, detail?}` | The masked URL, then the first line of the masked `detail` | `url`, which is matched against the URL alone |

- **Pass `page` or set `baseURL`** to have URLs of the app stored as their path, so a baseline fits every environment. `page` stands for the origin of the document it shows at that moment, so the request that loads its first document keeps the full URL without a `baseURL`.
- **A relative `url` has to start with `/`, `./` or `../`.** Other text that is no URL is stored as `[url]`, also one with a colon like `error: no price`. A `data:`, `blob:`, `file:`, `about:`, `mailto:`, `javascript:` or `chrome-extension:` URL is stored as its scheme alone, one with any other scheme but `http:`, `https:`, `ws:` and `wss:` as `[url]`.

### Mistakes in a check

A mistake in the option fails the test before it starts:

```text
TypeError: `cleanRunChecks` has to be an object of check functions named like 'shop:price'
TypeError: The name 'Shop:price' in `cleanRunChecks` is not `namespace:kind` with lowercase letters, digits and '-' on both sides
TypeError: The check 'shop:price' in `cleanRunChecks` is not a function
```

A broken check fails a test that passed, once it is judged. Its findings are incomplete, so the test then compares and writes no baseline, and `observe` does not soften the failure:

```text
Error: The check 'shop:price' in `cleanRunChecks` threw an error. It is not shown, as it may hold data of the page.
Error: The check 'shop:price' in `cleanRunChecks` returned a promise. A check has to be synchronous; its listeners may be async.
Error: The check 'shop:price' in `cleanRunChecks` reported a finding it cannot use: give either a string `message`, or a string `url` with an optional string `detail`. What it passed is not shown.
```

If several checks are broken, the error has one line for each problem.

## Options

There are two options. Set them in `test.use()`, or in `use` of the config or a project:

- `cleanRun: false | {ignore?: {url?, message?}, extraKinds?, observe?}`, on by default
- `cleanRunChecks: {'namespace:kind': check}`, your [custom checks](#custom-checks), none by default

```ts
// playwright.config.ts
import {defineConfig, devices} from '@playwright/test';
import type {CleanRunTestOptions} from 'playwright-clean-run';
import {deprecatedApi} from './checks';

export default defineConfig<CleanRunTestOptions>({
  use: {
    cleanRun: {ignore: {url: ['https://ads.test/']}},
    cleanRunChecks: {'shop:deprecated-api': deprecatedApi},
  },
  projects: [
    {name: 'chromium', use: {...devices['Desktop Chrome']}},
    {name: 'firefox', use: {...devices['Desktop Firefox'], cleanRun: false}},
  ],
});
```

The types `CleanRunOptions` (the object of `cleanRun`), `CleanRunCheck` (a check) and `CleanRunTestOptions` (`{cleanRun, cleanRunChecks}`, for `defineConfig`) are exported.

`extraKinds` is a list of [opt-in kinds](#opt-in-kinds), empty by default. Anything else in it, like a misspelled kind, fails the test before it starts.

`observe` is `false` by default; `true` [only reports](#observe-first) new entries. Anything but a boolean, like the text `'true'`, fails the test before it starts.

**A value replaces the one before.** `test.use()` replaces the `cleanRun` of the config as a whole. A `test.use()` with only `ignore` also drops the `extraKinds` and `observe` of the config, and `{observe: true}` alone drops its `ignore` and `extraKinds`, so repeat them. In the same way, `cleanRunChecks` in `test.use()` replaces all checks of the config, and `{}` turns them off. The two options do not touch each other.

### Turn it off

Set `cleanRun: false` for:

- **Projects in Firefox or WebKit**, as above.
- **Tests that load no page**, like API tests. The check is a fixture on `context`, so such a test still launches a browser, even with `cleanRun: false`. Import `test` from `@playwright/test` there to avoid that.

`watchContext` then does nothing and never throws, so a test that calls it runs in every project. `cleanRunChecks` is neither checked nor called.

### Ignore

Entries that differ from run to run, or that are none of your business, can be ignored. Nothing is ignored by default.

- `url` is matched against the URL of `http-error`, `request-failed`, `duplicate-get` and `unexpected-host`, `message` against the text of `console-error`, `page-error` and `console-warning`. An entry of a [custom check](#what-report-stores) is matched by `url` if it was reported with one, by `message` otherwise. Both are matched as the failure message shows them, i.e. [masked](#what-it-prints-and-writes): `/items/:id`, not `/items/42`.
- The URL of an `unexpected-host` is its origin with a slash at the end, so `'https://ads.test/'` ignores that host, but not `https://ads.test.example`. The same pattern also ignores the failed requests to it.
- A string is searched literally, a `RegExp` anywhere in the text.
- A pattern that matches everything, like `''`, `/.*/` or the URL `'/'`, fails the test before it starts.
- Ignored entries are never written to a baseline. A test that ignores any prints `N entries ignored` and gets the annotation `clean-run-ignored` with the same text, without naming them.

The lists of the config and of `test.use()` are not merged, as [a value replaces the one before](#options). Keep shared patterns in an array and spread it:

```ts
// checkout.spec.ts
import {expect} from '@playwright/test';
import {test} from 'playwright-clean-run';

// In a project, export this from a file that the config imports as well
const sharedUrls = ['https://ads.test/'];

test.use({
  cleanRun: {
    ignore: {
      url: [...sharedUrls, /\.map$/],
      message: ['ResizeObserver loop'],
    },
  },
});

test('checks out', async ({page}) => {
  await page.setContent(`
    <h1>Checkout</h1>
    <img src="https://ads.test/banner.png">
    <script>console.error('ResizeObserver loop limit exceeded');</script>
  `);

  await expect(page.getByRole('heading')).toHaveText('Checkout');
});
```

## Accept a baseline

Entries you cannot fix yet are accepted per test and project. Run the test locally with `UPDATE_CLEAN_RUN_BASELINE=1`:

```bash
UPDATE_CLEAN_RUN_BASELINE=1 npx playwright test shop.spec.ts
```

This writes the entries to `<spec file>-clean-run/<title>-<hash>-<project>.json` next to the spec file, or deletes the file if there are none left:

```json
{
  "version": 1,
  "entries": [
    {
      "kind": "console-error",
      "text": "The cart is broken"
    },
    {
      "kind": "request-failed",
      "text": "GET https://shop.test/logo.png net::ERR_NAME_NOT_RESOLVED"
    }
  ]
}
```

**Commit the file and review its diff like code.** Each added line is an error or a needless request that no test fails on from then on. Ask why it is accepted instead of fixed, and check that it holds nothing secret, as the git history keeps it. A removed line is usually a fix; check that it is not only ignored now.

- The hash covers the titles of the groups and the test and the name of the project, so renaming one of them starts with an empty baseline. The old file stays until you delete it.
- `--update-snapshots` never writes a baseline, and `UPDATE_CLEAN_RUN_BASELINE=1` is refused with an error when `CI` is set to anything.
- A test that fails, is skipped, observed nothing or runs with [`observe`](#observe-first) writes nothing. Neither does one with a [broken custom check](#mistakes-in-a-check).
- An accepted entry that no longer occurs does not fail the test. The next update removes it. The same goes for the entries of a custom check that is no longer in `cleanRunChecks`.
- A file that cannot be read or is not a valid baseline fails the test instead of counting as empty.

## clean-run or the reporter's `eventLog`?

The [`eventLog`](https://github.com/ntrotner/test-metrics#chromium-observers) observer of `playwright-performance-reporter` records console messages, uncaught errors and requests too, and a [budget](https://github.com/ntrotner/test-metrics#configuration-reference) on `totalConsoleErrors` or `totalPageErrors` already fails the run on their number. If you use the reporter and want no errors at all, or no more than a fixed number, that is enough and you don't need this package.

This package adds:

- **Named entries against a baseline.** A count stays the same when one error is fixed and another one appears. Here the new one fails and is named, and the test itself fails instead of the run.
- **HTTP errors, failed requests and concurrent duplicate GETs**, which these two metrics don't count.
- **No reporter** to set up.

It has no counts: an accepted error that occurs a hundred times instead of once passes. Use a budget for that.

## What it prints and writes

Everything is masked before it is stored, printed or written, what a [custom check](#custom-checks) reports included, and a message is cut to its first line after that:

- URLs lose their query, hash and credentials, and the origin of the app is dropped.
- An `unexpected-host` is stored as its scheme, host and port only. Labels of the host that look like an identifier or a token become `:id`, as in `https://:id.cdn.test`; an IP address is kept.
- Segments of a path that look like an identifier or a token become `:id`, and so do such parts of a message. The name of a Chrome error, like `net::ERR_HTTP2_PROTOCOL_ERROR`, is kept.
- `Bearer` and `Basic` credentials, JSON web tokens, email addresses, cookies and the values of keys like `password` or `token` are replaced.

It rather masks too much than too little, so two errors that differ only in an id count as the same one.

**An error that a listener of a custom check throws is not masked**, as Playwright prints it itself.

**Playwright's own files are not masked.** Traces, screenshots, videos and the `error-context.md` of a failed test can hold the raw values, in `test-results/` and in the HTML report. Keep that in mind before you upload them from CI.

## Blind spots

A passed check is no proof that nothing went wrong. It does not see:

- **Anything new while `observe` is on.** It is only reported, so a test passes on any new entry as long as you leave it on.
- **How often an entry occurs.** Once accepted, it may occur any number of times.
- **Sequential refetches.** The same GET sent again after the first response is not reported, only a concurrent one.
- **A duplicate GET whose earlier one is aborted.** If the page aborts the earlier GET while both still wait for a response, the later one counts as its replacement and is not reported. That is meant for a page that aborts a request to send it again, but it also hides a real duplicate, e.g. when a component is removed and aborts its own `fetch`. An abort by a navigation doesn't hide the duplicate.
- **What the masking makes equal.** With `GET /items/:id 404` accepted, a new 404 of another item passes. A file name with a hash collapses as well: `/assets/main.3f2a9c1b.js` is `/assets/:id`, like every other hashed file in that folder. The text between a query and a later `&name=` in the same line is taken for a part of the query and dropped, and so is the text up to any later `&` if a query has no `=`, as in `/search?dear`.
- **What comes after the first line.** Two messages, or two details of a custom check, that differ only from their second line on are the same entry.
- **A third party that a page goes to.** If a redirect, a link or a popup takes the main frame of a page to another origin, `unexpected-host` counts that origin as the app for the whole test, requests before it included.
- **WebSockets.** `unexpected-host` only checks HTTP(S) requests.
- **Hosts that differ only in an identifier.** `https://3f2a1b9c4d.cdn.test` and `https://48213.cdn.test` are both `https://:id.cdn.test`, so accepting one accepts the other.
- **Contexts you create yourself** and don't pass to [`watchContext`](#watch-further-contexts).
- **What a context did before it was watched**, unless a page left `about:blank`: `page.setContent()`, requests and console messages of a page that is still blank, and pages that were closed already.
- **A watched context that saw nothing.** Whether anything was observed is decided on all contexts of the test together, so one that loaded no page passes next to one that did.
- **Requests of the `request` fixture, `page.request` or `context.request`.** Only what the pages send is observed.
- **An entry that a retry does not repeat.** With `retries`, a test that fails on a new entry and passes on the next attempt is flaky, and Playwright exits with 0. Run it with `--fail-on-flaky-tests` to fail on that too.
- **Events after the test was judged**, which happens after its `afterEach` hooks. An error that a timer throws later is missed. Wait in the test for what the page still does.

And it needs some care:

- **Secrets without a known shape** are not recognized: `login with hunter2 failed` is printed and written as it is, and so is a short code in a path like `/invite/abc123`. The same goes for what follows an unescaped space in the last parameter of a query, as in `/search?q=dear hunter2`, also if an `&` without a `name=` comes after it, and for a password in a URL that starts like a port, as in `https://ann:123 hunter2@host`. A label of a host, like the one of a customer in `https://acme.shop.test`, is written as it is too. Read a baseline before you commit it.
- **Custom checks report what you pass them.** Text of the page, names in the path of a URL, as in `/users/ann-lee`, and credentials that are escaped there, as in `/a/Bearer%20hunter2`, are written as they are.
- **A navigation that is still in flight when the test ends** is an `unexpected-host`, as its document has not loaded. Wait for it in the test.
- **Text that changes from run to run**, like a duration or a random name, is a new entry every time. [Ignore](#ignore) it, as accepting it doesn't help.
- **A new version may mask differently.** Accepted entries then no longer match and have to be accepted again.

## License

[MIT](LICENSE)
