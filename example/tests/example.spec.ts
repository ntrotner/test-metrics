import { test, expect } from '@playwright/test';

const coverageOrigin = 'https://coverage.example';
const eventsUrl = 'https://events.example/';

const coverageFiles: Record<string, {contentType: string; body: string}> = {
  '/': {
    contentType: 'text/html',
    body: '<!doctype html><html><head><title>Coverage</title><link rel="stylesheet" href="/app.css"></head>'
      + '<body><h1 class="used">Coverage</h1><script src="/app.js"></script></body></html>',
  },
  '/app.js': {
    contentType: 'text/javascript',
    body: [
      'function renderGreeting() {',
      '  document.querySelector(".used").textContent = "Coverage loaded";',
      '}',
      'function neverCalled() {',
      '  const values = [1, 2, 3].map(value => value * 2);',
      '  document.body.dataset.unused = values.join(",");',
      '}',
      'renderGreeting();',
    ].join('\n'),
  },
  '/app.css': {
    contentType: 'text/css',
    body: '.used { color: rebeccapurple; }\n.never-matches { color: tomato; margin: 4px; }\n',
  },
};

// Runs first. Measured 2026-12-21 with this test moved after the GitHub test: its step had no coverage keys,
// as the reporter still waited 30 s on the stop of the GitHub test's last step, which came after that page closed
test('Coverage of a page with unused code', async ({ page }) => {
  await page.route(`${coverageOrigin}/**`, async route => {
    const file = coverageFiles[new URL(route.request().url()).pathname];
    if (file === undefined) {
      await route.fulfill({ status: 404 });
      return;
    }
    await route.fulfill({ status: 200, contentType: file.contentType, body: file.body });
  });

  await test.step('Load page with unused code', async () => {
    // The port mode starts the step from the reporter process, whose CSS domain has to be enabled before the stylesheet loads
    await new Promise(resolve => setTimeout(resolve, 2000));
    await page.goto(`${coverageOrigin}/`);
    await expect(page.locator('.used')).toHaveText('Coverage loaded');
  });

  // The port mode stops the step from the reporter process, so the page has to outlive the step
  await new Promise(resolve => setTimeout(resolve, 5000));
});

// Runs on a routed page after the pause of the coverage test. Measured 2026-12-25 with this step at the end of the GitHub
// test: its measurement began up to 4.8 s into the step, as the reporter first finished the stop of the step before on the
// live page, and at times after the console message and the error, which were then missing from the event file
test('Events of a page', async ({ page }) => {
  await page.route(eventsUrl, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Events</title>' }));

  await test.step('Log console, error, navigation and request events', async () => {
    // The reporter does not await the observers, so events right at the start of a step can precede its measurement
    await new Promise(resolve => setTimeout(resolve, 2000));
    await page.goto(eventsUrl);
    await page.evaluate(() => {
      console.error('Example console error');
      setTimeout(() => {
        throw new Error('Example uncaught error');
      }, 0);
    });
    await page.evaluate(async () => {
      await fetch(location.href, { method: 'HEAD' });
    });
    // Likewise, give the last events time to arrive before the step ends
    await page.waitForTimeout(1000);
  });

  // As in the coverage test, the page has to outlive the step
  await new Promise(resolve => setTimeout(resolve, 5000));
});

test('Navigate GitHub profile tabs', async ({ page }) => {
  // Measured 2026-12-21 without this timeout: 17.3 s without the coverage observer, 17.6 s with `coverage({css: false})`,
  // but 33.5 s and a timeout with `coverage()`, whose CSS rule usage tracking of this live page slows every step
  test.setTimeout(120_000);
  // The same slowdown delays the navigations: measured 2026-12-24, 3 of 4 runs still had the old URL after the default 5 s
  const expectSlowPage = expect.configure({ timeout: 30_000 });

  await test.step('Open profile', async () => {
    await page.goto('https://github.com/ntrotner');
    await expectSlowPage(page).toHaveTitle(/ntrotner/i);
    await expectSlowPage(page).toHaveURL(/github\.com\/ntrotner\/?$/);
  });

  await test.step('Go to Repositories tab', async () => {
    await new Promise(resolve => setTimeout(resolve, 5000));
    await page.getByRole('link', { name: 'Repositories' }).click();
    await expectSlowPage(page).toHaveURL(/tab=repositories/);
  });

  await new Promise(resolve => setTimeout(resolve, 5000));

  await test.step('Go to Stars tab', async () => {
    await page.getByRole('link', { name: 'Stars' }).click();
    await expectSlowPage(page).toHaveURL(/tab=stars/);
  });

  await test.step('Go to Packages tab (if available)', async () => {
    const packagesLink = page.getByRole('link', { name: 'Packages' });
    if (await packagesLink.isVisible()) {
      await packagesLink.click();
      await expectSlowPage(page).toHaveURL(/tab=packages/);
    }
  });

  await new Promise(resolve => setTimeout(resolve, 5000));

  await test.step('Return to Overview', async () => {
    const overviewLink = page.getByRole('link', { name: 'Overview' });
    if (await overviewLink.isVisible()) {
      await overviewLink.click();
    } else {
      await page.goto('https://github.com/ntrotner');
    }
    await expectSlowPage(page).toHaveURL(/github\.com\/ntrotner(\/)?(\?.*)?$/);
  });

  // The port mode stops the step from the reporter process, so the page has to outlive the step
  await new Promise(resolve => setTimeout(resolve, 5000));
});
