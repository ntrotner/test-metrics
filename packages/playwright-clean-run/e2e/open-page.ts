import fs from 'node:fs';
import path from 'node:path';
import {
  type Page,
} from '@playwright/test';

/**
 * Open a page of `pages/`, which the test serves itself
 *
 * @param page page of the test
 * @param name file name without its extension
 */
export async function open(page: Page, name: string): Promise<void> {
  await page.context().route('**/*', async route => {
    const {pathname} = new URL(route.request().url());
    if (pathname === '/hanging') {
      return;
    }

    if (pathname.startsWith('/refused')) {
      await route.abort('connectionrefused');
      return;
    }

    const file = path.join(import.meta.dirname, 'pages', `${path.basename(pathname)}.html`);
    await (fs.existsSync(file)
      ? route.fulfill({
        contentType: 'text/html', headers: {'access-control-allow-origin': '*'}, body: fs.readFileSync(file, 'utf8'),
      })
      : route.fulfill({status: 404, body: 'missing'}));
  });
  await page.goto(`/${name}`);
}
