/** `screens.query.rules.as-it-was-on-return`: what an operation refused on a record does to the list it was picked from. */
import type { Page } from '@playwright/test';
import type { FakeService } from '../fake/service.ts';
import { answer, at, bookId, button, expect, field, heading, IDS, items, signInAs, test } from './query-helpers.ts';
import { openOffers, pickOffer } from './record-menu.ts';

const NOTHING_CHANGED = 'Nothing was changed.';
const book = (service: FakeService, id: string) => service.data().books.find((one) => one.id === id)!;
const item = (page: Page, id: string) => items(page).filter({ hasText: id });

function removeBook(service: FakeService, id: string): void {
  const { books } = service.data();
  books.splice(books.findIndex((one) => one.id === id), 1);
}

async function offered(page: Page, id: string): Promise<string[]> {
  const offers = await openOffers(page, 'book', id);
  await expect(offers.first()).toBeVisible();
  const names = (await offers.allTextContents()).map((text) => /^\w+?(?=\s|$)/.exec(text.trim())?.[0] ?? text);
  await page.keyboard.press('Escape');
  return names;
}

async function lendToAda(page: Page, id: string): Promise<void> {
  await pickOffer(page, 'book', id, 'lendBook');
  await field(page, 'memberId').getByRole('textbox').fill(IDS.memberAda);
  await button(page, 'Send').click();
}

test('ui.screens.query.rules.as-it-was-on-return: refused since somebody else changed the record, every page is read again, with only what fits now', async ({ page, service }) => {
  const id = bookId(12);
  await signInAs(page, 'librarian', at('queries/books'));
  await button(page, 'Load more').click();
  await expect(items(page)).toHaveCount(20);
  await expect(item(page, id)).toContainText('ON_SHELF');
  const before = await offered(page, id);
  expect(before).toEqual(expect.arrayContaining(['lendBook', 'markLost']));
  expect(before).not.toContain('returnBook');

  Object.assign(book(service, id), { state: 'LENT', borrower: { id: IDS.memberFull } });
  await lendToAda(page, id);
  await expect(page.getByText(NOTHING_CHANGED)).toBeVisible();
  const ran = service.ranCount('books');
  await page.goBack();
  await expect(item(page, id)).toContainText('LENT');
  await expect(items(page)).toHaveCount(20);
  expect(service.ranCount('books') - ran).toBe(2);
  const now = await offered(page, id);
  expect(now).toEqual(expect.arrayContaining(['returnBook', 'markLost']));
  expect(now).not.toContain('lendBook');
});

test('ui.screens.query.rules.as-it-was-on-return: a record somebody else removed is gone after a refused confirmation', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await expect(item(page, IDS.bookFull)).toHaveCount(1);
  removeBook(service, IDS.bookFull);
  await pickOffer(page, 'book', IDS.bookFull, 'deleteBook');
  await button(page, 'Confirm').click();
  await expect(page.getByText(NOTHING_CHANGED)).toBeVisible();
  await page.goBack();
  await expect(items(page)).toHaveCount(10);
  await expect(item(page, IDS.bookFull)).toHaveCount(0);
});

for (const code of ['BAD_USER_INPUT', 'FORBIDDEN'] as const) {
  test(`ui.screens.query.rules.as-it-was-on-return: a mutation on a record refused with ${code}`, async ({ page, service }) => {
    await signInAs(page, 'librarian', at('queries/books'));
    await expect(item(page, IDS.bookFull)).toContainText('ON_SHELF');
    book(service, IDS.bookFull).state = 'LOST';
    service.next('lendBook', { kind: 'error', code, message: 'Not this one.' });
    await lendToAda(page, IDS.bookFull);
    await expect(page.getByText('Not this one.')).toBeVisible();
    await page.goBack();
    await expect(item(page, IDS.bookFull)).toContainText('LOST');
    expect(await offered(page, IDS.bookFull)).not.toContain('lendBook');
  });
}

test('ui.screens.query.rules.as-it-was-on-return: a mutation that found no such record', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/shelves'));
  await expect(items(page)).toHaveCount(4);
  await pickOffer(page, 'shelf', IDS.shelfFiction, 'renameShelf');
  await expect(field(page, 'name').getByRole('textbox')).toHaveValue('Fiction');
  const { shelves } = service.data();
  shelves.splice(shelves.findIndex(({ id }) => id === IDS.shelfFiction), 1);
  await field(page, 'name').getByRole('textbox').fill('Novels');
  await button(page, 'Send').click();
  await expect(page.getByText(NOTHING_CHANGED)).toBeVisible();
  await page.goBack();
  await expect(items(page)).toHaveCount(3);
});

test('ui.screens.query.rules.as-it-was-on-return: a form whose record is gone, with nothing sent', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await expect(item(page, IDS.bookFull)).toHaveCount(1);
  removeBook(service, IDS.bookFull);
  await pickOffer(page, 'book', IDS.bookFull, 'updateBook');
  await expect(page.getByText('There is no such record.')).toBeVisible();
  await page.goBack();
  await expect(items(page)).toHaveCount(10);
  await expect(item(page, IDS.bookFull)).toHaveCount(0);
  expect(service.ranCount('updateBook')).toBe(0);
});

test('ui.screens.query.rules.as-it-was-on-return: a query that found no such record', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await expect(item(page, IDS.bookFull)).toHaveCount(1);
  removeBook(service, IDS.bookFull);
  await pickOffer(page, 'book', IDS.bookFull, 'book');
  await expect(page.getByText('No such record was found.')).toBeVisible();
  await page.goBack();
  await expect(items(page)).toHaveCount(10);
  await expect(item(page, IDS.bookFull)).toHaveCount(0);
});

test('ui.screens.query.rules.as-it-was-on-return: a query on a record that was refused', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await expect(item(page, IDS.bookFull)).toContainText('ON_SHELF');
  book(service, IDS.bookFull).state = 'LOST';
  service.next('book', { kind: 'error', code: 'FORBIDDEN', message: 'Not this one.' });
  await pickOffer(page, 'book', IDS.bookFull, 'book');
  await expect(page.getByText('Not this one.')).toBeVisible();
  await page.goBack();
  await expect(item(page, IDS.bookFull)).toContainText('LOST');
});

test('ui.screens.query.rules.as-it-was-on-return: a refusal that comes after the list was read again', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await expect(item(page, IDS.bookFull)).toContainText('ON_SHELF');
  const held = service.next('lendBook', { kind: 'hold' });
  await lendToAda(page, IDS.bookFull);
  await held.reached;
  // It can be there before the page shows it as sent, and asks before leaving.
  await expect(page.getByText('Sending…')).toBeVisible();
  await page.goBack();
  await button(page, 'Leave').click();
  await expect(item(page, IDS.bookFull)).toContainText('ON_SHELF');
  await page.getByRole('link', { name: 'library' }).click();
  await expect(heading(page, 'library')).toBeVisible();
  book(service, IDS.bookFull).state = 'LOST';
  const refused = page.waitForResponse((response) => response.url().endsWith('/graphql'));
  held.release();
  await (await refused).finished();
  await page.goBack();
  await expect(item(page, IDS.bookFull)).toContainText('LOST');
});

test('ui.screens.query.rules.as-it-was-on-return: a refused query on no record leaves the answer as it was', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await expect(items(page)).toHaveCount(10);
  await page.getByRole('link', { name: 'library' }).click();
  service.next('shelves', { kind: 'error', code: 'BAD_USER_INPUT', message: 'Not now.' });
  await page.getByRole('main').getByRole('link', { name: 'shelves', exact: true }).click();
  await expect(page.getByText('Not now.')).toBeVisible();
  const ran = service.ranCount('books');
  await page.goBack();
  await page.goBack();
  await expect(heading(page, 'books')).toBeVisible();
  await expect(items(page)).toHaveCount(10);
  expect(service.ranCount('books')).toBe(ran);
});

test('ui.screens.query.rules.as-it-was-on-return: a refused mutation on no record leaves the answer as it was', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await expect(items(page)).toHaveCount(10);
  await page.getByRole('link', { name: 'library' }).click();
  await page.getByRole('main').getByRole('link', { name: 'createBook' }).click();
  await field(page, 'title').getByRole('textbox').fill('Kindred');
  await field(page, 'shelfId').getByRole('textbox').fill(IDS.shelfFiction);
  await button(page, 'Send').click();
  await expect(page.getByText(NOTHING_CHANGED)).toBeVisible();
  const ran = service.ranCount('books');
  await page.goBack();
  await page.goBack();
  await expect(items(page)).toHaveCount(10);
  await expect(answer(page)).toContainText('Kindred');
  expect(service.ranCount('books')).toBe(ran);
});
