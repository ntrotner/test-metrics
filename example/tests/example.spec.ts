import { test, expect } from '@playwright/test';

const coverageOrigin = 'https://coverage.example';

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

// Runs first: the reporter waits 30 s on the stop of the GitHub test's last step, which comes after its page closed,
// so a coverage step after it is measured once its page is gone and reports no coverage keys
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

test('Navigate GitHub profile tabs', async ({ page }) => {
  // The coverage observer's CSS rule tracking takes about 2 s to start and 4 s to stop on this live page at every step,
  // which takes the test to about 32-39 s, past the default 30 s
  test.setTimeout(120_000);

  await test.step('Open profile', async () => {
    await page.goto('https://github.com/ntrotner');
    await expect(page).toHaveTitle(/ntrotner/i);
    await expect(page).toHaveURL(/github\.com\/ntrotner\/?$/);
  });

  await test.step('Go to Repositories tab', async () => {
    await new Promise(resolve => setTimeout(resolve, 5000));
    await page.getByRole('link', { name: 'Repositories' }).click();
    await expect(page).toHaveURL(/tab=repositories/);
  });

  await new Promise(resolve => setTimeout(resolve, 5000));

  await test.step('Go to Stars tab', async () => {
    await page.getByRole('link', { name: 'Stars' }).click();
    await expect(page).toHaveURL(/tab=stars/);
  });

  await test.step('Go to Packages tab (if available)', async () => {
    const packagesLink = page.getByRole('link', { name: 'Packages' });
    if (await packagesLink.isVisible()) {
      await packagesLink.click();
      await expect(page).toHaveURL(/tab=packages/);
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
    await expect(page).toHaveURL(/github\.com\/ntrotner(\/)?(\?.*)?$/);
  });
});
