import process from 'node:process';
import {
  expect,
} from '@playwright/test';
import {
  open,
} from './open-page';
import {
  test,
} from 'playwright-clean-run';

/**
 * Register the same test in every spec file that calls this, whose baselines have to stay apart.
 * `CLEAN_RUN_PAGE` is the page it opens, so a later run can find the error fixed.
 */
export function acceptFlow(): void {
  test('logs an error @projects', async ({page}) => {
    await open(page, process.env['CLEAN_RUN_PAGE'] ?? 'console-error');
    await expect(page.getByRole('heading')).toHaveText('Shop');
  });
}
