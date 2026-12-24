import {test, expect} from '@playwright/test';

// Offline, so the shards measure the same page on every run
test('Render the checkout page', async ({page}) => {
  await test.step('Render checkout', async () => {
    await page.setContent('<main><h1>Checkout</h1><ul>' + '<li>Entry</li>'.repeat(500) + '</ul></main>');
    await expect(page.getByRole('heading', {name: 'Checkout'})).toBeVisible();
  });
});
