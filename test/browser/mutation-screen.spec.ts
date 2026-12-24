/** What the mutation screen shows, its states before anything is sent, and coming back to it. */
import {
  answer, asksBeforeUnload, at, box, button, descriptionReads, expect, field, heading, IDS, NOTHING_CHANGED, onRecord, openCreateBook, openUpdateBook, pauseBetweenPresses,
  presence, sent, signInAs, TENANTS, test, WORKED,
} from './mutation-support.ts';

test('ui.screens.mutation.shows.form: the mutation as the schema has it', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('mutations/createBook'));
  await expect(heading(page, 'createBook')).toBeVisible();
  await expect(page.getByRole('main')).toContainText('Adds a book.');
  const form = page.locator('form');
  const names = await form.locator('.field-name').allTextContents();
  const type = service.describe('librarian').types.find(({ name }) => name === 'NewBook')!;
  expect(names).toEqual(['input', ...(type.kind === 'input' ? type.fields.map(({ name }) => name) : [])]);
  await expect(form).not.toContainText('idempotencyKey');
  await expect(field(form, 'note')).toContainText('For the accession log.');
  await expect(field(form, 'title').locator('> .field-heading')).toContainText('needed');
  await expect(field(form, 'blurb').locator('> .field-heading')).toContainText('may be left out');
  for (const [name, typeName] of [['pages', 'Int'], ['rating', 'Decimal'], ['format', 'BookFormat'], ['shelfId', 'ID'], ['price', 'PriceInput']] as const) {
    await expect(field(form, name).locator('> .field-heading .field-type')).toContainText(typeName);
  }
  // None of GraphQL's punctuation.
  for (const text of await form.locator('.field-heading').allTextContents()) expect(text).not.toMatch(/[!$[\]{}]/);
  // Then the fields that come back, nested the same way.
  await expect(answer(page)).toContainText(/book[\s\S]*title[\s\S]*price[\s\S]*amount[\s\S]*currency[\s\S]*errors/);
  await expect(page.getByRole('main').getByText('Destroys')).toHaveCount(0);
  // As deep as they go.
  await presence(form, 'price', 'With a value').check();
  await expect(box(field(form, 'price'), 'amount')).toBeVisible();
});

test('ui.screens.mutation.shows.form: one that destroys says so', async ({ page }) => {
  await signInAs(page, 'librarian', at('mutations/deleteBook'));
  await expect(page.getByRole('main')).toContainText('Destroys');
});

test('ui.screens.mutation.shows.outcome: a change shows only once the service has answered', async ({ page, service }) => {
  await openUpdateBook(page, service);
  await box(page, 'title').fill('Only then');
  const held = service.next('updateBook', { kind: 'hold', when: 'after' });
  await button(page, 'Send').click();
  await held.reached;
  await expect.poll(() => service.ranCount('updateBook')).toBe(1);
  await expect(page.getByText(WORKED)).toHaveCount(0);
  await expect(answer(page)).not.toContainText('Only then');
  held.release();
  await expect(page.getByText(WORKED)).toBeVisible();
  await expect(answer(page)).toContainText('Only then (A1 · Fiction)');
});

test('ui.screens.mutation.shows.outcome: each declared error with its type, message, fields and records', async ({ page, service }) => {
  await openCreateBook(page, 'Kindred');
  service.next('createBook', { kind: 'pass' });
  await button(page, 'Send').click();
  await expect(page.getByText(NOTHING_CHANGED)).toBeVisible();
  await expect(answer(page)).toContainText('DuplicateTitle');
  await expect(answer(page)).toContainText('There is a book of that title.');
  await expect(answer(page)).toContainText('Kindred (A1 · Fiction)');
  await expect(answer(page)).toContainText(IDS.bookLent);
});

test('ui.screens.mutation.states.loading and error: as on the start screen', async ({ page, service }) => {
  await signInAs(page, 'librarian');
  await expect(heading(page, 'library')).toBeVisible();
  service.next('description.json', { kind: 'hold', then: { kind: 'error', code: 'INTERNAL_SERVER_ERROR' } });
  await page.goto(onRecord('markLost', IDS.bookFull));
  await expect(page.getByText(/loading/i).first()).toBeVisible();
  await expect(page.locator('form')).toHaveCount(0);
  service.next('description.json', { kind: 'error', code: 'INTERNAL_SERVER_ERROR' });
  await page.reload();
  await expect(page.getByText(/couldn’t be loaded/)).toBeVisible();
  await button(page, 'Try again').click();
  await expect(heading(page, 'markLost')).toBeVisible();
});

test('ui.screens.mutation: opening an address never sends anything', async ({ page, service }) => {
  await signInAs(page, 'librarian', onRecord('markLost', IDS.bookFull));
  await expect(heading(page, 'markLost')).toBeVisible();
  await expect(box(page, 'id')).toHaveValue(IDS.bookFull);
  await expect(field(page, 'id')).toContainText('A Wizard of Earthsea');
  await page.goto(onRecord('deleteBook', IDS.bookFull));
  await expect(heading(page, 'deleteBook')).toBeVisible();
  await page.waitForTimeout(300);
  expect([...sent(service, 'markLost'), ...sent(service, 'deleteBook')]).toEqual([]);
  // A record that isn't an ID is left out.
  await page.goto(onRecord('markLost', 'nonsense'));
  await expect(box(page, 'id')).toHaveValue('');
});

test('ui.screens.mutation.actions.act-on-record: opens the operation with the record filled in', async ({ page, service }) => {
  await openUpdateBook(page, service);
  await button(page, 'Send').click();
  await expect(page.getByText(WORKED)).toBeVisible();
  await answer(page).getByRole('button', { name: 'chargeFine' }).click();
  await expect(heading(page, 'chargeFine')).toBeVisible();
  await expect(box(page, 'id')).toHaveValue(IDS.bookFull);
  await expect(field(page, 'id')).toContainText('A Wizard of Earthsea (A1 · Fiction)');
  // An amount to add isn't the record's.
  await expect(box(field(page, 'amount'), 'amount')).toHaveValue('');
  expect(sent(service, 'chargeFine')).toEqual([]);
  await page.goBack();
  await expect(page.getByText(WORKED)).toBeVisible();
  await answer(page).getByRole('button', { name: /deleteBook/ }).click();
  await expect(heading(page, 'Send deleteBook?')).toBeVisible();
  expect(sent(service, 'deleteBook')).toEqual([]);
});

test('ui.screens.mutation.actions.switch-list-view: nothing is sent, and the choice is kept', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('mutations/importBooks'));
  await button(page, 'Add an item to books').click();
  const item = field(page, 'Item 1');
  await box(item, 'title').fill('In a table');
  await box(item, 'shelfId').fill(IDS.shelfFiction);
  await button(page, 'Send').click();
  await expect(page.getByText(WORKED)).toBeVisible();
  await answer(page).getByRole('button', { name: 'Table' }).first().click();
  await expect(answer(page).getByRole('table')).toContainText('In a table');
  expect(sent(service, 'importBooks')).toHaveLength(1);
  await page.getByRole('link', { name: 'library' }).click();
  await expect(heading(page, 'library')).toBeVisible();
  await page.goBack();
  await expect(answer(page).getByRole('table')).toContainText('In a table');
  expect(sent(service, 'importBooks')).toHaveLength(1);
});

test('ui.screens.mutation.rules.as-it-was-on-return', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/book', `&record=${IDS.bookFull}`));
  await answer(page).getByRole('button', { name: /updateBook/ }).click();
  await expect(box(page, 'title')).toHaveValue('A Wizard of Earthsea');
  await box(page, 'title').fill('Half done');
  await presence(page, 'blurb', 'No value').check();
  await page.goBack();
  await expect(heading(page, 'book')).toBeVisible();
  // It is still in the page, so closing it loses it.
  expect(await asksBeforeUnload(page)).toBe(true);
  const reads = sent(service, 'book').length;
  service.data().books[0]!.pages = 999;
  await page.goForward();
  await expect(box(page, 'title')).toHaveValue('Half done');
  await expect(presence(page, 'blurb', 'No value')).toBeChecked();
  // The record isn't read again for it.
  await expect(box(page, 'pages')).toHaveValue('183');
  await page.waitForTimeout(200);
  expect(sent(service, 'book')).toHaveLength(reads);
  // Refused, then back again: the form and what came of it.
  service.next('updateBook', { kind: 'error', code: 'BAD_USER_INPUT', message: 'Not today.' });
  await button(page, 'Send').click();
  await expect(page.getByText('Not today.')).toBeVisible();
  await page.goBack();
  await expect(heading(page, 'book')).toBeVisible();
  await page.goForward();
  await expect(page.getByText('Not today.')).toBeVisible();
  await expect(box(page, 'title')).toHaveValue('Half done');
  expect(sent(service, 'updateBook')).toHaveLength(1);
});

test('ui.screens.mutation.rules.as-it-was-on-return: opened for another record it starts fresh', async ({ page }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  const offers = (id: string) => answer(page).getByRole('group', { name: `Operations on book ${id}` });
  await offers(IDS.bookFull).getByRole('button', { name: 'updateBook' }).click();
  await expect(box(page, 'title')).toHaveValue('A Wizard of Earthsea');
  await box(page, 'title').fill('For the first only');
  await page.goBack();
  await offers(IDS.bookLost).getByRole('button', { name: 'updateBook' }).click();
  await expect(box(page, 'title')).toHaveValue('The Missing Atlas');
  await page.goBack();
  await offers(IDS.bookFull).getByRole('button', { name: 'updateBook' }).click();
  await expect(box(page, 'title')).toHaveValue('A Wizard of Earthsea');
});

test('ui.screens.mutation.rules.asks-before-losing-track: going back while it is unknown', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/shelves'));
  await page.getByRole('link', { name: 'library' }).click();
  await page.getByRole('main').getByRole('link', { name: 'createBook' }).click();
  await box(page, 'title').fill('Asked first');
  await box(page, 'shelfId').fill(IDS.shelfFiction);
  service.next('createBook', { kind: 'drop' });
  await button(page, 'Send').click();
  await expect(button(page, 'Change it')).toBeVisible();
  await page.goBack();
  const dialog = page.getByRole('dialog', { name: 'Leave this screen?' });
  await expect(dialog).toBeVisible();
  await button(dialog, 'Stay').click();
  await expect(heading(page, 'createBook')).toBeVisible();
  // Also once they have gone back to the form.
  await button(page, 'Change it').click();
  await page.goBack();
  await expect(dialog).toBeVisible();
  await button(dialog, 'Leave').click();
  await expect(heading(page, 'library')).toBeVisible();
});

test('ui.everywhere.leaves-nothing-behind: nothing typed is in the address, history, title or storage, or offered to be remembered', async ({ page, service }) => {
  const secret = 'Zanzibar-7731';
  const nowhere = async () => {
    const kept = await page.evaluate(() => JSON.stringify([location.href, history.state, document.title, { ...localStorage }, { ...sessionStorage }, document.cookie]));
    expect(kept).not.toContain(secret);
    expect(kept).not.toContain('Earthsea');
    expect(kept).not.toContain('Fiction');
  };
  await openUpdateBook(page, service);
  await box(page, 'title').fill(secret);
  await nowhere();
  const loose = await page.locator('form').locator('input, textarea, select').evaluateAll((all) => all.filter((one) => one.getAttribute('autocomplete') !== 'off' || one.hasAttribute('name') && (one as HTMLInputElement).type !== 'radio').length);
  expect(loose).toBe(0);
  await button(page, 'Send').click();
  await expect(page.getByText(WORKED)).toBeVisible();
  await nowhere();
  await page.goto(at('mutations/withdrawShelf'));
  await box(page, 'id').fill(IDS.shelfFiction);
  await box(page, 'reason').fill(secret);
  await button(page, 'Send').click();
  await expect(button(page, 'Confirm')).toBeEnabled();
  await nowhere();
  // It went to the service only, in the call it belongs to.
  expect(service.requests.filter(({ body, path }) => (body + path).includes(secret))).toHaveLength(1);
});

test('ui.everywhere.follows-the-service: read again on opening, reloading, a changed tenant and after refusals', async ({ page, service }) => {
  await openUpdateBook(page, service);
  let reads = descriptionReads(service);
  await page.reload();
  await expect(box(page, 'title')).toHaveValue('A Wizard of Earthsea');
  expect(descriptionReads(service)).toBe(++reads);
  for (const code of ['BAD_USER_INPUT', 'FORBIDDEN'] as const) {
    service.next('updateBook', { kind: 'error', code, message: `It is ${code}.` });
    await box(page, 'title').fill(`Kept after ${code}`);
    await button(page, 'Send').click();
    await expect(page.getByText(`It is ${code}.`)).toBeVisible();
    await expect.poll(() => descriptionReads(service)).toBe(++reads);
    await expect(page.getByText(`It is ${code}.`)).toBeVisible();
    await expect(box(page, 'title')).toHaveValue(`Kept after ${code}`);
    // Nothing changed, so nothing is said of it.
    await expect(page.getByText('The service has changed')).toHaveCount(0);
  }
  page.once('dialog', (dialog) => void dialog.accept());
  await button(page, 'Change tenant').click();
  await page.getByRole('link', { name: TENANTS.annex }).click();
  await expect(page.getByRole('banner')).toContainText(TENANTS.annex);
  await expect.poll(() => descriptionReads(service)).toBe(++reads);
});

test('ui.everywhere.follows-the-service: names each value that no longer fits', async ({ page, service }) => {
  await openUpdateBook(page, service);
  await box(page, 'title').fill('Still typed');
  service.change({ operation: 'updateBook', addArgument: { name: 'why', type: 'String!', description: null, refersTo: null } });
  service.next('updateBook', { kind: 'error', code: 'BAD_USER_INPUT', message: 'Say why.' });
  await button(page, 'Send').click();
  await expect(field(page, 'why')).toBeVisible();
  await box(page, 'why').fill('Because it was wrong');
  service.change({ operation: 'updateBook', renameArgument: { from: 'why', to: 'reason' } });
  service.next('updateBook', { kind: 'error', code: 'BAD_USER_INPUT', message: 'What is why?' });
  await button(page, 'Send').click();
  const notice = page.getByText('The service has changed, and this form with it.').locator('..');
  await expect(notice).toContainText('why');
  await expect(notice).toContainText('Because it was wrong');
  await expect(page.getByText('What is why?')).toBeVisible();
  await expect(box(page, 'reason')).toHaveValue('');
  await expect(box(page, 'title')).toHaveValue('Still typed');
});

test('ui.everywhere.follows-the-service: an operation that is gone can’t be run', async ({ page, service }) => {
  await openUpdateBook(page, service);
  await box(page, 'title').fill('Too late');
  service.change({ removeOperation: 'updateBook' });
  await button(page, 'Send').click();
  await expect(page.getByText('can’t be run any more')).toBeVisible();
  await expect(page.getByText('No document is registered under that ID.')).toBeVisible();
  await expect(box(page, 'title')).toHaveValue('Too late');
  await button(page, 'Send').click({ force: true });
  await page.waitForTimeout(200);
  expect(sent(service, 'updateBook')).toHaveLength(1);
});

test('ui.everywhere.follows-the-service: when it can’t be read again the screen stays, and a refusal takes its place', async ({ page, service }) => {
  await openUpdateBook(page, service);
  await box(page, 'title').fill('Stays');
  for (const behaviour of [{ kind: 'error', code: 'INTERNAL_SERVER_ERROR' }, { kind: 'drop' }] as const) {
    service.next('updateBook', { kind: 'error', code: 'BAD_USER_INPUT', message: 'Wrong.' });
    const read = service.next('description.json', behaviour);
    await button(page, 'Send').click();
    await read.reached;
    await page.waitForTimeout(300);
    await expect(page.getByText('Wrong.')).toBeVisible();
    await expect(box(page, 'title')).toHaveValue('Stays');
    await expect(box(page, 'title')).toBeEnabled();
    await pauseBetweenPresses(page);
  }
  service.next('updateBook', { kind: 'error', code: 'FORBIDDEN', message: 'Not you.' });
  service.next('description.json', { kind: 'error', code: 'FORBIDDEN', message: 'You are out.' });
  await button(page, 'Send').click();
  await expect(page.getByText('You are out.')).toBeVisible();
  await expect(page.locator('form')).toHaveCount(0);
});
