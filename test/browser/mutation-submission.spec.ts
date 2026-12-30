/** The rules on sending: once, tries, unknown outcomes, late answers. */
import type { Page } from '@playwright/test';
import {
  answer, asksBeforeUnload, at, box, button, expect, field, heading, IDS, MAY_HAVE_GONE, NOTHING_CHANGED, onRecord, openCreateBook, openUpdateBook,
  pauseBetweenPresses, pressTwiceAtOnce, sent, signInAs, stopClock, TENANTS, test, TWICE, UNKNOWN, WORKED,
} from './mutation-support.ts';

const TRYING = 'No answer yet. Trying again…';

test('ui.screens.mutation.states.sending: the values sent, unchangeable, and that it runs', async ({ page, service }) => {
  await openUpdateBook(page, service);
  await box(page, 'title').fill('Being sent');
  const held = service.next('updateBook', { kind: 'hold' });
  await button(page, 'Send').click();
  await held.reached;
  await expect(page.getByText('Sending…')).toBeVisible();
  await expect(box(page, 'title')).toHaveValue('Being sent');
  await expect(page.locator('form').locator('input:enabled, textarea:enabled, select:enabled')).toHaveCount(0);
  await expect(page.getByText(WORKED)).toHaveCount(0);
  // Neither the button nor Enter sends it again.
  await button(page, 'Send').click({ force: true });
  await page.locator('form').evaluate((form: HTMLFormElement) => form.requestSubmit());
  held.release();
  await expect(page.getByText(WORKED)).toBeVisible();
  expect(sent(service, 'updateBook')).toHaveLength(1);
});

test('ui.screens.mutation.rules.one-submission-once: however often it is pressed', async ({ page, service }) => {
  await openUpdateBook(page, service);
  await box(page, 'title').fill('Pressed twice');
  await pressTwiceAtOnce(button(page, 'Send'));
  await expect(page.getByText(WORKED)).toBeVisible();
  expect(sent(service, 'updateBook')).toHaveLength(1);
  await pauseBetweenPresses(page);
  await pressTwiceAtOnce(button(page, 'Run it again'));
  await expect(button(page, 'Send')).toBeEnabled();
  expect(sent(service, 'updateBook')).toHaveLength(1);
});

test('ui.screens.mutation.rules.one-submission-once: a fresh random key for each submission, sent once', async ({ page, service }) => {
  await openCreateBook(page, 'A Wizard of Earthsea');
  await pressTwiceAtOnce(button(page, 'Send'));
  await expect(page.getByText(NOTHING_CHANGED)).toBeVisible();
  // The same values again are another submission.
  await button(page, 'Send').click();
  await expect.poll(() => sent(service, 'createBook').length).toBe(2);
  await expect(page.getByText(NOTHING_CHANGED)).toBeVisible();
  await box(page, 'title').fill('Not there yet');
  await button(page, 'Send').click();
  await expect(page.getByText(WORKED)).toBeVisible();
  const all = sent(service, 'createBook');
  expect(all).toHaveLength(3);
  const keys = all.map(({ idempotencyKey }) => idempotencyKey);
  expect(new Set(keys).size).toBe(3);
  for (const key of keys) expect(key).toMatch(/^[0-9a-f-]{32,}$/);
  // A mutation that is declared idempotent has none.
  await page.goto(onRecord('markLost', IDS.bookFull));
  await button(page, 'Send').click();
  await expect(page.getByText(WORKED)).toBeVisible();
  expect(sent(service, 'markLost')).toEqual([{ id: IDS.bookFull }]);
});

test('ui.screens.mutation.rules.retries-idempotent: three more tries after 1, 2 and 4 seconds, and by hand from the start', async ({ page, service }) => {
  await page.clock.install();
  await openUpdateBook(page, service);
  await box(page, 'title').fill('Tried and tried');
  await stopClock(page);
  for (let i = 0; i < 8; i++) service.next('updateBook', { kind: 'drop' });
  const count = () => sent(service, 'updateBook').length;
  await button(page, 'Send').click();
  for (let round = 0; round < 2; round++) {
    const before = round * 4;
    for (const [index, wait] of [1000, 2000, 4000].entries()) {
      await expect.poll(count).toBe(before + index + 1);
      await expect(page.getByText(TRYING)).toBeVisible();
      // Let the page hear that the connection broke before its clock moves.
      await page.waitForTimeout(150);
      await page.clock.runFor(wait - 1);
      await page.waitForTimeout(100);
      expect(count()).toBe(before + index + 1);
      await page.clock.runFor(1);
    }
    await expect.poll(count).toBe(before + 4);
    await expect(page.getByText(UNKNOWN)).toBeVisible();
    await page.clock.runFor(120_000);
    expect(count()).toBe(before + 4);
    if (round === 0) await button(page, 'Try again').click();
  }
  const all = sent(service, 'updateBook');
  for (const one of all) expect(one).toEqual(all[0]);
  const headers = service.requests.filter(({ body }) => body.includes('mutation updateBook(')).map(({ headers: h }) => [h.authorization, h['tenant-id']]);
  expect(new Set(headers.map(String)).size).toBe(1);
});

test('ui.screens.mutation.rules.retries-idempotent: none after a try that timed out', async ({ page, service }) => {
  await page.clock.install();
  await openUpdateBook(page, service);
  await box(page, 'title').fill('Too slow');
  await stopClock(page);
  const held = service.next('updateBook', { kind: 'hold' });
  await button(page, 'Send').click();
  await held.reached;
  await page.clock.runFor(59_900);
  await expect(page.getByText('Sending…')).toBeVisible();
  await page.clock.runFor(200);
  await expect(page.getByText(UNKNOWN)).toBeVisible();
  await expect(button(page, 'Try again')).toBeVisible();
  await expect(box(page, 'title')).toHaveValue('Too slow');
  await expect(box(page, 'title')).toBeDisabled();
  await page.clock.runFor(60_000);
  expect(sent(service, 'updateBook')).toHaveLength(1);
  // ui.screens.mutation.states.unknown-outcome: an answer after all shows as if in time.
  held.release();
  await expect(page.getByText(WORKED)).toBeVisible();
  await expect(page.getByText(UNKNOWN)).toHaveCount(0);
  await expect(answer(page)).toContainText('Too slow');
});

test('ui.screens.mutation.rules.retries-idempotent: none starts later than 60 seconds after the first', async ({ page, service }) => {
  await page.clock.install();
  await openUpdateBook(page, service);
  await stopClock(page);
  const slow = service.next('updateBook', { kind: 'hold', then: { kind: 'error', code: 'INTERNAL_SERVER_ERROR' } });
  service.next('updateBook', { kind: 'error', code: 'INTERNAL_SERVER_ERROR' });
  await button(page, 'Send').click();
  await slow.reached;
  await page.clock.runFor(58_500);
  slow.release();
  await expect(page.getByText(TRYING)).toBeVisible();
  await page.clock.runFor(1000);
  await expect.poll(() => sent(service, 'updateBook').length).toBe(2);
  // The next would start at 61.5 seconds.
  await expect(page.getByText(UNKNOWN)).toBeVisible();
  await page.clock.runFor(10_000);
  expect(sent(service, 'updateBook')).toHaveLength(2);
});

test('ui.screens.mutation.rules.retries-idempotent: a refusal of a later try ends them, and says an earlier one may have run', async ({ page, service }) => {
  await openUpdateBook(page, service);
  await box(page, 'title').fill('Maybe');
  service.next('updateBook', { kind: 'drop', when: 'after' });
  service.next('updateBook', { kind: 'error', code: 'BAD_USER_INPUT', message: 'Not now.' });
  await button(page, 'Send').click();
  await expect(page.getByText('Not now.')).toBeVisible();
  await expect(page.getByText('This try changed nothing, but an earlier one may have.')).toBeVisible();
  await expect(page.getByText(NOTHING_CHANGED)).toHaveCount(0);
  await expect(box(page, 'title')).toBeEnabled();
  await expect(box(page, 'title')).toHaveValue('Maybe');
  await page.waitForTimeout(2500);
  expect(sent(service, 'updateBook')).toHaveLength(2);
});

for (const [what, behaviour] of [
  ['INTERNAL_SERVER_ERROR', { kind: 'error', code: 'INTERNAL_SERVER_ERROR' }],
  ['a gateway page', { kind: 'answer', as: 'html' }],
  ['plain text', { kind: 'answer', as: 'text', status: 504 }],
  ['JSON of something else', { kind: 'answer', as: 'json' }],
  ['a broken connection', { kind: 'drop', when: 'after' }],
] as const) {
  test(`ui.screens.mutation.states.unknown-outcome: ${what}, for one that isn't idempotent`, async ({ page, service }) => {
    await page.clock.install();
    await openCreateBook(page, 'Once only');
    await stopClock(page);
    service.next('createBook', behaviour);
    await button(page, 'Send').click();
    await expect(page.getByText(UNKNOWN)).toBeVisible();
    await expect(page.getByText('The change may have been made: check before you send it again.')).toBeVisible();
    await expect(box(page, 'title')).toHaveValue('Once only');
    await expect(box(page, 'title')).toBeDisabled();
    await expect(button(page, 'Try again')).toHaveCount(0);
    await page.clock.runFor(120_000);
    expect(sent(service, 'createBook')).toHaveLength(1);
    // ui.screens.mutation.actions.change-after-unknown
    await button(page, 'Change it').click();
    await expect(page.getByText(MAY_HAVE_GONE)).toContainText(TWICE);
    await expect(box(page, 'title')).toHaveValue('Once only');
    await box(page, 'title').fill('Another');
    await button(page, 'Send').click();
    await expect(page.getByText(WORKED)).toBeVisible();
    const [first, second] = sent(service, 'createBook');
    expect(second!['idempotencyKey']).not.toBe(first!['idempotencyKey']);
  });
}

test('ui.screens.mutation.states.unknown-outcome: a non-idempotent one that times out, and its late answer', async ({ page, service }) => {
  await page.clock.install();
  await openCreateBook(page, 'Slowly made');
  await stopClock(page);
  const held = service.next('createBook', { kind: 'hold' });
  await button(page, 'Send').click();
  await held.reached;
  await page.clock.runFor(60_001);
  await expect(page.getByText(UNKNOWN)).toBeVisible();
  await page.clock.runFor(60_000);
  expect(sent(service, 'createBook')).toHaveLength(1);
  held.release();
  await expect(page.getByText(WORKED)).toBeVisible();
  await expect(answer(page)).toContainText('Slowly made');
});

test('ui.screens.mutation.states.unknown-outcome: a late refusal waits for every other try', async ({ page, service }) => {
  await page.clock.install();
  await openUpdateBook(page, service);
  await stopClock(page);
  const refusal = { kind: 'error', code: 'BAD_USER_INPUT', message: 'Refused late.' } as const;
  const first = service.next('updateBook', { kind: 'hold', then: refusal });
  const second = service.next('updateBook', { kind: 'hold', then: refusal });
  await button(page, 'Send').click();
  await first.reached;
  await page.clock.runFor(60_001);
  await button(page, 'Try again').click();
  await second.reached;
  await page.clock.runFor(60_001);
  await expect(page.getByText(UNKNOWN)).toBeVisible();
  first.release();
  await page.waitForTimeout(400);
  await expect(page.getByText(UNKNOWN)).toBeVisible();
  await expect(page.getByText('Refused late.')).toHaveCount(0);
  second.release();
  await expect(page.getByText('Refused late.')).toBeVisible();
  await expect(page.getByText(NOTHING_CHANGED)).toBeVisible();
});

test('ui.screens.mutation.actions.try-again: worked, whichever try it was', async ({ page, service }) => {
  await page.clock.install();
  await openUpdateBook(page, service);
  await box(page, 'title').fill('First or second');
  await stopClock(page);
  const first = service.next('updateBook', { kind: 'hold' });
  const second = service.next('updateBook', { kind: 'hold' });
  await button(page, 'Send').click();
  await first.reached;
  await page.clock.runFor(60_001);
  await pressTwiceAtOnce(button(page, 'Try again'));
  await second.reached;
  await expect(page.getByText(TRYING)).toBeVisible();
  expect(sent(service, 'updateBook')).toHaveLength(2);
  first.release();
  await expect(page.getByText(WORKED)).toBeVisible();
  second.release();
  await page.waitForTimeout(300);
  await expect(page.getByText(WORKED)).toBeVisible();
});

test('ui.screens.mutation.actions.try-again: not found says of the earlier tries that one may have run', async ({ page, service }) => {
  await signInAs(page, 'librarian', onRecord('renameShelf', IDS.shelfFiction));
  await expect(box(page, 'name')).toHaveValue('Fiction');
  service.next('renameShelf', { kind: 'drop', when: 'after' });
  await box(page, 'name').fill('Gone');
  await button(page, 'Send').click();
  await expect(page.getByText(TRYING)).toBeVisible();
  service.data().shelves.splice(0, 1);
  await expect(page.getByText('There is no such record.')).toBeVisible();
  await expect(page.getByText('This try changed nothing, but an earlier one may have.')).toBeVisible();
});

test('ui.screens.mutation.actions.change-after-unknown: what the earlier one came to shows in the message', async ({ page, service }) => {
  await page.clock.install();
  await openUpdateBook(page, service);
  await box(page, 'title').fill('Late but there');
  await stopClock(page);
  const held = service.next('updateBook', { kind: 'hold' });
  await button(page, 'Send').click();
  await held.reached;
  await page.clock.runFor(60_001);
  await button(page, 'Change it').click();
  await expect(page.getByText(MAY_HAVE_GONE)).toBeVisible();
  // It is declared idempotent, so nothing is said of twice.
  await expect(page.getByText(TWICE)).toHaveCount(0);
  await expect(box(page, 'title')).toHaveValue('Late but there');
  await box(page, 'title').fill('Changed meanwhile');
  held.release();
  await expect(page.getByText('The earlier submission did go through: it worked.')).toBeVisible();
  await expect(page.getByText(MAY_HAVE_GONE)).toHaveCount(0);
  await expect(box(page, 'title')).toHaveValue('Changed meanwhile');
  await expect(box(page, 'title')).toBeEnabled();
});

test('ui.screens.mutation.actions.change-after-unknown: a late refusal shows in the message', async ({ page, service }) => {
  await page.clock.install();
  await openCreateBook(page, 'A Wizard of Earthsea');
  await stopClock(page);
  const held = service.next('createBook', { kind: 'hold' });
  await button(page, 'Send').click();
  await held.reached;
  await page.clock.runFor(60_001);
  await button(page, 'Change it').click();
  held.release();
  const message = page.getByText('The earlier submission was refused and changed nothing');
  await expect(message).toContainText('DuplicateTitle');
  await expect(message).toContainText('There is a book of that title.');
  await expect(page.getByText(TWICE)).toHaveCount(0);
});

test('ui.screens.mutation.rules.retries-idempotent: leaving ends the tries, and a late answer is there on return', async ({ page, service }) => {
  await page.clock.install();
  await openUpdateBook(page, service);
  await box(page, 'title').fill('Left behind');
  await stopClock(page);
  const held = service.next('updateBook', { kind: 'hold' });
  await button(page, 'Send').click();
  await held.reached;
  await page.getByRole('link', { name: 'library' }).click();
  const dialog = page.getByRole('dialog', { name: 'Leave this screen?' });
  await expect(dialog).toBeVisible();
  await button(dialog, 'Leave').click();
  await expect(heading(page, 'library')).toBeVisible();
  // Still unknown, so the page is asked about.
  expect(await asksBeforeUnload(page)).toBe(true);
  await page.clock.runFor(120_000);
  expect(sent(service, 'updateBook')).toHaveLength(1);
  await page.goBack();
  await expect(page.getByText(UNKNOWN)).toBeVisible();
  await expect(box(page, 'title')).toHaveValue('Left behind');
  await page.goForward();
  await button(dialog, 'Leave').click();
  held.release();
  await expect.poll(() => service.ranCount('updateBook')).toBe(1);
  await expect.poll(() => asksBeforeUnload(page)).toBe(false);
  await page.goBack();
  await expect(page.getByText(WORKED)).toBeVisible();
  await expect(answer(page)).toContainText('Left behind');
  expect(sent(service, 'updateBook')).toHaveLength(1);
});

test('ui.screens.mutation.rules.retries-idempotent: leaving during a wait starts no further try', async ({ page, service }) => {
  await page.clock.install();
  await openUpdateBook(page, service);
  await stopClock(page);
  service.next('updateBook', { kind: 'drop' });
  await button(page, 'Send').click();
  await expect(page.getByText(TRYING)).toBeVisible();
  await page.getByRole('link', { name: 'library' }).click();
  await button(page, 'Leave').click();
  await expect(heading(page, 'library')).toBeVisible();
  await page.clock.runFor(60_000);
  expect(sent(service, 'updateBook')).toHaveLength(1);
  await page.goBack();
  await expect(page.getByText(UNKNOWN)).toBeVisible();
  await button(page, 'Try again').click();
  await expect(page.getByText(WORKED)).toBeVisible();
});

test('ui.screens.mutation.rules.retries-idempotent: a changed tenant ends them', async ({ page, service }) => {
  await openUpdateBook(page, service);
  service.next('updateBook', { kind: 'drop' });
  service.next('updateBook', { kind: 'drop' });
  await button(page, 'Send').click();
  await expect.poll(() => sent(service, 'updateBook').length).toBe(2);
  await button(page, 'Change tenant').click();
  await page.getByRole('link', { name: TENANTS.annex }).click();
  await button(page, 'Leave').click();
  await expect(page.getByRole('banner')).toContainText(TENANTS.annex);
  await page.waitForTimeout(3000);
  expect(sent(service, 'updateBook')).toHaveLength(2);
});

test('ui.screens.mutation.rules.retries-idempotent: signing out in another tab ends them', async ({ page, context, service }) => {
  await openUpdateBook(page, service);
  const other = await context.newPage();
  await other.goto(at('queries/shelves'));
  await expect(heading(other, 'shelves')).toBeVisible();
  service.next('updateBook', { kind: 'drop' });
  service.next('updateBook', { kind: 'drop' });
  await button(page, 'Send').click();
  await expect.poll(() => sent(service, 'updateBook').length).toBe(2);
  await button(other, 'Sign out').click();
  await button(other.getByRole('dialog'), 'Sign out').click();
  await expect(heading(page, 'Sign in')).toBeVisible();
  await page.waitForTimeout(3000);
  expect(sent(service, 'updateBook')).toHaveLength(2);
  await expect(page.locator('body')).not.toContainText(UNKNOWN);
});

test('ui.screens.mutation.states.worked: sent again only after asking to run it again', async ({ page, service }) => {
  await openCreateBook(page);
  await button(page, 'Send').click();
  await expect(page.getByText(WORKED)).toBeVisible();
  await expect(answer(page)).toContainText('Brand new');
  await expect(box(page, 'title')).toHaveValue('Brand new');
  await expect(box(page, 'title')).toBeDisabled();
  await page.locator('form').evaluate((form: HTMLFormElement) => form.requestSubmit());
  await expect(box(page, 'title')).toBeDisabled();
  await button(page, 'Run it again').click();
  await expect(box(page, 'title')).toBeEnabled();
  await expect(box(page, 'title')).toHaveValue('Brand new');
  await expect(box(page, 'shelfId')).toHaveValue(IDS.shelfFiction);
  expect(sent(service, 'createBook')).toHaveLength(1);
});

test('ui.screens.mutation.states.not-found', async ({ page, service }) => {
  const id = `${IDS.shelfFiction.slice(0, -1)}9`;
  await signInAs(page, 'librarian', at('mutations/renameShelf'));
  await box(page, 'id').fill(id);
  await expect(page.getByText('There is no such record.')).toBeVisible();
  await box(page, 'name').fill('Nowhere');
  // Without a record there is no version, so it asks for one.
  await button(page, 'Send').click();
  await box(page, 'expectedVersion').fill('1');
  await button(page, 'Send').click();
  await expect(page.getByText(NOTHING_CHANGED)).toContainText('There is no such record.');
  await expect(box(page, 'name')).toHaveValue('Nowhere');
  await expect(box(page, 'name')).toBeEnabled();
  await expect(page.getByText(WORKED)).toHaveCount(0);
  expect(service.ranCount('renameShelf')).toBe(1);
});

test('ui.screens.mutation.actions.send: a declared error, BAD_USER_INPUT and FORBIDDEN keep the form and say nothing changed', async ({ page, service }) => {
  await signInAs(page, 'librarian', onRecord('lendBook', IDS.bookFull));
  await box(page, 'memberId').fill(IDS.memberFull);
  await button(page, 'Send').click();
  await expect(page.getByText(NOTHING_CHANGED)).toBeVisible();
  await expect(answer(page)).toContainText('LimitReached');
  await expect(answer(page)).toContainText('They have as many as they may.');
  await expect(answer(page).locator('body, :scope')).toContainText(/current\s*3/);
  await expect(answer(page).locator('body, :scope')).toContainText(/limit\s*3/);
  for (const [code, message] of [['BAD_USER_INPUT', 'No good.'], ['FORBIDDEN', 'Not you.']] as const) {
    service.next('lendBook', { kind: 'error', code, message });
    await pauseBetweenPresses(page);
    await button(page, 'Send').click();
    await expect(page.getByRole('paragraph').filter({ hasText: message })).toContainText(NOTHING_CHANGED);
    await expect(box(page, 'memberId')).toHaveValue(IDS.memberFull);
    await expect(box(page, 'memberId')).toBeEnabled();
  }
  await expect(page.getByText('You may not run this.')).toBeVisible();
  await expect(page.getByText('No good.')).toHaveCount(0);
  expect(sent(service, 'lendBook')).toHaveLength(3);
});

test('ui.screens.mutation.rules.asks-before-losing-track', async ({ page, service }) => {
  await openUpdateBook(page, service);
  // What the record gave isn't the person's.
  expect(await asksBeforeUnload(page)).toBe(false);
  await box(page, 'title').fill('Not sent');
  await expect.poll(() => asksBeforeUnload(page)).toBe(true);
  const held = service.next('updateBook', { kind: 'hold' });
  await button(page, 'Send').click();
  await held.reached;
  expect(await asksBeforeUnload(page)).toBe(true);
  held.release();
  await expect(page.getByText(WORKED)).toBeVisible();
  expect(await asksBeforeUnload(page)).toBe(false);
  // It was all sent, though the form can be changed again.
  await button(page, 'Run it again').click();
  await expect(box(page, 'title')).toBeEnabled();
  expect(await asksBeforeUnload(page)).toBe(false);
  await box(page, 'title').fill('More');
  await expect.poll(() => asksBeforeUnload(page)).toBe(true);
  const asked = page.waitForEvent('dialog');
  const reload = page.reload();
  const dialog = await asked;
  expect(dialog.type()).toBe('beforeunload');
  await dialog.accept();
  await reload;
  // ui.screens.mutation.rules.as-it-was-on-return: only what the address holds.
  await expect(box(page, 'title')).toHaveValue('Not sent');
  await expect(field(page, 'id').getByRole('textbox')).toHaveValue(IDS.bookFull);
});

test('ui.screens.mutation.rules.asks-before-losing-track: not on the trip to sign in again', async ({ page, service }) => {
  await openUpdateBook(page, service);
  const dialogs: string[] = [];
  page.on('dialog', (dialog) => {
    dialogs.push(dialog.type());
    void dialog.accept();
  });
  await page.keyboard.press('Tab');
  await box(page, 'title').fill('On the way');
  service.next('updateBook', { kind: 'error', code: 'UNAUTHENTICATED' });
  await button(page, 'Send').click();
  const notSent = page.getByText('You had to sign in again, so this wasn’t sent.');
  // Refused right after the issuer gave it, so the issuer has them sign in afresh.
  await button(page, 'Sign in again').click();
  await page.locator('button[name="user"][value="librarian"]').click();
  await expect(notSent).toBeVisible();
  expect(dialogs).toEqual([]);
});

test.describe('ui.screens.mutation.rules.one-submission-once: against a service that answers between the presses', () => {
  const amount = (page: Page) => page.locator('.number-input').first();
  const openChargeFine = async (page: Page) => {
    await signInAs(page, 'librarian', at('mutations/chargeFine', `&record=${IDS.bookFull}`));
    await amount(page).fill('1.00');
    await box(page, 'currency').fill('CAD');
  };
  const ways: Record<string, (page: Page) => Promise<void>> = {
    'a double click': (page) => button(page, 'Send').dblclick({ delay: 120 }),
    'five clicks': (page) => button(page, 'Send').click({ clickCount: 5, delay: 150 }),
    'Space again and again': async (page) => {
      await button(page, 'Send').focus();
      for (let i = 0; i < 5; i += 1) {
        await page.keyboard.press('Space');
        await page.waitForTimeout(200);
      }
    },
    'Enter held on the button': async (page) => {
      await button(page, 'Send').focus();
      await page.keyboard.down('Enter');
      // Windows waits up to a second before it repeats a key.
      await page.waitForTimeout(1000);
      for (let i = 0; i < 20; i += 1) {
        await page.keyboard.down('Enter');
        await page.waitForTimeout(33);
      }
      await page.keyboard.up('Enter');
    },
    'Enter held in a box': async (page) => {
      await amount(page).focus();
      await page.keyboard.down('Enter');
      await page.waitForTimeout(1000);
      for (let i = 0; i < 20; i += 1) {
        await page.keyboard.down('Enter');
        await page.waitForTimeout(33);
      }
      await page.keyboard.up('Enter');
    },
  };
  for (const [name, press] of Object.entries(ways)) {
    test(name, async ({ page, service }) => {
      await openChargeFine(page);
      await press(page);
      await expect(button(page, 'Run it again')).toBeVisible();
      await page.waitForTimeout(300);
      expect(service.ranCount('chargeFine')).toBe(1);
    });
  }

  test('a double click that is refused at once', async ({ page, service }) => {
    await openChargeFine(page);
    service.next('chargeFine', { kind: 'error', code: 'BAD_USER_INPUT', message: 'Not now.' });
    await button(page, 'Send').dblclick({ delay: 120 });
    await page.waitForTimeout(500);
    expect(sent(service, 'chargeFine')).toHaveLength(1);
  });

  test('impatient clicks while the answer is slow, and after it', async ({ page, service }) => {
    await openChargeFine(page);
    const held = service.next('chargeFine', { kind: 'hold', when: 'after' });
    const place = (await button(page, 'Send').boundingBox())!;
    const press = (right: number) => page.mouse.click(place.x + right, place.y + 10);
    await press(5);
    await held.reached;
    await page.waitForTimeout(800);
    await press(5);
    held.release();
    await expect(page.getByText(WORKED)).toBeVisible();
    for (const right of [5, 45, 5, 45]) {
      await page.waitForTimeout(800);
      await press(right);
    }
    await expect(button(page, 'Run it again')).toBeVisible();
    expect(sent(service, 'chargeFine')).toHaveLength(1);
  });

  test('ui.screens.confirm: a double click on what a record offers does not confirm it', async ({ page, service }) => {
    // Where Confirm will be.
    await signInAs(page, 'librarian', onRecord('deleteBook', IDS.bookFull));
    await button(page, 'Send').click();
    const confirm = (await button(page, 'Confirm').boundingBox())!;
    await page.goto(at('queries/book', `&record=${IDS.bookFull}`));
    const offer = answer(page).getByRole('button', { name: /deleteBook/ }).first();
    await expect(offer).toBeVisible();
    // The offer is put there, as scrolling can.
    await offer.evaluate((element: HTMLElement, { x, y }) => {
      Object.assign(element.style, { position: 'fixed', left: `${x}px`, top: `${y}px`, zIndex: '9' });
    }, confirm);
    await page.mouse.click(confirm.x + 20, confirm.y + 10);
    await expect(button(page, 'Confirm')).toBeEnabled();
    const now = (await button(page, 'Confirm').boundingBox())!;
    expect(Math.abs(now.y - confirm.y)).toBeLessThan(10);
    await page.mouse.click(confirm.x + 20, confirm.y + 10);
    await page.waitForTimeout(300);
    await expect(button(page, 'Confirm')).toBeVisible();
    expect(sent(service, 'deleteBook')).toEqual([]);
    await pauseBetweenPresses(page);
    await button(page, 'Confirm').click();
    await expect.poll(() => sent(service, 'deleteBook').length).toBe(1);
  });

  test('it can be run again when they ask', async ({ page, service }) => {
    await openChargeFine(page);
    await button(page, 'Send').click();
    await button(page, 'Run it again').click();
    // Not on a button, for whoever keeps pressing the key.
    await expect(heading(page, 'chargeFine')).toBeFocused();
    await button(page, 'Send').click();
    await expect(button(page, 'Run it again')).toBeVisible();
    expect(service.ranCount('chargeFine')).toBe(2);
  });
});
