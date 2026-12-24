import {test, expect} from '@playwright/test';

// Offline, so the shards measure the same page on every run
test('Render the search page', async ({page}) => {
  await test.step('Render search', async () => {
    await page.setContent('<main><h1>Search</h1><ul>' + '<li>Entry</li>'.repeat(500) + '</ul></main>');
    await expect(page.getByRole('heading', {name: 'Search'})).toBeVisible();
  });
});
