/** `offers-on-records` and `act-on-record`: an operation that takes a record's ID in more than one place, or beside the record it acts on. */
import { answer, at, box, button, expect, field, heading, IDS, onRecord, sent, signInAs, test } from './mutation-support.ts';
import { openOffers } from './record-menu.ts';

const onShelf = at('queries/shelf', `&record=${IDS.shelfFiction}`);

test('ui.everywhere.offers-on-records: once for each place, which is named when there are several', async ({ page }) => {
  await signInAs(page, 'librarian', onShelf);
  const offers = answer(page).getByRole('group', { name: `Operations on shelf ${IDS.shelfFiction}` }).getByRole('button');
  await expect(offers).toHaveText([
    /^searchBooks\s*$/,
    /^createBook\b/,
    /^updateBook\b/,
    /^withdrawShelf as id\b/,
    /^withdrawShelf as moveBooksTo\b/,
    /^renameShelf\b/,
    /^mergeShelves as from\b/,
    /^mergeShelves as to\b/,
  ]);
});

test('ui.screens.query.actions.act-on-record: the ID goes in the place the offer is for', async ({ page, service }) => {
  await signInAs(page, 'librarian', onShelf);
  await answer(page).getByRole('button', { name: /^mergeShelves as to/ }).click();
  await expect(heading(page, 'mergeShelves')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`record=${IDS.shelfFiction}&place=to$`));
  await expect(box(page, 'to')).toHaveValue(IDS.shelfFiction);
  await expect(field(page, 'to').locator('.record-label')).toHaveText('A1 · Fiction');
  await expect(box(page, 'from')).toHaveValue('');
  await page.reload();
  await expect(box(page, 'to')).toHaveValue(IDS.shelfFiction);
  await box(page, 'from').fill(IDS.shelfFiction.replace(/1$/, '4'));
  await button(page, 'Send').click();
  // Both are shown by what they are called.
  await expect(page.locator('.sent-values .record-label')).toHaveText(['D4 · Empty shelf', 'A1 · Fiction']);
  expect(sent(service, 'mergeShelves')).toEqual([]);
});

test('ui.screens.query.actions.act-on-record: what was picked stays when the record it acts on is read', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/shelf', `&record=${IDS.shelfFiction.replace(/1$/, '4')}`));
  await answer(page).getByRole('button', { name: /^updateBook/ }).click();
  await expect(box(page, 'shelfId')).toHaveValue(/sh0004$/);
  await expect(box(page, 'id')).toHaveValue('');
  // Nothing was entered that the address doesn't have.
  expect(await page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })))).toBe(true);
  await box(page, 'id').fill(IDS.bookFull);
  await expect(box(page, 'title')).toHaveValue(service.data().books[0]!.title);
  await expect(box(page, 'shelfId')).toHaveValue(/sh0004$/);
});

test('ui.screens.query: a query opened in a place, which is not offered there again', async ({ page }) => {
  await signInAs(page, 'librarian', onShelf);
  await answer(page).getByRole('button', { name: /^searchBooks/ }).click();
  await expect(heading(page, 'searchBooks')).toBeVisible();
  await expect(page).toHaveURL(/place=filter\.shelfId$/);
  await expect(answer(page)).toContainText('A1 · Fiction');
  await expect((await openOffers(page, 'shelf', IDS.shelfFiction)).filter({ hasText: /^searchBooks/ })).toHaveCount(0);
});

test('ui.screens.query: a place that is none of the operation’s puts the record nowhere', async ({ page }) => {
  await signInAs(page, 'librarian', `${onRecord('withdrawShelf', IDS.shelfFiction)}&place=reason`);
  await expect(heading(page, 'withdrawShelf')).toBeVisible();
  await expect(box(page, 'id')).toHaveValue('');
  await expect(box(page, 'moveBooksTo')).toHaveValue('');
});
