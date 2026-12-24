import { test, expect } from '@playwright/test';

// A store without a framework that connects to the Redux DevTools extension at bootstrap, like NgRx, NGXS or
// Zustand do. The storeActions observer stands in for the extension and records the dispatched action types.
const storeUrl = 'https://store.example/';
const storePage = `<!doctype html>
<html>
  <body>
    <p id="status">disconnected</p>
    <p id="count">0</p>
    <button id="increment">Increment</button>
    <script>
      const devtools = window.__REDUX_DEVTOOLS_EXTENSION__?.connect({name: 'example'});
      let state = {count: 0};
      devtools?.init(state);
      document.getElementById('status').textContent = devtools ? 'connected' : 'disconnected';
      document.getElementById('increment').addEventListener('click', () => {
        const action = {type: 'example/increment', payload: {by: 1}};
        state = {count: state.count + action.payload.by};
        devtools?.send(action, state);
        document.getElementById('count').textContent = String(state.count);
      });
    </script>
  </body>
</html>`;

// How long the reporter may take to attach to the page, as it still finishes the hooks of the previous test
const attachTimeout = 60_000;

test('Dispatch store actions', async ({ page }) => {
  test.setTimeout(attachTimeout * 2);
  await page.route(storeUrl, route => route.fulfill({contentType: 'text/html', body: storePage}));

  await test.step('Open the store page', async () => {
    await page.goto(storeUrl);
    // The reporter attaches to the page while the test already runs, so the first document can bootstrap before
    // the stand-in exists. Wait for it, then reload, like a store that connects after the observer started.
    await expect.poll(
      () => page.evaluate(() => typeof Reflect.get(window, '__REDUX_DEVTOOLS_EXTENSION__')),
      {timeout: attachTimeout},
    ).toBe('function');
    await page.reload();
    await expect(page.locator('#status')).toHaveText('connected');
  });

  await test.step('Dispatch an increment', async () => {
    // The start of the step resets the recorded actions, also asynchronously to the test
    await page.waitForTimeout(2000);
    await page.locator('#increment').click();
    await expect(page.locator('#count')).toHaveText('1');
  });
});
