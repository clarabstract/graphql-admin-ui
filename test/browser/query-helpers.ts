/** Shared by the query, answer, start and tenant tests. */
import type { Page } from '@playwright/test';
import { IDS } from '../fake/domain/store.ts';
import { expect, signInAs, test as base, type Fixtures } from '../fake/playwright.ts';
import { TENANTS } from '../fake/users.ts';

export { expect, signInAs, IDS, TENANTS };

/** `ADMIN_PAGE_DIR` points the fake at a page built elsewhere. */
const pageDir = process.env['ADMIN_PAGE_DIR'];
const options: Fixtures['serviceOptions'] = pageDir === undefined ? {} : { pageDir };

/** Fails on anything in the console, and on what the page's policy stops. */
export const test = base.extend<{ quiet: void }>({
  serviceOptions: async ({}, provide) => provide(options),
  quiet: [
    async ({ context }, use) => {
      const heard: string[] = [];
      context.on('console', (message) => {
        if (message.type() === 'error' && message.text().startsWith('Failed to load resource')) return;
        heard.push(`${message.type()}: ${message.text()}`);
      });
      context.on('weberror', (error) => heard.push(String(error.error())));
      await use();
      expect(heard).toEqual([]);
    },
    { auto: true },
  ],
});

export const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { level: 1, name, exact: true });
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
export const at = (operation: string, query = '', tenant: string = TENANTS.main) => `/admin/${operation}?tenant=${tenant}${query}`;
export const answer = (page: Page) => page.getByRole('region', { name: /What (comes|came) back/ });
export const field = (page: Page, name: string) =>
  page.locator('.field').filter({ has: page.locator(`> .field-heading .field-name:text-is("${name}")`) });
export const bookId = (n: number) => `01jdq8m2k4t9v6x3c5b7bk${String(n).padStart(4, '0')}`;
/** The blocks of the outermost list, one item each. */
export const items = (page: Page) => answer(page).locator('.returned-fields .answer-items').first().locator('> li');
export const run = (page: Page) => button(page, 'Run').click();
