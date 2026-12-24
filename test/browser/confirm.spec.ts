/** The screen that asks before a mutation that destroys is sent. */
import {
  answer, asksBeforeUnload, at, box, button, expect, field, heading, IDS, NOTHING_CHANGED, onRecord, pressTwiceAtOnce, sent, signInAs, stopClock, test, UNKNOWN, WORKED,
} from './mutation-support.ts';
import type { Page } from '@playwright/test';
import type { FakeService } from '../fake/service.ts';

const asked = (page: Page) => heading(page, 'Send withdrawShelf?');
const value = (page: Page, name: string) => page.locator('.sent-values > div').filter({ has: page.locator(`dt code:text-is("${name}")`) }).locator('dd').first();

async function openForm(page: Page): Promise<void> {
  await signInAs(page, 'librarian', onRecord('withdrawShelf', IDS.shelfFiction));
  await box(page, 'moveBooksTo').fill(IDS.shelfMarkup);
  await box(page, 'reason').fill('Two\nlines');
}

test('ui.screens.confirm.shows: the operation, the record and every other value', async ({ page, service }) => {
  await openForm(page);
  await button(page, 'Send').click();
  await expect(asked(page)).toBeVisible();
  const main = page.getByRole('main');
  await expect(main).toContainText('destructive');
  await expect(main).toContainText('Removes a shelf, moving its books elsewhere.');
  const record = page.locator('.confirm-record');
  await expect(record).toContainText('shelf');
  await expect(record).toContainText('A1 · Fiction');
  await expect(record).toContainText(IDS.shelfFiction);
  await expect(value(page, 'moveBooksTo')).toContainText('B2 · <a href="https://evil.example">Click me</a>');
  await expect(value(page, 'moveBooksTo')).toContainText(IDS.shelfMarkup);
  await expect(value(page, 'reason')).toHaveText('Two\nlines', { useInnerText: true });
  await expect(main.locator('a:not(.record-label[href^="/admin/queries/"])')).toHaveCount(0);
  // The record's ID isn't among the others.
  await expect(page.locator('.sent-values dt')).toHaveText(['moveBooksTo', 'reason']);
  expect(sent(service, 'withdrawShelf')).toEqual([]);
});

test('ui.screens.confirm.shows.values: no value and an empty text are told apart, and what is left out isn’t there', async ({ page }) => {
  await signInAs(page, 'librarian', onRecord('withdrawShelf', IDS.shelfFiction));
  await button(field(page, 'reason'), 'Use an empty text').click();
  await button(page, 'Send').click();
  await expect(value(page, 'reason')).toHaveText('empty text');
  await expect(page.locator('.sent-values dt')).toHaveText(['reason']);
  await button(page, 'Cancel').click();
  await button(field(page, 'moveBooksTo'), 'Send no value for moveBooksTo').click();
  await button(page, 'Send').click();
  await expect(value(page, 'moveBooksTo')).toHaveText('no value');
});

test('ui.screens.confirm.states.loading: at most 10 seconds, with the ID in the label’s place', async ({ page, service }) => {
  await page.clock.install();
  await openForm(page);
  await expect(field(page, 'moveBooksTo')).toContainText('Click me');
  await stopClock(page);
  // One look-up for each of the two, at once.
  service.next('shelf', { kind: 'hold' });
  service.next('shelf', { kind: 'hold' });
  await button(page, 'Send').click();
  await expect(asked(page)).toBeVisible();
  await expect(value(page, 'reason')).toContainText('Two');
  await expect(value(page, 'moveBooksTo')).toHaveText(IDS.shelfMarkup);
  await expect(button(page, 'Confirm')).toBeDisabled();
  await page.clock.runFor(9_900);
  await expect(button(page, 'Confirm')).toBeDisabled();
  await page.clock.runFor(200);
  await expect(button(page, 'Confirm')).toBeEnabled();
  await expect(value(page, 'moveBooksTo')).toHaveText(IDS.shelfMarkup);
});

test('ui.screens.confirm.states.error: the ID in its place without a word, and confirming is offered', async ({ page, service }) => {
  await openForm(page);
  await expect(field(page, 'moveBooksTo')).toContainText('Click me');
  await expect(field(page, 'id')).toContainText('Fiction');
  for (let i = 0; i < 2; i++) service.next('shelf', { kind: 'error', code: 'INTERNAL_SERVER_ERROR', message: 'Broken.' });
  await button(page, 'Send').click();
  await expect(button(page, 'Confirm')).toBeEnabled();
  await expect(page.locator('.confirm-record')).toHaveText(new RegExp(`^shelf\\s*${IDS.shelfFiction}$`));
  await expect(page.getByRole('main')).not.toContainText(/Broken|couldn|fail|error/i);
});

test('ui.screens.confirm.actions.confirm: sends exactly the values shown, once, and shows what came of it', async ({ page, service }) => {
  await openForm(page);
  await button(page, 'Send').click();
  await expect(button(page, 'Confirm')).toBeEnabled();
  await pressTwiceAtOnce(button(page, 'Confirm'));
  await expect(page.getByText(WORKED)).toBeVisible();
  await expect(heading(page, 'withdrawShelf')).toBeVisible();
  await expect(answer(page)).toContainText(/movedCount\s*\D*23/);
  expect(sent(service, 'withdrawShelf')).toEqual([{ id: IDS.shelfFiction, moveBooksTo: IDS.shelfMarkup, reason: 'Two\nlines' }]);
  await expect(box(page, 'reason')).toHaveValue('Two\nlines');
  // Sending the same again asks again.
  await button(page, 'Run it again').click();
  await button(page, 'Send').click();
  await expect(asked(page)).toBeVisible();
  expect(sent(service, 'withdrawShelf')).toHaveLength(1);
});

test('ui.screens.confirm.actions.confirm: fails as send says, and trying again doesn’t ask', async ({ page, service }) => {
  await page.clock.install();
  await signInAs(page, 'librarian', onRecord('withdrawShelf', IDS.shelfFiction));
  await box(page, 'reason').fill('No target');
  await button(page, 'Send').click();
  await button(page, 'Confirm').click();
  await expect(page.getByText(NOTHING_CHANGED)).toBeVisible();
  await expect(answer(page)).toContainText('ShelfNotEmpty');
  await expect(box(page, 'reason')).toBeEnabled();
  await box(page, 'moveBooksTo').fill(IDS.shelfMarkup);
  await stopClock(page);
  const held = service.next('withdrawShelf', { kind: 'hold' });
  await button(page, 'Send').click();
  await button(page, 'Confirm').click();
  await held.reached;
  await page.clock.runFor(60_001);
  await expect(page.getByText(UNKNOWN)).toBeVisible();
  await button(page, 'Try again').click();
  await expect(page.getByText(WORKED)).toBeVisible();
  await expect(asked(page)).toHaveCount(0);
  expect(sent(service, 'withdrawShelf')).toHaveLength(3);
});

test('ui.screens.confirm.actions.cancel: nothing is sent and the form is as filled in', async ({ page, service }) => {
  await openForm(page);
  await button(page, 'Send').click();
  await expect(asked(page)).toBeVisible();
  await pressTwiceAtOnce(button(page, 'Cancel'));
  await expect(heading(page, 'withdrawShelf')).toBeVisible();
  await expect(box(page, 'reason')).toHaveValue('Two\nlines');
  await expect(box(page, 'moveBooksTo')).toHaveValue(IDS.shelfMarkup);
  await expect(box(page, 'reason')).toBeEnabled();
  expect(sent(service, 'withdrawShelf')).toEqual([]);
});

test('ui.screens.confirm: going back, forward or reloading sends nothing', async ({ page, service }) => {
  await openForm(page);
  const address = page.url();
  await pressTwiceAtOnce(button(page, 'Send'));
  await expect(asked(page)).toBeVisible();
  // It has no address of its own.
  expect(page.url()).toBe(address);
  await page.goBack();
  await expect(heading(page, 'withdrawShelf')).toBeVisible();
  await expect(box(page, 'reason')).toHaveValue('Two\nlines');
  await page.goForward();
  await expect(heading(page, 'withdrawShelf')).toBeVisible();
  await expect(box(page, 'reason')).toHaveValue('Two\nlines');
  await button(page, 'Send').click();
  await expect(asked(page)).toBeVisible();
  expect(await asksBeforeUnload(page)).toBe(true);
  page.once('dialog', (dialog) => void dialog.accept());
  await page.reload();
  await expect(heading(page, 'withdrawShelf')).toBeVisible();
  await expect(box(page, 'reason')).toHaveValue('');
  expect(sent(service, 'withdrawShelf')).toEqual([]);
});

test('ui.screens.confirm: opened at once on a record, cancelled into its form', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/book', `&record=${IDS.bookFull}`));
  await answer(page).getByRole('button', { name: /deleteBook/ }).click();
  await expect(heading(page, 'Send deleteBook?')).toBeVisible();
  await expect(page.locator('.confirm-record')).toContainText('A Wizard of Earthsea (A1 · Fiction)');
  await button(page, 'Cancel').click();
  await expect(heading(page, 'deleteBook')).toBeVisible();
  await expect(box(page, 'id')).toHaveValue(IDS.bookFull);
  await page.goBack();
  await expect(heading(page, 'book')).toBeVisible();
  await answer(page).getByRole('button', { name: /deleteBook/ }).click();
  await expect(heading(page, 'Send deleteBook?')).toBeVisible();
  await button(page, 'Confirm').click();
  await expect(page.getByText(WORKED)).toBeVisible();
  await expect(heading(page, 'deleteBook')).toBeVisible();
  expect(sent(service, 'deleteBook')).toEqual([{ id: IDS.bookFull }]);
});

test('ui.screens.confirm: a form with something wrong isn’t asked about', async ({ page, service }: { page: Page; service: FakeService }) => {
  await signInAs(page, 'librarian', onRecord('withdrawShelf', IDS.shelfFiction));
  await button(page, 'Send').click();
  await expect(box(page, 'reason')).toHaveAttribute('aria-invalid', 'true');
  await expect(asked(page)).toHaveCount(0);
  expect(sent(service, 'withdrawShelf')).toEqual([]);
});

test('ui.screens.confirm.shows.values: lists, objects and IDs in them, as values-as-shown says', async ({ page, service }) => {
  service.change({ operation: 'withdrawShelf', addArgument: { name: 'instead', type: '[NewBook!]', description: null, refersTo: null } });
  await openForm(page);
  await button(page, 'Add an item to instead').click();
  const item = field(page, 'Item 1');
  await box(item, 'title').fill('<b>Bold</b>');
  await box(item, 'shelfId').fill(IDS.shelfMarkup);
  await box(item, 'rating').fill('01.500');
  await field(item, 'signed').getByRole('radio', { name: 'Yes' }).check();
  await field(item, 'lastSeenAt').getByLabel('Date', { exact: true }).fill('2025-07-01');
  await field(item, 'lastSeenAt').getByLabel('Time', { exact: true }).fill('14:05');
  // Emptied again, it is an empty list and not left out.
  await button(item, 'Add an item to tags').click();
  await button(item, 'Remove item 1 of tags').click();
  await button(page, 'Send').click();
  const instead = value(page, 'instead');
  await expect(instead.locator('dt')).toHaveText(['title', 'shelfId', 'rating', 'signed', 'lastSeenAt', 'tags']);
  await expect(instead).toContainText('<b>Bold</b>');
  await expect(instead).toContainText('Click me');
  await expect(instead).toContainText('01.500');
  await expect(instead).toContainText('-07:00');
  await expect(instead).toContainText('empty list');
  await expect(button(page, 'Confirm')).toBeEnabled();
  // Whichever was pressed first is the answer.
  await page.evaluate(() => {
    const named = (name: string) => [...document.querySelectorAll('button')].find((one) => one.textContent === name)!;
    const [confirm, cancel] = [named('Confirm'), named('Cancel')];
    cancel.click();
    confirm.click();
  });
  await expect(heading(page, 'withdrawShelf')).toBeVisible();
  await page.waitForTimeout(200);
  expect(sent(service, 'withdrawShelf')).toEqual([]);
});

test('ui.screens.confirm: going back from the record leads to the question again', async ({ page, service }) => {
  await openForm(page);
  await button(page, 'Send').click();
  await page.locator('.confirm-record .record-label').click();
  await expect(heading(page, 'shelf')).toBeVisible();
  await page.goBack();
  await expect(asked(page)).toBeVisible();
  await expect(value(page, 'reason')).toHaveText('Two\nlines', { useInnerText: true });
  await button(page, 'Cancel').click();
  await expect(heading(page, 'withdrawShelf')).toBeVisible();
  await expect(box(page, 'reason')).toHaveValue('Two\nlines');
  expect(sent(service, 'withdrawShelf')).toEqual([]);
});

test('ui.screens.confirm: Escape that closes the tenants’ list doesn’t answer the question, the next does', async ({ page }) => {
  await openForm(page);
  await button(page, 'Send').click();
  await expect(asked(page)).toBeVisible();
  await button(page, 'Change tenant').click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('navigation', { name: 'Other tenants' })).toHaveCount(0);
  await expect(asked(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(heading(page, 'withdrawShelf')).toBeVisible();
});
