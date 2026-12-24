/** `everywhere.menu-on-every-screen`. */
import type { Page } from '@playwright/test';
import { answer, at, button, expect, field, heading, IDS, signInAs, TENANTS, test } from './query-helpers.ts';

const menu = (page: Page) => page.getByRole('navigation', { name: 'Menu' });
/** Its marks come after its name. */
const entry = (page: Page, name: string) => menu(page).getByRole('link', { name: new RegExp(`^${name}( idempotent)?( destructive)?$`) });
const here = (page: Page) => menu(page).locator('[aria-current="page"]');

test('ui.everywhere.menu-on-every-screen: from any screen to any other, saying where they are', async ({ page }) => {
  await signInAs(page, 'librarian', '/admin/');
  await expect(here(page)).toHaveText('Overview');
  await entry(page, 'shelves').click();
  await expect(heading(page, 'shelves')).toBeVisible();
  await expect(here(page)).toHaveText('shelves');
  await expect(answer(page)).toContainText('Fiction');
  await entry(page, 'createBook').click();
  await expect(heading(page, 'createBook')).toBeFocused();
  await expect(here(page)).toHaveText('createBook');
  expect(new URL(page.url()).searchParams.get('tenant')).toBe(TENANTS.main);
  await entry(page, 'Overview').click();
  await expect(heading(page, 'library')).toBeVisible();
});

test('ui.everywhere.menu-on-every-screen: grouped by record type, each marked for what it is', async ({ page }) => {
  await signInAs(page, 'librarian', '/admin/');
  await expect(menu(page).getByRole('region', { name: 'shelf' }).getByRole('link', { name: 'withdrawShelf idempotent destructive', exact: true })).toBeVisible();
  const books = menu(page).getByRole('region', { name: 'book' }).getByRole('link');
  await expect(books.filter({ hasText: /^createBook\s*$/ })).toHaveCount(1);
  await expect(books.filter({ hasText: /^books\s*$/ })).toHaveCount(1);
  await expect(menu(page).getByRole('link', { name: 'createBook', exact: true })).toHaveAttribute('title', 'Mutation: makes a change');
  await expect(entry(page, 'books')).toHaveAttribute('title', 'Query: reads only');
  const listed = await page.locator('main .operations a').allInnerTexts();
  const offered = await menu(page).locator('li a').allInnerTexts();
  expect(offered.map((text) => text.trim()).sort()).toEqual(listed.sort());
});

test('ui.everywhere.menu-on-every-screen: the same operation again is a new form, and going back finds the old one', async ({ page }) => {
  await signInAs(page, 'librarian', at('mutations/renameShelf', `&record=${IDS.shelfFiction}`));
  const name = field(page, 'name').locator('input[type="text"], textarea').first();
  await expect(name).toHaveValue('Fiction');
  await name.fill('Half typed');
  await entry(page, 'renameShelf').click();
  await expect(name).toHaveValue('');
  await page.goBack();
  await expect(name).toHaveValue('Half typed');
});

test('ui.everywhere.menu-on-every-screen: on the question whether to send, and it sends nothing', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('mutations/deleteBook', `&record=${IDS.bookFull}`));
  await button(page, 'Send').click();
  await expect(heading(page, 'Send deleteBook?')).toBeVisible();
  await entry(page, 'books').click();
  await expect(heading(page, 'books')).toBeVisible();
  expect(service.ranCount('deleteBook')).toBe(0);
});

test('ui.everywhere.menu-on-every-screen: opened first in a narrow window', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await signInAs(page, 'librarian', '/admin/');
  await expect(entry(page, 'shelves')).toBeHidden();
  await button(page, 'Menu').click();
  await entry(page, 'shelves').click();
  await expect(heading(page, 'shelves')).toBeVisible();
  await expect(entry(page, 'books')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
