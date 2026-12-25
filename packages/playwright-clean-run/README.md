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

## Baseline

Entries you cannot fix yet are accepted per test and project. Run the test locally with `UPDATE_CLEAN_RUN_BASELINE=1`, review the diff and commit it:

```bash
UPDATE_CLEAN_RUN_BASELINE=1 npx playwright test cart.spec.ts
```

The entries are written to `<spec file>-clean-run/<title>-<hash>-<project>.json` next to the spec file, or the file is deleted if there are none left. The hash covers the titles of the groups and the test and the name of the project, so renaming one of them starts with an empty baseline; the old file stays until you delete it.

- `--update-snapshots` never writes a baseline, and the variable is refused with an error when `CI` is set to anything.
- A test that fails, is skipped or observed nothing writes nothing.
- An accepted entry that no longer occurs does not fail the test.
- A file that cannot be read or is not a valid baseline fails the test instead of counting as empty.

## Ignore

Entries that differ from run to run, or that are none of your business, can be ignored in `test.use` or in `use` of the config or a project. Nothing is ignored by default.

```ts
test.use({
  cleanRun: {
    ignore: {
      url: ['https://ads.test/', /\.map$/],
      message: ['ResizeObserver loop'],
    },
  },
});
```

- `url` is matched against the URL of `http-error`, `request-failed` and `duplicate-get`, `message` against the text of `console-error` and `page-error`. Both are matched as the failure message shows them, i.e. masked: `/items/:id`, not `/items/42`.
- A string is searched literally, a `RegExp` anywhere in the text.
- A pattern that matches everything, like `''`, `/.*/` or the URL `'/'`, fails the test before it starts.
- `test.use` replaces the value of the config as a whole, the lists are not merged.
- Ignored entries are never written to a baseline. A test that ignores any prints `N entries ignored` and gets the annotation `clean-run-ignored` with the same text, without naming them.

## What it prints and writes

Messages are cut to their first line, and masked before that: URLs lose their query, hash and credentials, the origin of the app is dropped, and tokens, values of keys like `password`, cookies, email addresses and everything that looks like an identifier are replaced. So two errors that differ only in an id count as the same one. Traces, screenshots, videos and the `error-context.md` of Playwright are not masked.
