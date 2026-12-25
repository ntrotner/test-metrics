import type {Page} from '@playwright/test';
import {test, expect} from './fixtures';

/**
 * Render the card in a step of the same name, which only measures the metric of the budget if it is seeded
 */
async function renderCard(page: Page, seeded: boolean): Promise<void> {
  await test.step('Render the card', async () => {
    await page.setContent('<main><h1>Budget partial</h1></main>');
    await page.evaluate(value => {
      Reflect.set(window, '__seedBudgetMetric', value);
    }, seeded);
    await expect(page.getByRole('heading', {name: 'Budget partial'})).toBeVisible();
  });
}

test('Render a card twice', async ({page}) => {
  await renderCard(page, true);
  // Steps of one name that start within the same second share an id and count as one execution
  await page.waitForTimeout(1000);
  await renderCard(page, false);
});
