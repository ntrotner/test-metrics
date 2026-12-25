import {test, expect} from './fixtures';

// Passes on its own, without network, so only the unchecked budget rule of the config fails the run
test('Render a page whose budget checks nothing', async ({page}) => {
  await test.step('Render the page', async () => {
    await page.setContent('<main><h1>Budget unchecked</h1></main>');
    await expect(page.getByRole('heading', {name: 'Budget unchecked'})).toBeVisible();
  });
});
