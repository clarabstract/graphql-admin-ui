/** `picks-a-record`: an ID picked from the records a query lists. */
import type { Page } from '@playwright/test';
import { at, box, button, expect, field, IDS, onRecord, openCreateBook, sent, signInAs, state, test, WORKED } from './mutation-support.ts';

const picker = (page: Page, entity: string, name: string) => page.getByRole('button', { name: `Pick ${entity} for ${name}`, exact: true });
const filter = (page: Page) => page.getByRole('combobox', { name: 'Filter by label or ID' });
const choices = (page: Page) => page.getByRole('listbox').getByRole('option');
const dialog = (page: Page, entity: string) => page.getByRole('dialog', { name: `Pick ${entity}`, exact: true });

test('ui.screens.mutation.rules.picks-a-record: a record is picked by its label, and asked for only then', async ({ page, service }) => {
  await openCreateBook(page);
  await box(page, 'shelfId').fill('');
  expect(service.ranCount('findShelves')).toBe(0);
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

test('ui.screens.mutation.rules.picks-a-record: a page at a time, by ID too, and the record picked is read into the form', async ({ page, service }) => {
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

test('ui.screens.mutation.rules.picks-a-record: a list that can’t be loaded says so, and what is typed stays', async ({ page, service }) => {
  await openCreateBook(page);
  service.next('findShelves', { kind: 'drop' });
  await picker(page, 'shelf', 'shelfId').click();
  await expect(page.getByText('It couldn’t be loaded.')).toBeVisible();
  await button(page, 'Try again').click();
  await expect(choices(page)).toHaveCount(4);
  await page.keyboard.press('Escape');
  await expect(choices(page)).toHaveCount(0);
  await expect(box(page, 'shelfId')).toHaveValue(IDS.shelfFiction);
  await expect(box(page, 'title')).toHaveValue('Brand new');
});

test('ui.screens.mutation.rules.picks-a-record: an answer for a list that was closed is dropped', async ({ page, service }) => {
  await openCreateBook(page);
  const first = service.next('findShelves', { kind: 'hold' });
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
  service.next('findShelves', { kind: 'error', code: 'UNAUTHENTICATED' });
  await picker(page, 'shelf', 'shelfId').click();
  await expect(button(dialog(page, 'shelf'), 'Sign in again')).toBeAttached();
  await expect(choices(page)).toHaveCount(0);
  await expect(box(page, 'title')).toHaveCount(1);
});

test('ui.screens.mutation.rules.picks-a-record: no list where no query gives one, nor while it can’t be changed', async ({ page, service }) => {
  await signInAs(page, 'librarian', onRecord('lendBook', IDS.bookFull));
  await expect(field(page, 'memberId').getByRole('textbox')).toBeVisible();
  await expect(picker(page, 'member', 'memberId')).toBeVisible();
  await page.goto(at('mutations/createBook'));
  await box(page, 'title').fill('Locked');
  await box(page, 'shelfId').fill(IDS.shelfFiction);
  await expect(state(page, 'shelfId')).toHaveCount(0);
  const held = service.next('createBook', { kind: 'hold' });
  await button(page, 'Send').click();
  await expect(picker(page, 'shelf', 'shelfId')).toBeDisabled();
  held.release();
});

test('ui.screens.mutation.rules.picks-a-record: a letter typed on the closed button picks nothing', async ({ page }) => {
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
  const held = service.next('findShelves', { kind: 'hold', then: { kind: 'error', code: 'UNAUTHENTICATED' } });
  await picker(page, 'shelf', 'shelfId').click();
  await held.reached;
  await page.keyboard.press('Escape');
  held.release();
  await expect(button(page, 'Sign in again')).toBeVisible();
  await expect(box(page, 'title')).toBeVisible();
});

test('ui.screens.mutation.rules.picks-a-record: nothing is listed until a needed value is given, and picking forgets it', async ({ page, service }) => {
  await signInAs(page, 'librarian', onRecord('lendBook', IDS.bookFull));
  await picker(page, 'member', 'memberId').click();
  const pick = dialog(page, 'member');
  await expect(pick).toContainText('From members');
  await expect(field(pick, 'first')).toHaveCount(0);
  await expect(field(pick, 'after')).toHaveCount(0);
  await expect(choices(page)).toHaveCount(0);
  await button(pick, 'List').click();
  await expect(pick.locator('.field-problem')).toBeVisible();
  expect(sent(service, 'members')).toEqual([]);
  await box(pick, 'nameContains').fill('a');
  await button(pick, 'List').click();
  await expect(choices(page)).not.toHaveCount(0);
  expect(sent(service, 'members')).toEqual([{ nameContains: 'a' }]);
  // Nothing went to the form that the button is in.
  expect(sent(service, 'lendBook')).toEqual([]);
  // Closed without a pick, it is as they left it.
  await page.keyboard.press('Escape');
  await expect(pick).toHaveCount(0);
  await expect(picker(page, 'member', 'memberId')).toBeFocused();
  await picker(page, 'member', 'memberId').click();
  await expect(box(pick, 'nameContains')).toHaveValue('a');
  await choices(page).first().click();
  await expect(box(page, 'memberId')).toHaveValue(/mm0001$/);
  await expect(field(page, 'memberId').locator('.record-label')).toBeVisible();
  await picker(page, 'member', 'memberId').click();
  await expect(box(pick, 'nameContains')).toHaveValue('');
  await expect(choices(page)).toHaveCount(0);
});

test('ui.screens.mutation.rules.picks-a-record: changed values list from the start, and more pages have the values the list was got with', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('mutations/updateBook'));
  await picker(page, 'book', 'id').click();
  const pick = dialog(page, 'book');
  await expect(choices(page)).toHaveCount(10);
  await box(pick, 'titleContains').fill('Kindred');
  await button(pick, 'Load more').click();
  await expect(choices(page)).toHaveCount(20);
  await button(pick, 'List').click();
  await expect(choices(page)).toHaveCount(1);
  await box(pick, 'titleContains').fill('');
  await button(pick, 'List').click();
  await expect(choices(page)).toHaveCount(10);
  expect(sent(service, 'books')).toEqual([{}, { after: expect.any(String) }, { titleContains: 'Kindred' }, {}]);
});

test('ui.screens.mutation.rules.picks-a-record: a failure keeps the list and what was entered, and says why', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('mutations/updateBook'));
  await picker(page, 'book', 'id').click();
  const pick = dialog(page, 'book');
  await expect(choices(page)).toHaveCount(10);
  await box(pick, 'titleContains').fill('Kindred');
  service.next('books', { kind: 'error', code: 'BAD_USER_INPUT', message: 'Not that word.' });
  await button(pick, 'List').click();
  await expect(pick).toContainText('Not that word.');
  await expect(choices(page)).toHaveCount(10);
  await expect(box(pick, 'titleContains')).toHaveValue('Kindred');
  await button(pick, 'Try again').click();
  await expect(choices(page)).toHaveCount(1);
  await expect(pick).not.toContainText('Not that word.');
});

test('ui.screens.mutation.rules.picks-a-record: that there are none, and which query it comes from', async ({ page }) => {
  await signInAs(page, 'librarian', onRecord('lendBook', IDS.bookFull));
  await picker(page, 'member', 'memberId').click();
  await box(dialog(page, 'member'), 'nameContains').fill('nobody at all');
  await button(dialog(page, 'member'), 'List').click();
  await expect(dialog(page, 'member')).toContainText('There are none.');
  await expect(dialog(page, 'member')).toContainText('From members');
});

test('ui.screens.mutation.rules.picks-a-record: one is picked beside the list too, but never from the same query', async ({ page, service }) => {
  const shelf = { kind: 'entity', entity: 'shelf' } as const;
  service.change({ operation: 'books', addArgument: { name: 'onShelf', type: 'ID', description: null, refersTo: shelf } });
  service.change({ operation: 'findShelves', addArgument: { name: 'besides', type: 'ID', description: null, refersTo: shelf } });
  await signInAs(page, 'librarian', at('mutations/updateBook'));
  await picker(page, 'book', 'id').click();
  const books = dialog(page, 'book');
  await expect(choices(page)).toHaveCount(10);
  await books.getByRole('button', { name: 'Pick shelf for onShelf' }).click();
  const shelves = dialog(page, 'shelf');
  await expect(shelves.getByRole('option')).toHaveCount(4);
  await expect(box(shelves, 'besides')).toBeVisible();
  await expect(shelves.getByRole('button', { name: /^Pick shelf/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(shelves).toHaveCount(0);
  await expect(books).toBeVisible();
  await books.getByRole('button', { name: 'Pick shelf for onShelf' }).click();
  await shelves.getByRole('option').first().click();
  await expect(box(books, 'onShelf')).toHaveValue(IDS.shelfFiction);
  // Nothing in the list or beside it leads away from it.
  await expect(books.locator('.record-label')).toHaveText('A1 · Fiction');
  await expect(books.getByRole('link')).toHaveCount(0);
});

test('ui.screens.mutation.rules.picks-a-record: in a list of IDs or of objects', async ({ page }) => {
  await signInAs(page, 'librarian', at('mutations/importBooks'));
  await page.locator('.list-add').click();
  await picker(page, 'shelf', 'shelfId').click();
  await choices(page).first().click();
  await expect(box(page, 'shelfId')).toHaveValue(IDS.shelfFiction);
  await expect(field(page, 'shelfId').locator('.record-label')).toHaveText('A1 · Fiction');
});
