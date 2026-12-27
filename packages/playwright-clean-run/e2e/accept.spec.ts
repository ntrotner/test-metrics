import {
  expect,
} from '@playwright/test';
import {
  acceptFlow,
} from './accept-flow';
import {
  customChecks,
} from './custom-checks';
import {
  open,
} from './open-page';
import {
  test,
} from 'playwright-clean-run';

acceptFlow();

test('secrets', async ({page}) => {
  await open(page, 'secrets');
  await expect(page).toHaveTitle('done');
});

test.describe('ignoring the console', () => {
  test.use({cleanRun: {ignore: {message: ['The cart']}}});

  test('partly ignored', async ({page}) => {
    await open(page, 'seeded');
    await expect(page).toHaveTitle('done');
  });
});

test.describe('opting into more kinds', () => {
  test.use({cleanRun: {extraKinds: ['console-warning', 'unexpected-host']}});

  test('extra kinds', async ({page}) => {
    await open(page, 'third-party');
    await expect(page).toHaveTitle('done');
  });
});

test.describe('checking with own checks', () => {
  test.use({cleanRunChecks: customChecks});

  test('custom checks', async ({page}) => {
    await open(page, 'custom-checks');
    await expect(page).toHaveTitle('done');
  });
});

// None of these may write a baseline
test.describe('observing', () => {
  test.use({cleanRun: {observe: true}});

  test('observed', async ({page}) => {
    await open(page, 'console-error');
  });
});

test('failed', async ({page}) => {
  await open(page, 'console-error');
  throw new Error('the assertion of the test');
});

test('skipped', async ({page}) => {
  await open(page, 'console-error');
  test.skip(true, 'skipped after its page logged an error');
});

test('no request', async ({page}) => {
  await page.setContent('<script>console.error("The cart is broken")</script>');
});
