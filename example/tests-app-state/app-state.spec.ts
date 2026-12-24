import {test, expect} from './fixtures';

test('Check out', async ({page}) => {
  await test.step('Load the cart', async () => {
    await page.setContent('<h1>Cart</h1>');
    await page.evaluate(() => {
      Object.assign(window, {
        __appState: {
          features: {newCheckout: false},
          items: [{id: 1, name: 'Book'}, {id: 2, name: 'Pen'}],
          // Changes on every run, left out by `ignorePaths`
          session: {id: Math.random().toString(36), startedAt: Date.now()},
          // Masked by the default secret pattern, so it never reaches the baseline
          token: Math.random().toString(36),
        },
      });
    });
    await expect(page.locator('h1')).toHaveText('Cart');
  });

  await test.step('Enable the new checkout', async () => {
    await page.evaluate(() => {
      Reflect.get(window, '__appState').features.newCheckout = true;
    });
    await expect(page.locator('h1')).toHaveText('Cart');
  });
});
