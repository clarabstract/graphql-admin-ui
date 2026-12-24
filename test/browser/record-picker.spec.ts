/** `filling-in`: an ID picked from the records a query lists. */
import type { Page } from '@playwright/test';
import { at, box, button, expect, field, IDS, onRecord, openCreateBook, sent, signInAs, state, test, WORKED } from './mutation-support.ts';

const picker = (page: Page, entity: string, name: string) => page.getByRole('combobox', { name: `Pick ${entity} for ${name}`, exact: true });
const filter = (page: Page) => page.getByRole('combobox', { name: 'Filter by label or ID' });
const choices = (page: Page) => page.getByRole('listbox').getByRole('option');

test('ui.screens.mutation.rules.filling-in: a record is picked by its label, and asked for only then', async ({ page, service }) => {
  await openCreateBook(page);
  await box(page, 'shelfId').fill('');
  expect(service.ranCount('shelves')).toBe(0);
  await picker(page, 'shelf', 'shelfId').click();
  await expect(choices(page)).toHaveCount(4);
  await expect(choices(page).first()).toContainText('A1 · Fiction');
  await expect(choices(page).first()).toContainText(IDS.shelfFiction);
  await filter(page).fill('empty');
  await expect(choices(page)).toHaveCount(1);
  await filter(page).press('ArrowDown');
  await filter(page).press('Enter');
  await expect(choices(page)).toHaveCount(0);
  await expect(box(page, 'shelfId')).toHaveValue(/sh0004$/);
  await expect(field(page, 'shelfId').locator('.record-label')).toHaveText('D4 · Empty shelf');
  await expect(picker(page, 'shelf', 'shelfId')).toBeFocused();
  expect(sent(service, 'createBook')).toEqual([]);
  await button(page, 'Send').click();
  await expect(page.getByText(WORKED)).toBeVisible();
  expect(sent(service, 'createBook')[0]).toMatchObject({ input: { shelfId: expect.stringMatching(/sh0004$/) } });
});

test('ui.screens.mutation.rules.filling-in: a page at a time, by ID too, and the record picked is read into the form', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('mutations/updateBook'));
  await picker(page, 'book', 'id').click();
  await expect(choices(page)).toHaveCount(10);
  await button(page, 'Load more').click();
  await expect(choices(page)).toHaveCount(20);
  await button(page, 'Load more').click();
  await expect(choices(page)).toHaveCount(25);
  await expect(button(page, 'Load more')).toHaveCount(0);
  await filter(page).fill('nothing like it');
  await expect(page.getByText('None of the 25 loaded matches.')).toBeVisible();
  await filter(page).fill(IDS.bookLent);
  await choices(page).first().click();
  await expect(box(page, 'id')).toHaveValue(IDS.bookLent);
  await expect(box(page, 'title')).toHaveValue('Kindred');
  expect(sent(service, 'updateBook')).toEqual([]);
});

test('ui.screens.mutation.rules.filling-in: a list that can’t be loaded says so, and what is typed stays', async ({ page, service }) => {
  await openCreateBook(page);
  service.next('shelves', { kind: 'drop' });
  await picker(page, 'shelf', 'shelfId').click();
  await expect(page.getByText('It couldn’t be loaded.')).toBeVisible();
  await button(page, 'Try again').click();
  await expect(choices(page)).toHaveCount(4);
  await page.keyboard.press('Escape');
  await expect(choices(page)).toHaveCount(0);
  await expect(box(page, 'shelfId')).toHaveValue(IDS.shelfFiction);
  await expect(box(page, 'title')).toHaveValue('Brand new');
});

test('ui.screens.mutation.rules.filling-in: an answer for a list that was closed is dropped', async ({ page, service }) => {
  await openCreateBook(page);
  const first = service.next('shelves', { kind: 'hold' });
  await picker(page, 'shelf', 'shelfId').click();
  await first.reached;
  await page.keyboard.press('Escape');
  await picker(page, 'shelf', 'shelfId').click();
  await expect(choices(page)).toHaveCount(4);
  first.release();
  await page.waitForTimeout(300);
  await expect(choices(page)).toHaveCount(4);
});

test('ui.everywhere.sign-in-ends-midway: also when the list of records is refused', async ({ page, service }) => {
  await openCreateBook(page);
  service.next('shelves', { kind: 'error', code: 'UNAUTHENTICATED' });
  await picker(page, 'shelf', 'shelfId').click();
  await expect(choices(page)).toHaveCount(0);
  await expect(box(page, 'title')).toHaveCount(0);
});

test('ui.screens.mutation.rules.filling-in: no list where no query gives one, nor while it can’t be changed', async ({ page, service }) => {
  await signInAs(page, 'librarian', onRecord('lendBook', IDS.bookFull));
  await expect(field(page, 'memberId').getByRole('textbox')).toBeVisible();
  await expect(field(page, 'memberId').getByRole('combobox')).toHaveCount(0);
  await page.goto(at('mutations/createBook'));
  await box(page, 'title').fill('Locked');
  await box(page, 'shelfId').fill(IDS.shelfFiction);
  await expect(state(page, 'shelfId')).toHaveCount(0);
  const held = service.next('createBook', { kind: 'hold' });
  await button(page, 'Send').click();
  await expect(picker(page, 'shelf', 'shelfId')).toBeDisabled();
  held.release();
});

test('ui.screens.mutation.rules.filling-in: a letter typed on the closed button picks nothing', async ({ page }) => {
  await openCreateBook(page);
  await picker(page, 'shelf', 'shelfId').click();
  await expect(choices(page)).toHaveCount(4);
  await page.keyboard.press('Escape');
  await expect(picker(page, 'shelf', 'shelfId')).toBeFocused();
  await page.keyboard.press('c');
  await page.waitForTimeout(300);
  await expect(box(page, 'shelfId')).toHaveValue(IDS.shelfFiction);
});

test('ui.everywhere.sign-in-ends-midway: also when the list was closed before its answer', async ({ page, service }) => {
  await openCreateBook(page);
  const held = service.next('shelves', { kind: 'hold', then: { kind: 'error', code: 'UNAUTHENTICATED' } });
  await picker(page, 'shelf', 'shelfId').click();
  await held.reached;
  await page.keyboard.press('Escape');
  held.release();
  await expect(box(page, 'title')).toHaveCount(0);
});
