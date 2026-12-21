import { test, expect } from '@playwright/test';

test('Navigate GitHub profile tabs', async ({ page }) => {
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

  await test.step('Log console, error, navigation and request events', async () => {
    // The reporter does not await the observers, so events right at the start of a step can precede its measurement
    await page.waitForTimeout(1000);
    await page.goto('https://github.com/ntrotner');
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
});
