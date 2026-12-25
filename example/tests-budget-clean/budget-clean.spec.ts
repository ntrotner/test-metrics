import {test, expect} from './fixtures';

// Every rule of the config finds its metric in the test and the step
test('Render a page whose budgets are checked', async ({page}) => {
  await test.step('Render the page', async () => {
    await page.setContent('<main><h1>Budget clean</h1></main>');
    await expect(page.getByRole('heading', {name: 'Budget clean'})).toBeVisible();
  });
});
