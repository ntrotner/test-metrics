import {test, expect} from './fixtures';
import {recordBaseline} from '../performance-options.budget-failure';

// Passes on its own, without network, so only the budgets of the config fail the run
test('Render a page that exceeds the budget', async ({page}) => {
  await test.step('Render the page', async () => {
    await page.setContent('<main><h1>Budget failure</h1></main>');
    await expect(page.getByRole('heading', {name: 'Budget failure'})).toBeVisible();

    // Seeded regression: the committed baseline runs were recorded without it
    if (!recordBaseline) {
      await page.evaluate(() => {
        Object.assign(window, {retained: Array.from({length: 200_000}, (_, index) => ({index}))});
      });
    }
  });
});
