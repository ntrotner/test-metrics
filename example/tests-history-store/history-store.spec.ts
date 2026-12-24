import {test, expect} from './fixtures';

// Without network, so the second run always has a baseline to compare against
test('Render a page compared against the stored history', async ({page}) => {
  await test.step('Render the page', async () => {
    await page.setContent('<main><h1>History store</h1></main>');
    await expect(page.getByRole('heading', {name: 'History store'})).toBeVisible();
  });
});
