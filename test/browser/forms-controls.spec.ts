/** What each control shows, keeps and sends, on createBook, updateBook and importBooks. */
import type { Page } from '@playwright/test';
import type { FakeService } from '../fake/service.ts';
import {
  box, button, expect, field, IDS, at, onRecord, openCreateBook, openUpdateBook, pauseBetweenPresses, sending, problem, sent, signInAs, state, test, WORKED,
} from './mutation-support.ts';

async function sendCreate(page: Page, service: FakeService): Promise<Record<string, unknown>> {
  await button(page, 'Send').click();
  await expect(page.getByText(WORKED)).toBeVisible();
  return sent(service, 'createBook').at(-1)!['input'] as Record<string, unknown>;
}
const date = (page: Page, name: string) => field(page, name).getByLabel('Date', { exact: true });
const time = (page: Page, name: string) => field(page, name).getByLabel('Time', { exact: true });

/** Picked up, moved one place and put down, or as far as there is to go. */
async function moveByKeyboard(page: Page, handle: string, arrow: 'ArrowUp' | 'ArrowDown'): Promise<void> {
  const item = button(page, handle).locator('..');
  await button(page, handle).press('Space');
  await expect(item).toHaveClass(/is-dragged/);
  await page.waitForTimeout(100);
  await page.keyboard.press(arrow);
  await page.waitForTimeout(300);
  await page.keyboard.press('Space');
  await expect(page.locator('.is-dragged')).toHaveCount(0);
}

test('ui.screens.mutation.rules.filling-in: what may be left out starts so, with its default beside it, and sends nothing', async ({ page, service }) => {
  await openCreateBook(page);
  for (const name of ['blurb', 'pages', 'rating', 'signed', 'acquiredOn', 'lastSeenAt', 'format', 'price', 'tags', 'note']) {
    await expect(field(page, name)).toHaveClass(/field-is-left-out/);
    await expect(state(page, name)).toContainText('Left out');
  }
  for (const [name, shown] of [['signed', 'no'], ['format', 'PAPERBACK'], ['tags', 'an empty list'], ['note', 'new arrival']] as const) {
    await expect(field(page, name).locator('> .field-default')).toHaveText(`Default: ${shown}`);
  }
  await expect(field(page, 'price').locator('.object-control')).toHaveCount(0);
  expect(await sendCreate(page, service)).toEqual({ title: 'Brand new', shelfId: IDS.shelfFiction });
});

test('ui.screens.mutation.rules.filling-in: left out, no value and an empty text are told apart', async ({ page, service }) => {
  await openCreateBook(page);
  await sending(page, 'blurb', 'No value').click();
  await expect(state(page, 'blurb')).toHaveText('Sent as no value');
  await box(page, 'note').fill('x');
  await box(page, 'note').fill('');
  await expect(state(page, 'note')).toHaveText('Sent as an empty text.');
  await sending(page, 'price', 'No value').click();
  // A Boolean that can't be null isn't offered to be.
  await expect(sending(page, 'signed', 'No value')).toHaveCount(0);
  expect(await sendCreate(page, service)).toEqual({ title: 'Brand new', shelfId: IDS.shelfFiction, blurb: null, note: '', price: null });
});

test('ui.screens.mutation.rules.filling-in: an input object shows its fields once it is added', async ({ page, service }) => {
  await openCreateBook(page);
  const price = field(page, 'price');
  await sending(page, 'price', 'Add').click();
  await box(price, 'amount').fill('0012.340000000000000000000000001');
  await button(page, 'Send').click();
  await expect(box(price, 'currency')).toHaveAttribute('aria-invalid', 'true');
  expect(sent(service, 'createBook')).toEqual([]);
  await box(price, 'currency').fill('CAD');
  expect((await sendCreate(page, service))['price']).toEqual({ amount: '0012.340000000000000000000000001', currency: 'CAD' });
  await expect(box(price, 'amount')).toHaveValue('0012.340000000000000000000000001');
});

test('ui.screens.mutation.rules.filling-in: a list’s items are added, moved and removed', async ({ page, service }) => {
  await openCreateBook(page);
  const tags = field(page, 'tags');
  for (const text of ['one', 'two', 'three', 'four']) {
    await button(page, 'Add an item to tags').click();
    await tags.locator('textarea').last().fill(text);
  }
  await moveByKeyboard(page, 'Move item 3 of tags', 'ArrowUp');
  await moveByKeyboard(page, 'Move item 1 of tags', 'ArrowDown');
  await button(page, 'Remove item 4 of tags').click();
  await expect(tags.locator('textarea')).toHaveCount(3);
  // Nowhere to go.
  await moveByKeyboard(page, 'Move item 1 of tags', 'ArrowUp');
  expect((await sendCreate(page, service))['tags']).toEqual(['three', 'one', 'two']);
});

test('ui.screens.mutation.rules.filling-in: a list of input objects', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('mutations/importBooks'));
  const item = (n: number) => field(page, `Item ${n}`).filter({ has: page.locator('.object-control') }).first();
  for (const [n, title] of [[1, 'First in'], [2, 'Second in'], [3, 'Third in']] as const) {
    await button(page, 'Add an item to books').click();
    await box(item(n), 'title').fill(title);
    if (n !== 2) await box(item(n), 'shelfId').fill(IDS.shelfFiction);
  }
  await sending(item(1), 'price', 'Add').click();
  await box(field(item(1), 'price'), 'amount').fill('1.50');
  await box(field(item(1), 'price'), 'currency').fill('CAD');
  await button(page, 'Send').click();
  // What is wrong shows at its own control, and the rest stays.
  await expect(problem(item(2), 'shelfId')).toHaveText('This is required.');
  await expect(page.locator('.field-problem')).toHaveCount(1);
  await expect(box(item(2), 'shelfId')).toBeFocused();
  await moveByKeyboard(page, 'Move item 3 of books', 'ArrowUp');
  await expect(box(item(2), 'title')).toHaveValue('Third in');
  await expect(problem(item(3), 'shelfId')).toHaveText('This is required.');
  await box(item(3), 'shelfId').fill(IDS.shelfMarkup);
  await button(page, 'Remove item 2 of books').click();
  await button(page, 'Send').click();
  await expect(page.getByText(WORKED)).toBeVisible();
  expect(sent(service, 'importBooks')).toEqual([
    {
      books: [
        { title: 'First in', shelfId: IDS.shelfFiction, price: { amount: '1.50', currency: 'CAD' } },
        { title: 'Second in', shelfId: IDS.shelfMarkup },
      ],
    },
  ]);
  await expect(box(item(1), 'title')).toHaveValue('First in');
});

test('ui.screens.mutation.rules.filling-in: an enum offers its values, each with its description', async ({ page, service }) => {
  await openCreateBook(page);
  const select = field(page, 'format').getByRole('combobox');
  await expect(select.locator('option')).toHaveText(['Nothing chosen', 'HARDBACK', 'PAPERBACK', 'AUDIOBOOK: Recorded, on disc.']);
  await select.selectOption('AUDIOBOOK');
  await expect(field(page, 'format')).toContainText('Recorded, on disc.');
  expect((await sendCreate(page, service))['format']).toBe('AUDIOBOOK');
});

test('ui.screens.mutation.rules.control-for-each-type: the control of each', async ({ page }) => {
  await openCreateBook(page);
  await expect(field(page, 'pages').getByRole('spinbutton')).toBeVisible();
  await expect(field(page, 'rating').getByRole('spinbutton')).toBeVisible();
  await expect(box(page, 'acquiredOn')).toHaveAttribute('type', 'date');
  await expect(date(page, 'lastSeenAt')).toHaveAttribute('type', 'date');
  await expect(time(page, 'lastSeenAt')).toHaveAttribute('type', 'time');
  await expect(time(page, 'lastSeenAt')).toBeVisible();
  // Neither is chosen, though it has a default.
  await expect(field(page, 'signed').locator('.boolean-control input:checked')).toHaveCount(0);
  await expect(box(page, 'shelfId')).toHaveJSProperty('tagName', 'INPUT');
  await expect(box(page, 'title')).toHaveJSProperty('tagName', 'TEXTAREA');
  const heightOf = async (name: string) => (await box(page, name).boundingBox())!.height;
  // Large whether or not there is something in it.
  expect(await heightOf('blurb')).toBeGreaterThan(2 * (await heightOf('title')));
  await box(page, 'blurb').fill('x');
  expect(await heightOf('blurb')).toBeGreaterThan(2 * (await heightOf('title')));
});

test('ui.screens.mutation.rules.control-for-each-type: nothing typed is changed or dropped', async ({ page, service }) => {
  service.change({ operation: 'updateBook', addArgument: { name: 'weight', type: 'Float', description: null, refersTo: null } });
  await openUpdateBook(page, service);
  for (const [name, typed] of [
    ['pages', '12,5'], ['pages', ' 7'], ['pages', '1e3'], ['pages', '2147483648'], ['pages', '--1'],
    ['rating', '1,5'], ['rating', '.5'], ['rating', '1e5'], ['weight', '1.2.3'], ['weight', '1e999'],
    ['shelfId', 'not an id'],
  ] as const) {
    await box(page, name).fill('');
    await box(page, name).pressSequentially(typed);
    await box(page, 'title').focus();
    await expect(box(page, name)).toHaveValue(typed);
    await button(page, 'Send').click();
    await expect(box(page, name)).toHaveAttribute('aria-invalid', 'true');
    await expect(problem(page, name)).not.toBeEmpty();
    await expect(box(page, name)).toHaveValue(typed);
    await sending(page, name, 'Leave out').click();
    await expect(problem(page, name)).toHaveCount(0);
  }
  expect(sent(service, 'updateBook')).toEqual([]);
  await box(page, 'pages').fill('+0042');
  await box(page, 'rating').fill('+000.1000000000000000000000000000000001');
  await box(page, 'weight').fill('0.1000');
  await box(page, 'shelfId').fill(`  ${IDS.shelfMarkup.toUpperCase()} `);
  await box(page, 'acquiredOn').fill('1999-12-31');
  await box(page, 'title').fill('  spaces\n\tand lines \n');
  await button(page, 'Send').click();
  await expect(page.getByText(WORKED)).toBeVisible();
  expect(sent(service, 'updateBook')[0]).toMatchObject({
    weight: 0.1,
    changes: {
      pages: 42,
      rating: '+000.1000000000000000000000000000000001',
      shelfId: IDS.shelfMarkup.toUpperCase(),
      acquiredOn: '1999-12-31',
      title: '  spaces\n\tand lines \n',
    },
  });
  await expect(box(page, 'weight')).toHaveValue('0.1000');
  await expect(box(page, 'shelfId')).toHaveValue(`  ${IDS.shelfMarkup.toUpperCase()} `);
  await expect(box(page, 'title')).toHaveValue('  spaces\n\tand lines \n');
});

test('ui.screens.mutation.rules.control-for-each-type: a date and a time are picked or typed as the browser has it', async ({ page, service }) => {
  await openCreateBook(page);
  await box(page, 'acquiredOn').fill('2025-02-28');
  await time(page, 'lastSeenAt').fill('07:08:09');
  await button(page, 'Send').click();
  await expect(problem(page, 'lastSeenAt')).toHaveText('Add the date.');
  await date(page, 'lastSeenAt').fill('2025-07-04');
  await expect(field(page, 'lastSeenAt').locator('.date-time-offset')).toHaveText('-07:00');
  const input = await sendCreate(page, service);
  expect(input['acquiredOn']).toBe('2025-02-28');
  expect(input['lastSeenAt']).toBe('2025-07-04T07:08:09-07:00');
});

test('ui.screens.mutation.rules.checked-before-sending: a date typed only in part isn’t left out unasked', async ({ page, service }) => {
  await openCreateBook(page);
  await box(page, 'title').fill('Brand new');
  await box(page, 'shelfId').fill(IDS.shelfFiction);
  await box(page, 'acquiredOn').focus();
  await page.keyboard.type('02');
  await button(page, 'Send').click();
  await expect(box(page, 'acquiredOn')).toBeFocused();
  expect(sent(service, 'createBook')).toEqual([]);
});

test('ui.screens.mutation.rules.control-for-each-type: a time finer than the browser’s input holds is text, with every digit', async ({ page, service }) => {
  service.data().books[0]!.lastSeenAt = '2025-07-04T14:08:09.123456Z';
  await openUpdateBook(page, service);
  await expect(time(page, 'lastSeenAt')).toHaveValue('07:08:09.123456');
  await expect(time(page, 'lastSeenAt')).toHaveAttribute('type', 'text');
  await time(page, 'lastSeenAt').fill('07:08:10.123456');
  await button(page, 'Send').click();
  await expect(page.getByText(WORKED)).toBeVisible();
  expect(sent(service, 'updateBook')[0]!['changes']).toMatchObject({ lastSeenAt: '2025-07-04T07:08:10.123456-07:00' });
});

test('ui.screens.mutation.rules.filling-in: a list item is dragged to another place', async ({ page, service }) => {
  await openCreateBook(page);
  const tags = field(page, 'tags');
  for (const text of ['one', 'two', 'three']) {
    await button(page, 'Add an item to tags').click();
    await tags.locator('textarea').last().fill(text);
  }
  const from = (await button(page, 'Move item 3 of tags').boundingBox())!;
  const to = (await button(page, 'Move item 1 of tags').boundingBox())!;
  await page.mouse.move(from.x + 5, from.y + 5);
  await page.mouse.down();
  await page.mouse.move(to.x + 5, to.y + 2, { steps: 12 });
  await page.mouse.up();
  await expect(page.locator('.is-dragged')).toHaveCount(0);
  // The drop is a click too, and one soon after it in the same place would be its double.
  await pauseBetweenPresses(page);
  expect((await sendCreate(page, service))['tags']).toEqual(['three', 'one', 'two']);
});

test('ui.screens.mutation.rules.what-a-control-sends: a time the clocks skip isn’t sent and says so', async ({ page, service }) => {
  await openCreateBook(page);
  await date(page, 'lastSeenAt').fill('2025-03-09');
  await time(page, 'lastSeenAt').fill('02:30');
  await expect(field(page, 'lastSeenAt')).toContainText('The clocks skip this time that day.');
  await button(page, 'Send').click();
  await expect(problem(page, 'lastSeenAt')).toContainText('This time doesn’t happen');
  expect(sent(service, 'createBook')).toEqual([]);
  await expect(time(page, 'lastSeenAt')).toHaveValue('02:30');
  await time(page, 'lastSeenAt').fill('03:00');
  expect((await sendCreate(page, service))['lastSeenAt']).toBe('2025-03-09T03:00:00-07:00');
});

test('ui.screens.mutation.rules.what-a-control-sends: a time that happens twice asks which one', async ({ page, service }) => {
  await openCreateBook(page);
  await date(page, 'lastSeenAt').fill('2025-11-02');
  await time(page, 'lastSeenAt').fill('01:30');
  const which = field(page, 'lastSeenAt').getByRole('group', { name: /happens twice/ });
  await expect(which.getByRole('radio')).toHaveCount(2);
  await expect(which.getByRole('radio', { checked: true })).toHaveCount(0);
  await button(page, 'Send').click();
  await expect(problem(page, 'lastSeenAt')).toContainText('happens twice');
  expect(sent(service, 'createBook')).toEqual([]);
  await which.getByRole('radio', { name: 'The second, -08:00' }).check();
  expect((await sendCreate(page, service))['lastSeenAt']).toBe('2025-11-02T01:30:00-08:00');
  await button(page, 'Run it again').click();
  await box(page, 'title').fill('The other one');
  await which.getByRole('radio', { name: 'The first, -07:00' }).check();
  expect((await sendCreate(page, service))['lastSeenAt']).toBe('2025-11-02T01:30:00-07:00');
});

test('ui.screens.mutation.rules.what-a-control-sends: what the record gave and nobody touched is sent as it was read', async ({ page, service }) => {
  const book = service.data().books[8]!;
  book.lastSeenAt = '2025-11-02T09:30:00.120Z';
  book.rating = '003.50';
  await signInAs(page, 'librarian', onRecord('updateBook', IDS.bookLines));
  await expect(date(page, 'lastSeenAt')).toHaveValue('2025-11-02');
  await expect(time(page, 'lastSeenAt')).toHaveValue('01:30:00.12');
  await expect(field(page, 'lastSeenAt').locator('.date-time-offset')).toHaveText('-08:00');
  await expect(field(page, 'lastSeenAt').locator('.date-time-twice')).toHaveCount(0);
  await button(page, 'Send').click();
  await expect(page.getByText(WORKED)).toBeVisible();
  expect(sent(service, 'updateBook')).toEqual([
    {
      id: IDS.bookLines,
      changes: {
        title: 'First line\nSecond line',
        blurb: 'One.\r\nTwo.\n\n\tThree, indented.',
        pages: 109,
        rating: '003.50',
        signed: false,
        acquiredOn: book.acquiredOn,
        lastSeenAt: '2025-11-02T09:30:00.120Z',
        format: 'PAPERBACK',
        shelfId: IDS.shelfFiction,
        price: { amount: '12.00', currency: 'CAD' },
        tags: [],
      },
      expectedVersion: 1,
    },
  ]);
});

test('ui.screens.mutation.rules.what-a-control-sends: emptied, the record’s value becomes no value', async ({ page, service }) => {
  await openUpdateBook(page, service);
  for (const name of ['pages', 'rating', 'acquiredOn', 'shelfId']) await box(page, name).fill('');
  await date(page, 'lastSeenAt').fill('');
  await time(page, 'lastSeenAt').fill('');
  await sending(page, 'signed', 'No value').click();
  await field(page, 'format').getByRole('combobox').selectOption('');
  const emptied = ['pages', 'rating', 'acquiredOn', 'shelfId', 'lastSeenAt', 'signed', 'format'];
  for (const name of emptied) {
    await expect(state(page, name)).toHaveText('Sent as no value');
    await expect(field(page, name)).toHaveClass(/field-is-null/);
  }
  // Typed again and emptied again, it is still the record's.
  await box(page, 'pages').fill('5');
  await box(page, 'pages').fill('');
  await expect(state(page, 'pages')).toHaveText('Sent as no value');
  // Text stays text, and they can still switch.
  await box(page, 'title').fill('');
  await expect(state(page, 'title')).toHaveText('Sent as an empty text.');
  await sending(page, 'rating', 'Leave out').click();
  await button(page, 'Send').click();
  await expect(page.getByText(WORKED)).toBeVisible();
  const { changes } = sent(service, 'updateBook')[0]!;
  expect(changes).toMatchObject({ pages: null, acquiredOn: null, shelfId: null, lastSeenAt: null, signed: null, format: null, title: '' });
  expect(changes).not.toHaveProperty('rating');
});

test('ui.screens.mutation.rules.what-a-control-sends: emptied, any other value is left out, or blank when it is needed', async ({ page, service }) => {
  await openCreateBook(page);
  for (const name of ['pages', 'rating', 'acquiredOn']) {
    await box(page, name).fill(name === 'acquiredOn' ? '2025-01-01' : '5');
    await expect(field(page, name)).toHaveClass(/field-is-value/);
    await box(page, name).fill('');
  }
  await date(page, 'lastSeenAt').fill('2025-01-01');
  await date(page, 'lastSeenAt').fill('');
  await field(page, 'signed').getByRole('radio', { name: 'Yes' }).check();
  await sending(page, 'signed', 'Leave out').click();
  await field(page, 'format').getByRole('combobox').selectOption('HARDBACK');
  await field(page, 'format').getByRole('combobox').selectOption('');
  for (const name of ['pages', 'rating', 'acquiredOn', 'lastSeenAt', 'signed', 'format']) {
    await expect(state(page, name)).toContainText('Left out');
    await expect(field(page, name)).toHaveClass(/field-is-left-out/);
  }
  await box(page, 'shelfId').fill('');
  await button(page, 'Send').click();
  await expect(problem(page, 'shelfId')).toHaveText('This is required.');
  expect(sent(service, 'createBook')).toEqual([]);
  await box(page, 'shelfId').fill(IDS.shelfFiction);
  expect(await sendCreate(page, service)).toEqual({ title: 'Brand new', shelfId: IDS.shelfFiction });
});

test('ui.screens.mutation.rules.checked-before-sending: each at its own control, the rest as typed', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('mutations/createBook'));
  await box(page, 'pages').fill('many');
  await box(page, 'note').fill('stays');
  await button(page, 'Send').click();
  await expect(problem(page, 'title')).toHaveText('This is required.');
  await expect(problem(page, 'shelfId')).toHaveText('This is required.');
  await expect(problem(page, 'pages')).toContainText('whole number');
  await expect(page.locator('.field-problem')).toHaveCount(3);
  await expect(box(page, 'note')).toHaveValue('stays');
  await expect(box(page, 'pages')).toHaveValue('many');
  expect(sent(service, 'createBook')).toEqual([]);
});

test('ui.screens.mutation.rules.filling-in: a double click on a way to send it is one press', async ({ page }) => {
  await openCreateBook(page);
  await box(page, 'blurb').fill('something');
  await sending(page, 'blurb', 'No value').dblclick();
  await expect(state(page, 'blurb')).toHaveText('Sent as no value');
  await pauseBetweenPresses(page);
  await sending(page, 'price', 'Add').dblclick();
  await expect(box(page, 'amount')).toBeVisible();
  // And by keyboard a second Enter takes no other way.
  await pauseBetweenPresses(page);
  await sending(page, 'price', 'Leave out').click();
  await sending(page, 'price', 'Add').press('Enter');
  await expect(box(page, 'amount')).toBeFocused();
});

test.describe('a date in the Canadian order', () => {
  test.use({ locale: 'en-CA' });
  test('ui.screens.mutation.rules.control-for-each-type: typed straight through has four digits for the year', async ({ page }) => {
    await openCreateBook(page);
    await box(page, 'acquiredOn').focus();
    await page.keyboard.type('20261231');
    await expect(box(page, 'acquiredOn')).toHaveValue('2026-12-31');
    await expect(box(page, 'acquiredOn')).toHaveAttribute('type', 'date');
  });
});

test('ui.screens.mutation.rules.filling-in: a date typed in part and then left out doesn’t stand in the way', async ({ page, service }) => {
  await openUpdateBook(page, service);
  await box(page, 'acquiredOn').focus();
  await page.keyboard.press('Backspace');
  await expect(state(page, 'acquiredOn')).toHaveText('Sent as no value');
  await sending(page, 'acquiredOn', 'Leave out').click();
  await button(page, 'Send').click();
  await expect(page.getByText(WORKED)).toBeVisible();
  expect(sent(service, 'updateBook')[0]!['changes']).not.toHaveProperty('acquiredOn');
});
