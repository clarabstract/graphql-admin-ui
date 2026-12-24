/** How a form starts from the record it acts on, and how that record is read. */
import type { Page } from '@playwright/test';
import {
  answer, at, box, button, expect, field, heading, IDS, onRecord, pauseBetweenPresses, sending, sent, signInAs, state, stopClock, test, WORKED,
} from './mutation-support.ts';
import { openOffers, pickOffer } from './record-menu.ts';

const send = (page: Page) => button(page, 'Send');
const note = (page: Page, name: string) => field(page, name).locator('> .field-note');
const READING = 'Reading the record…';

test('ui.screens.mutation.rules.starts-as-the-record: every tied value, by its type', async ({ page, service }) => {
  await signInAs(page, 'librarian', onRecord('updateBook', IDS.bookFull));
  await expect(box(page, 'title')).toHaveValue('A Wizard of Earthsea');
  await expect(box(page, 'blurb')).toHaveValue('A boy learns the names of things.');
  await expect(box(page, 'pages')).toHaveValue('183');
  await expect(box(page, 'rating')).toHaveValue('4.90');
  await expect(field(page, 'signed').getByRole('radio', { name: 'Yes' })).toBeChecked();
  await expect(field(page, 'format').getByRole('combobox')).toHaveValue('HARDBACK');
  // A link gives its ID, and its label shows beside it.
  await expect(box(page, 'shelfId')).toHaveValue(IDS.shelfFiction);
  await expect(field(page, 'shelfId')).toContainText('A1 · Fiction');
  await expect(box(field(page, 'price'), 'amount')).toHaveValue('24.50');
  await expect(box(field(page, 'price'), 'currency')).toHaveValue('CAD');
  await expect(field(page, 'tags').locator('textarea')).toHaveCount(2);
  await expect(field(page, 'tags').locator('textarea').last()).toHaveValue('classic');
  expect(sent(service, 'updateBook')).toEqual([]);
});

test('ui.screens.mutation.rules.starts-as-the-record: null shows as no value', async ({ page }) => {
  await signInAs(page, 'librarian', onRecord('updateBook', IDS.bookEmpty));
  await expect(state(page, 'title')).toHaveText('Sent as an empty text.');
  for (const name of ['pages', 'rating', 'acquiredOn', 'lastSeenAt', 'price']) {
    await expect(field(page, name)).toHaveClass(/field-is-null/);
  }
  await expect(state(page, 'tags')).toHaveText('Sent as an empty list.');
});

test('ui.screens.mutation.rules.starts-as-the-record: the current value comes before a default, and nothing is guessed from a name', async ({ page, service }) => {
  const code = { kind: 'property', entity: 'shelf', property: 'code' } as const;
  service.change({ operation: 'renameShelf', addArgument: { name: 'mark', type: 'String', description: null, default: 'X0', refersTo: code } });
  service.change({ operation: 'renameShelf', addArgument: { name: 'code', type: 'String', description: null, refersTo: null } });
  await signInAs(page, 'librarian', onRecord('renameShelf', IDS.shelfFiction));
  await expect(box(page, 'mark')).toHaveValue('A1');
  await expect(field(page, 'code')).toHaveClass(/field-is-left-out/);
  // Not known, it is never at its default.
  service.next('shelf', { kind: 'error', code: 'INTERNAL_SERVER_ERROR' });
  service.next('shelf', { kind: 'error', code: 'INTERNAL_SERVER_ERROR' });
  await page.reload();
  await expect(note(page, 'mark')).toContainText('The record’s current value isn’t known.');
  await expect(field(page, 'mark')).toHaveClass(/field-is-left-out/);
  await expect(box(page, 'mark')).toHaveValue('');
  // Needed, it is blank.
  await expect(state(page, 'name')).toHaveText('Not filled in yet.');
  await send(page).click();
  await expect(box(page, 'name')).toHaveAttribute('aria-invalid', 'true');
  expect(sent(service, 'renameShelf')).toEqual([]);
});

test('ui.screens.mutation.rules.starts-as-the-record: also for an ID that is typed, and for another one after it', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('mutations/updateBook'));
  await expect(field(page, 'title')).toHaveClass(/field-is-left-out/);
  await box(page, 'id').fill(` ${IDS.bookFull.toUpperCase()} `);
  await expect(box(page, 'title')).toHaveValue('A Wizard of Earthsea');
  await box(page, 'blurb').fill('Mine');
  await box(page, 'id').fill(IDS.bookLost);
  await expect(box(page, 'title')).toHaveValue('The Missing Atlas');
  await expect(box(page, 'blurb')).toHaveValue('Mine');
  await expect(field(page, 'signed').getByRole('radio', { name: 'No', exact: true })).toBeChecked();
  await expect(field(page, 'tags').locator('textarea')).toHaveCount(0);
  await send(page).click();
  await expect(page.getByText(WORKED)).toBeVisible();
  expect(sent(service, 'updateBook')[0]).toMatchObject({ id: IDS.bookLost, changes: { title: 'The Missing Atlas', blurb: 'Mine' } });
});

test('ui.screens.mutation.rules.reads-the-record: not sent while reading, and what the person touched is kept', async ({ page, service }) => {
  await signInAs(page, 'librarian');
  await expect(heading(page, 'library')).toBeVisible();
  const held = service.next('book', { kind: 'hold' });
  // The label beside the ID asks as well.
  const label = service.next('book', { kind: 'hold' });
  await page.goto(onRecord('updateBook', IDS.bookFull));
  await held.reached;
  await expect(page.getByText(READING)).toBeVisible();
  await box(page, 'title').fill('Typed meanwhile');
  await sending(page, 'pages', 'No value').click();
  await send(page).click({ force: true });
  await page.locator('form').evaluate((form: HTMLFormElement) => form.requestSubmit());
  await page.waitForTimeout(200);
  expect(sent(service, 'updateBook')).toEqual([]);
  held.release();
  label.release();
  await expect(box(page, 'rating')).toHaveValue('4.90');
  await expect(box(page, 'title')).toHaveValue('Typed meanwhile');
  await expect(field(page, 'pages')).toHaveClass(/field-is-null/);
  await pauseBetweenPresses(page);
  await send(page).click();
  await expect(page.getByText(WORKED)).toBeVisible();
  expect(sent(service, 'updateBook')[0]!['changes']).toMatchObject({ title: 'Typed meanwhile', pages: null, rating: '4.90' });
});

test('ui.screens.mutation.rules.reads-the-record: an ID that was broken and mended while its record was read is read', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('mutations/updateBook'));
  const reads = [service.next('book', { kind: 'hold' }), service.next('book', { kind: 'hold' })];
  await box(page, 'id').fill(IDS.bookFull);
  await reads[0]!.reached;
  await box(page, 'id').press('End');
  await box(page, 'id').press('Backspace');
  for (const read of reads) read.release();
  await expect(page.getByText(READING)).toHaveCount(0);
  await box(page, 'id').press('1');
  await expect(box(page, 'id')).toHaveValue(IDS.bookFull);
  await expect(box(page, 'title')).toHaveValue('A Wizard of Earthsea');
});

/** From the answer of `books`, so the record is in hand, onto updateBook. */
async function openFromBooks(page: Page): Promise<void> {
  await pickOffer(page, 'book', IDS.bookFull, 'updateBook');
  await expect(heading(page, 'updateBook')).toBeVisible();
}

test('ui.screens.mutation.rules.reads-the-record: failing, it takes the record they started from and says so, with a way to read again', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await expect(answer(page)).toContainText('A Wizard of Earthsea');
  service.data().books[0]!.title = 'Renamed since';
  service.next('book', { kind: 'error', code: 'INTERNAL_SERVER_ERROR' });
  await openFromBooks(page);
  await expect(page.getByText('The record couldn’t be read just now.')).toBeVisible();
  await expect(box(page, 'title')).toHaveValue('A Wizard of Earthsea');
  await expect(note(page, 'title')).toContainText('out of date');
  await box(page, 'blurb').fill('By hand');
  // It isn't said of what the person has changed.
  await expect(note(page, 'blurb')).toHaveCount(0);
  const again = service.next('book', { kind: 'hold' });
  await button(page, 'Read the record again').click();
  await again.reached;
  await send(page).click({ force: true });
  expect(sent(service, 'updateBook')).toEqual([]);
  again.release();
  await expect(box(page, 'title')).toHaveValue('Renamed since');
  await expect(box(page, 'blurb')).toHaveValue('By hand');
  await expect(note(page, 'title')).toHaveCount(0);
});

test('ui.screens.mutation.rules.reads-the-record: 10 seconds at most, and a later answer is dropped', async ({ page, service }) => {
  await page.clock.install();
  await signInAs(page, 'librarian', at('queries/books'));
  await expect(answer(page)).toContainText('A Wizard of Earthsea');
  service.data().books[0]!.title = 'Renamed since';
  // A menu needs the clock to open.
  const offers = await openOffers(page, 'book', IDS.bookFull);
  await expect(offers.first()).toBeVisible();
  await stopClock(page);
  const held = service.next('book', { kind: 'hold' });
  await offers.filter({ hasText: 'updateBook' }).click();
  await expect(heading(page, 'updateBook')).toBeVisible();
  await held.reached;
  await page.clock.runFor(9_900);
  await expect(page.getByText(READING)).toBeVisible();
  await page.clock.runFor(200);
  await expect(note(page, 'title')).toContainText('out of date');
  await expect(box(page, 'title')).toHaveValue('A Wizard of Earthsea');
  held.release();
  await page.waitForTimeout(400);
  await expect(box(page, 'title')).toHaveValue('A Wizard of Earthsea');
  await expect(note(page, 'title')).toContainText('out of date');
});

test('ui.screens.mutation.rules.reads-the-record: an answer with another record isn’t used', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await expect(answer(page)).toContainText('A Wizard of Earthsea');
  await page.route('**/graphql', async (route) => {
    if (!route.request().postData()?.includes('"admin-ui:book"')) return route.fallback();
    const response = await route.fetch();
    const body = (await response.text()).replaceAll(IDS.bookFull, IDS.bookLost).replaceAll('A Wizard of Earthsea', 'Someone else’s');
    await route.fulfill({ response, body });
  });
  await openFromBooks(page);
  await expect(note(page, 'title')).toContainText('out of date');
  await expect(box(page, 'title')).toHaveValue('A Wizard of Earthsea');
  expect(sent(service, 'book').length).toBeGreaterThan(0);
});

test('ui.screens.mutation.rules.reads-the-record: with no query to read it, from the record they started from or not known', async ({ page, service }) => {
  service.change({ removeOperation: 'book' });
  await signInAs(page, 'librarian', at('queries/books'));
  await openFromBooks(page);
  await expect(box(page, 'title')).toHaveValue('A Wizard of Earthsea');
  await expect(note(page, 'title')).toContainText('out of date');
  await page.reload();
  await expect(note(page, 'title')).toContainText('The record’s current value isn’t known.');
  await expect(field(page, 'title')).toHaveClass(/field-is-left-out/);
});

test('ui.screens.mutation.rules.reads-the-record: when it finds nothing the form says so', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await expect(answer(page)).toContainText('A Wizard of Earthsea');
  service.data().books.splice(0, 1);
  await openFromBooks(page);
  await expect(page.getByText('There is no such record.')).toBeVisible();
  await expect(button(page, 'Read the record again')).toBeVisible();
});

test('ui.screens.mutation.rules.starts-as-the-record: an input object that may be left out is added when a value in it is tied', async ({ page, service }) => {
  service.change({ operation: 'markLost', addArgument: { name: 'also', type: 'BookChanges', description: null, refersTo: null } });
  service.change({ operation: 'markLost', addArgument: { name: 'fee', type: 'PriceInput', description: null, refersTo: null } });
  await signInAs(page, 'librarian', onRecord('markLost', IDS.bookFull));
  await expect(field(page, 'also')).toHaveClass(/field-is-value/);
  await expect(box(field(page, 'also'), 'title')).toHaveValue('A Wizard of Earthsea');
  await expect(field(page, 'fee')).toHaveClass(/field-is-left-out/);
});

test('ui.screens.mutation.rules.checked-before-sending: what the record fills in is no longer said to be wrong', async ({ page }) => {
  await signInAs(page, 'librarian', at('mutations/renameShelf'));
  await send(page).click();
  await expect(box(page, 'name')).toHaveAttribute('aria-invalid', 'true');
  await box(page, 'id').fill(IDS.shelfFiction);
  await expect(box(page, 'name')).toHaveValue('Fiction');
  await expect(box(page, 'name')).toHaveAttribute('aria-invalid', 'false');
  await expect(page.locator('.field-problem')).toHaveCount(0);
});

test('ui.everywhere.records-by-label: a label in a form opens its record, and going back finds what was typed', async ({ page, service }) => {
  await signInAs(page, 'librarian', onRecord('updateBook', IDS.bookFull));
  await expect(box(page, 'title')).toHaveValue('A Wizard of Earthsea');
  await box(page, 'title').fill('Half typed');
  const label = field(page, 'shelfId').getByRole('link', { name: 'A1 · Fiction', exact: true });
  await label.click();
  await expect(heading(page, 'shelf')).toBeVisible();
  await expect(answer(page)).toContainText('Fiction');
  // On the record's own screen it leads nowhere else.
  await expect(answer(page).getByRole('link', { name: 'A1 · Fiction' })).toHaveCount(0);
  await page.goBack();
  await expect(box(page, 'title')).toHaveValue('Half typed');
  await expect(label).toBeVisible();
  expect(sent(service, 'updateBook')).toEqual([]);
});

test('ui.everywhere.records-by-label: after a change the form calls the record by its new name', async ({ page, service }) => {
  await signInAs(page, 'librarian', onRecord('updateBook', IDS.bookFull));
  await expect(field(page, 'id').locator('.record-label')).toContainText('A Wizard of Earthsea');
  await box(page, 'title').fill('The Tombs of Atuan');
  await button(page, 'Send').click();
  await expect(page.getByText(WORKED)).toBeVisible();
  await expect(field(page, 'id').locator('.record-label')).toContainText('The Tombs of Atuan');
  // And asks for it once, not over and over.
  const asked = service.requests.length;
  await page.waitForTimeout(1000);
  expect(service.requests.length).toBe(asked);
  await button(page, 'Run it again').click();
  await expect(field(page, 'id').locator('.record-label')).toContainText('The Tombs of Atuan');
});
