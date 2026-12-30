/** The version an edit is based on: filled in by the page, and what comes of an outdated one. */
import type { Page } from '@playwright/test';
import { answer, at, box, button, expect, field, IDS, NOTHING_CHANGED, onRecord, openUpdateBook, pauseBetweenPresses, sent, signInAs, test, WORKED } from './mutation-support.ts';
import { openOffers, pickOffer } from './record-menu.ts';
import { endSignInAt, signIn, signInAgain } from './sign-in-support.ts';

const send = (page: Page) => button(page, 'Send');
const fold = (page: Page) => page.locator('details.folded-fields');
const summary = (page: Page) => fold(page).locator('> summary');
const isOpen = (page: Page) => fold(page).evaluate((element: HTMLDetailsElement) => element.open);
const look = (page: Page) => button(page, 'Show what changed');
const CHANGED = 'The record has changed since this form was filled in.';

test('ui.screens.mutation.rules.fills-in-the-version: folded, filled in and sent without a thought', async ({ page, service }) => {
  service.data().books[0]!.version = 7;
  await openUpdateBook(page, service);
  await expect(summary(page)).toHaveText(/Record version.*7/);
  expect(await isOpen(page)).toBe(false);
  await expect(box(page, 'expectedVersion')).toBeHidden();
  await box(page, 'title').fill('New title');
  await send(page).click();
  await expect(page.getByText(WORKED)).toBeVisible();
  expect(sent(service, 'updateBook')[0]).toMatchObject({ expectedVersion: 7, changes: { title: 'New title' } });
});

test('ui.screens.mutation.rules.fills-in-the-version: after it worked, running it again has the new version', async ({ page, service }) => {
  await openUpdateBook(page, service);
  await send(page).click();
  await expect(page.getByText(WORKED)).toBeVisible();
  await button(page, 'Run it again').click();
  await box(page, 'title').fill('Second');
  await expect(send(page)).toBeEnabled();
  await pauseBetweenPresses(page);
  await send(page).click();
  await expect(page.getByText(WORKED)).toBeVisible();
  expect(sent(service, 'updateBook').map(({ expectedVersion }) => expectedVersion)).toEqual([1, service.data().books[0]!.version - 1]);
});

test('ui.screens.mutation.rules.fills-in-the-version: another record is another version, and one they entered stays', async ({ page, service }) => {
  service.data().books[0]!.version = 7;
  await openUpdateBook(page, service);
  await box(page, 'id').fill(IDS.bookLost);
  await expect(summary(page)).toHaveText(/Record version.*1/);
  await summary(page).click();
  await box(page, 'expectedVersion').fill('5');
  await box(page, 'id').fill(IDS.bookFull);
  await expect(box(page, 'title')).toHaveValue(service.data().books[0]!.title);
  await expect(box(page, 'expectedVersion')).toHaveValue('5');
});

test('ui.screens.mutation.rules.fills-in-the-version: before there is a record it isn’t said to be missing, and not known it is in sight', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('mutations/renameShelf'));
  await expect(summary(page)).toBeVisible();
  await send(page).click();
  await expect(box(page, 'id')).toHaveAttribute('aria-invalid', 'true');
  expect(await isOpen(page)).toBe(false);
  for (let n = 0; n < 3; n += 1) service.next('shelf', { kind: 'error', code: 'INTERNAL_SERVER_ERROR' });
  await box(page, 'id').fill(IDS.shelfFiction);
  await expect(field(page, 'expectedVersion').locator('> .field-note')).toBeVisible();
  await box(page, 'name').fill('Novels');
  await send(page).click();
  await expect(box(page, 'expectedVersion')).toHaveAttribute('aria-invalid', 'true');
  expect(sent(service, 'renameShelf')).toEqual([]);
});

test('ui.screens.mutation.rules.changed-since: nothing is sent again until they have seen what changed', async ({ page, service }) => {
  await openUpdateBook(page, service);
  await box(page, 'title').fill('Mine');
  Object.assign(service.data().books[0]!, { title: 'Theirs', pages: 99, blurb: '<b>new</b>', version: 2 });
  await send(page).click();
  await expect(page.getByText(CHANGED)).toBeVisible();
  await expect(page.getByText(NOTHING_CHANGED)).toBeVisible();
  await expect(send(page)).toBeDisabled();
  await page.locator('form').evaluate((form: HTMLFormElement) => form.requestSubmit());
  await page.waitForTimeout(300);
  expect(sent(service, 'updateBook')).toHaveLength(1);
  await expect(box(page, 'pages')).toHaveValue('183');
  await expect(summary(page)).toHaveText(/Record version.*1/);
  await look(page).click();
  const notice = page.getByRole('status').filter({ hasText: 'Check these before you send it' });
  await expect(notice.getByRole('listitem').filter({ hasText: 'title' })).toContainText('was A Wizard of Earthsea and is now Theirs');
  await expect(notice.getByRole('listitem').filter({ hasText: 'pages' })).toContainText('was 183 and is now 99');
  await expect(notice.getByRole('listitem').filter({ hasText: 'blurb' })).toContainText('is now <b>new</b>');
  await expect(notice.getByRole('listitem')).toHaveCount(3);
  await expect(box(page, 'title')).toHaveValue('Mine');
  await expect(box(page, 'pages')).toHaveValue('99');
  expect(sent(service, 'updateBook')).toHaveLength(1);
  await pauseBetweenPresses(page);
  await send(page).click();
  await expect(page.getByText(WORKED)).toBeVisible();
  expect(sent(service, 'updateBook')[1]).toMatchObject({ expectedVersion: 2, changes: { title: 'Mine', pages: 99, blurb: '<b>new</b>' } });
});

test('ui.screens.mutation.rules.changed-since: from a list, a read that fails says so and keeps it unsent', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await pickOffer(page, 'book', IDS.bookFull, 'updateBook');
  await expect(box(page, 'title')).toHaveValue('A Wizard of Earthsea');
  Object.assign(service.data().books[0]!, { pages: 99, version: 2 });
  await send(page).click();
  await expect(look(page)).toBeVisible();
  // One for the form, one for the label.
  for (let n = 0; n < 2; n += 1) service.next('book', { kind: 'error', code: 'INTERNAL_SERVER_ERROR' });
  await look(page).click();
  await expect(page.getByText('The record couldn’t be read just now.')).toBeVisible();
  await expect(send(page)).toBeDisabled();
  // The label may not have asked yet, and then this read gets its error.
  await expect(async () => {
    const again = button(page, 'Read the record again');
    if (await again.isVisible()) await again.click();
    await expect(page.getByRole('listitem').filter({ hasText: 'pages was 183 and is now 99' })).toBeVisible({ timeout: 700 });
  }).toPass();
  await expect(send(page)).toBeEnabled();
});

test('ui.screens.mutation.rules.changed-since: never read before, everything it has now is listed', async ({ page, service }) => {
  await signInAs(page, 'librarian');
  await expect(page.getByRole('heading', { level: 1, name: 'library' })).toBeVisible();
  for (let n = 0; n < 2; n += 1) service.next('shelf', { kind: 'error', code: 'INTERNAL_SERVER_ERROR' });
  await page.goto(onRecord('renameShelf', IDS.shelfFiction));
  await box(page, 'name').fill('Mine');
  await box(page, 'expectedVersion').fill('9');
  await send(page).click();
  await look(page).click();
  // One they entered stays theirs.
  await expect(page.getByRole('listitem').filter({ hasText: 'name is now Fiction' })).toBeVisible();
});

test('ui.screens.mutation.rules.changed-since: a read that fails leaves it unsent, and can be tried again', async ({ page, service }) => {
  await openUpdateBook(page, service);
  Object.assign(service.data().books[0]!, { pages: 99, version: 2 });
  await send(page).click();
  await expect(look(page)).toBeVisible();
  service.next('book', { kind: 'error', code: 'INTERNAL_SERVER_ERROR' });
  await look(page).click();
  await button(page, 'Read the record again').click();
  await expect(page.getByRole('status').getByRole('listitem').filter({ hasText: 'pages' })).toContainText('was 183 and is now 99');
  await expect(send(page)).toBeEnabled();
  expect(sent(service, 'updateBook')).toHaveLength(1);
});

test('ui.screens.mutation.rules.changed-since: another ID and back again shows what changed too', async ({ page, service }) => {
  await openUpdateBook(page, service);
  await box(page, 'title').fill('Mine');
  Object.assign(service.data().books[0]!, { title: 'Theirs', version: 2 });
  await send(page).click();
  await expect(look(page)).toBeVisible();
  await box(page, 'id').fill(IDS.bookLost);
  await expect(summary(page)).toHaveText(/Record version.*1/);
  await box(page, 'id').fill(IDS.bookFull);
  await expect(page.getByRole('listitem').filter({ hasText: 'was A Wizard of Earthsea and is now Theirs' })).toBeVisible();
});

test('ui.screens.mutation.actions.try-again: refused for its version, an earlier try may be what changed it', async ({ page, service }) => {
  await openUpdateBook(page, service);
  await box(page, 'title').fill('Mine');
  service.next('updateBook', { kind: 'drop', when: 'after' });
  await send(page).click();
  await expect(page.getByText(CHANGED)).toBeVisible();
  await expect(page.getByText(/earlier/)).toBeVisible();
  await expect(page.getByText(NOTHING_CHANGED, { exact: true })).toHaveCount(0);
  expect(service.ranCount('updateBook')).toBe(1);
});

test('ui.everywhere.offers-on-records: in blocks in sight, in a table and for a link behind a button', async ({ page }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  const inline = answer(page).getByRole('group', { name: `Operations on book ${IDS.bookFull}`, exact: true });
  await expect(inline.getByRole('button', { name: /^updateBook/ })).toBeVisible();
  const link = answer(page).getByRole('button', { name: `Operations on shelf ${IDS.shelfFiction}`, exact: true });
  await expect(link.first()).toBeVisible();
  await answer(page).getByRole('button', { name: 'Table', exact: true }).or(answer(page).getByRole('radio', { name: 'Table', exact: true })).first().click();
  await expect(inline).toHaveCount(0);
  await expect((await openOffers(page, 'book', IDS.bookFull)).filter({ hasText: /^updateBook/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await pickOffer(page, 'book', IDS.bookFull, 'updateBook');
  await expect(box(page, 'title')).toHaveValue('A Wizard of Earthsea');
});

for (const [changed, now] of [[true, 2], [false, 1]] as const) {
  test(`ui.screens.mutation.rules.changed-since: back from a new sign-in, a record that ${changed ? 'changed' : 'did not change'} meanwhile`, async ({ page, service, issuer }) => {
    await signIn(page, onRecord('updateBook', IDS.bookFull));
    await box(page, 'title').fill('Mine');
    await endSignInAt(page, service, issuer, 'updateBook');
    await send(page).click();
    if (changed) Object.assign(service.data().books[0]!, { title: 'Theirs', version: now });
    await signInAgain(page).click();
    await expect(box(page, 'title')).toHaveValue('Mine');
    await expect(summary(page)).toHaveText(new RegExp(`Record version.*${now}`));
    await expect(page.getByRole('listitem').filter({ hasText: 'title is now Theirs' })).toHaveCount(changed ? 1 : 0);
    await expect(page.getByText('Check these before you send it')).toHaveCount(changed ? 1 : 0);
  });
}

test('ui.screens.mutation.rules.changed-since: their own edit isn’t taken for someone else’s after a new sign-in', async ({ page, service, issuer }) => {
  await signIn(page, onRecord('updateBook', IDS.bookFull));
  await box(page, 'title').fill('Mine');
  await send(page).click();
  await expect(page.getByText('It worked.')).toBeVisible();
  await endSignInAt(page, service, issuer, 'updateBook');
  await button(page, 'Run it again').click();
  await expect(summary(page)).toHaveText(/Record version.*2/);
  await send(page).click();
  await signInAgain(page).click();
  await expect(summary(page)).toHaveText(/Record version.*2/);
  await expect(page.getByText('The record has changed since this form was filled in.')).toHaveCount(0);
});
