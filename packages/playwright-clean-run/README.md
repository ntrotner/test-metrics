# playwright-clean-run

> Fail a Playwright test that passes its assertions while its page logs an error, does not catch one, or sends requests that fail or are needless.

**Not released yet.** The package is not on npm; the name is a proposal.

It exports one `test`, which needs no reporter, no config and no remote debugging port. The source is in the [test-metrics repository](https://github.com/ntrotner/test-metrics/tree/main/packages/playwright-clean-run).

## Requirements

- Node.js `>= 22`
- `@playwright/test` `>=1.50.0 <2.0.0`
- Chromium. A passed test in Firefox or WebKit fails until the check is turned off for it.

The package is ESM-only (`"type": "module"`).

## Usage

```ts
import {test} from 'playwright-clean-run';

test('opens the shop', async ({page}) => {
  // Fails, although it has no failing assertion
  await page.setContent('<img src="https://shop.test/logo.png"><script>console.error("The cart is broken")</script>');
});
```

Combine it with your own `test` with `mergeTests(yourTest, test)` of `@playwright/test`.

A test that passes then fails on everything its pages, popups included, do wrong:

- `console-error` and `page-error`: console errors and uncaught errors.
- `http-error`: responses with a status from 400 on.
- `request-failed`: requests without a response, except those the page or a navigation gave up (`net::ERR_ABORTED`).
- `duplicate-get`: a GET of `fetch` or `XMLHttpRequest` that starts while the same page still waits for the response of the same URL, query included. Polling one request after the other is fine.

It also fails if its context loaded no page or sent no request, as nothing was checked then. A test that fails on its own, is skipped or is expected to fail is left alone.

`cleanRun: false` turns the check off, with `test.use({cleanRun: false})` or in `use` of the config or a project (`defineConfig<CleanRunTestOptions>`).

## What it prints

Messages are cut to their first line, and masked before that: URLs lose their query, hash and credentials, the origin of the app is dropped, and tokens, values of keys like `password`, cookies, email addresses and everything that looks like an identifier are replaced. So two errors that differ only in an id count as the same one. Traces, screenshots, videos and the `error-context.md` of Playwright are not masked.
