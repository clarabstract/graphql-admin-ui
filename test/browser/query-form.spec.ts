/** `screens.query`: the form, its states, running and loading more. */
import { answer, at, bookId, button, expect, field, heading, IDS, items, run, signInAs, test } from './query-helpers.ts';

test('ui.screens.query.shows.form: arguments and what comes back, in the schema’s order, no punctuation', async ({ page }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await expect(heading(page, 'books')).toBeVisible();
  await expect(page.getByRole('main')).toContainText('The books, a page at a time.');
  const names = await page.locator('form .field > .field-heading .field-name').allTextContents();
  expect(names).toEqual(['states', 'format', 'titleContains', 'signed', 'acquiredAfter', 'first', 'after']);
  await expect(field(page, 'first')).toContainText('How many to a page.');
  await expect(field(page, 'first')).toContainText('optional');
  await expect(field(page, 'states')).toContainText('LoanState');
  await expect(field(page, 'format')).toContainText('BookFormat');
  await expect(answer(page).locator('.answer-fields > div > dt > code.answer-name').first()).toHaveText('items');
  const text = await page.getByRole('main').innerText();
  expect(text.replace(/\d{4}-\d\d-\d\d[^\n]*/g, '')).not.toMatch(/[{}$]|\bString!|\]!|!\]/);
});

test('ui.screens.query.shows.form: what picks a page is folded away, and says what is set', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  const paging = page.locator('details.folded-fields');
  const line = paging.locator('summary');
  const size = field(page, 'first').getByRole('spinbutton');
  await expect(line).toHaveText('Pagination firstafter');
  await expect(size).toBeHidden();
  await line.click();
  await size.fill('3');
  await line.click();
  await expect(size).toBeHidden();
  await expect(line).toContainText('first: 3');
  await run(page);
  await expect(items(page)).toHaveCount(3);
  await line.click();
  await size.fill('abc');
  await line.click();
  await expect(size).toBeHidden();
  const ran = service.requests.length;
  await run(page);
  await expect(size).toBeFocused();
  expect(service.requests.length).toBe(ran);
});

test('ui.screens.query.shows.form: fields of input types nest as deep as they go', async ({ page }) => {
  await signInAs(page, 'librarian', at('queries/searchBooks'));
  const filter = field(page, 'filter');
  await expect(filter).toContainText('required');
  for (const name of ['title', 'shelfId', 'states', 'price']) await expect(field(page, name)).toBeVisible();
  const give = (name: string) => button(page, `Add ${name}`).click();
  await give('price');
  await expect(field(page, 'min')).toBeVisible();
  // Right below the last press, so sooner it would be a double click.
  await page.waitForTimeout(800);
  await give('min');
  await expect(field(page, 'amount')).toBeVisible();
  await expect(field(page, 'currency')).toBeVisible();
});

test('ui.screens.query.states.loading', async ({ page, service }) => {
  const held = service.next('description.json', { kind: 'hold' });
  await signInAs(page, 'librarian', at('queries/books'));
  await expect(page.getByText('Loading the service…')).toBeVisible();
  held.release();
  await expect(heading(page, 'books')).toBeVisible();
});

test('ui.screens.query.states.error: as on the start screen', async ({ page, service }) => {
  service.next('description.json', { kind: 'error', code: 'INTERNAL_SERVER_ERROR' });
  await signInAs(page, 'librarian', at('queries/books'));
  await expect(heading(page, 'The service couldn’t be loaded')).toBeVisible();
  await button(page, 'Try again').click();
  await expect(heading(page, 'books')).toBeVisible();
  await expect(answer(page)).toContainText(IDS.bookFull);
});

test('ui.screens.query.states.waiting: the form as filled, running, no earlier answer', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await expect(answer(page)).toContainText(IDS.bookFull);
  const held = service.next('books', { kind: 'hold' });
  await field(page, 'titleContains').getByRole('textbox').fill('Volume');
  await run(page);
  await held.reached;
  await expect(answer(page).getByText('Running…')).toBeVisible();
  await expect(answer(page)).not.toContainText(IDS.bookFull);
  await expect(button(page, 'Load more')).toHaveCount(0);
  await expect(field(page, 'titleContains').getByRole('textbox')).toHaveValue('Volume');
  held.release();
  await expect(answer(page)).toContainText('Volume 12');
  await expect(answer(page).getByText('Running…')).toHaveCount(0);
});

test('ui.screens.query.states.not-found', async ({ page }) => {
  await signInAs(page, 'librarian', at('queries/book', `&record=${bookId(999)}`));
  await expect(answer(page)).toContainText('No such record was found.');
});

test('ui.screens.query.states.empty: says there are none', async ({ page }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await field(page, 'titleContains').getByRole('textbox').fill('nothing is called this');
  await run(page);
  await expect(answer(page)).toContainText('none');
  await expect(answer(page).getByRole('group', { name: /Show/ })).toHaveCount(0);
  await expect(button(page, 'Load more')).toHaveCount(0);
});

test('ui.screens.query.actions.run: runs by itself only when no value is missing', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/book', `&record=${IDS.bookFull}`));
  await expect(answer(page)).toContainText('A Wizard of Earthsea');
  await expect(field(page, 'id').getByRole('textbox')).toHaveValue(IDS.bookFull);
  // One run for the answer, and one for the label beside the ID in the form.
  const ran = service.ranCount('book');
  const shelves = service.ranCount('shelf');
  await page.goto(at('queries/book'));
  await expect(heading(page, 'book')).toBeVisible();
  await page.goto(at('queries/shelf'));
  await expect(heading(page, 'shelf')).toBeVisible();
  await page.waitForTimeout(300);
  expect(service.ranCount('book')).toBe(ran);
  expect(service.ranCount('shelf')).toBe(shelves);
});

test('ui.screens.query.url: a record that isn’t an ID or has no place is left out', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/book', '&record=nonsense'));
  await expect(field(page, 'id').getByRole('textbox')).toHaveValue('');
  await page.goto(at('queries/shelves', `&record=${IDS.shelfFiction}`));
  await expect(answer(page)).toContainText('Fiction');
  expect(service.ranCount('book')).toBe(0);
});

test('ui.screens.query.actions.run: only the last run’s answer shows, whenever an earlier one comes', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await expect(answer(page)).toContainText(IDS.bookFull);
  const title = field(page, 'titleContains').getByRole('textbox');
  const held = service.next('books', { kind: 'hold', when: 'after' });
  await title.fill('Kindred');
  await run(page);
  await held.reached;
  await title.fill('Solaris');
  await run(page);
  await expect(answer(page)).toContainText('Solaris');
  held.release();
  await page.waitForTimeout(300);
  await expect(answer(page)).toContainText('Solaris');
  await expect(answer(page)).not.toContainText('Kindred');
});

for (const [code, words] of [
  ['BAD_USER_INPUT', 'The service refused this.'],
  ['FORBIDDEN', 'You may not run this.'],
] as const) {
  test(`ui.screens.query.actions.run.fails.${code}: the form stays, with the service’s message`, async ({ page, service }) => {
    await signInAs(page, 'librarian', at('queries/searchBooks'));
    await field(page, 'title').getByRole('textbox').fill('typed');
    service.next('searchBooks', { kind: 'error', code, message: 'The <b>reason</b>.' });
    await run(page);
    await expect(answer(page)).toContainText(words);
    await expect(answer(page)).toContainText('The <b>reason</b>.');
    await expect(field(page, 'title').getByRole('textbox')).toHaveValue('typed');
  });
}

test('ui.screens.query.actions.run.fails.otherwise: a message and a way to try again', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await expect(answer(page)).toContainText(IDS.bookFull);
  await field(page, 'titleContains').getByRole('textbox').fill('Kindred');
  for (const behaviour of [{ kind: 'drop' }, { kind: 'answer', as: 'html' }] as const) {
    service.next('books', behaviour);
    await run(page);
    await expect(answer(page)).toContainText('The query failed, or the service couldn’t be reached.');
    await expect(field(page, 'titleContains').getByRole('textbox')).toHaveValue('Kindred');
  }
  await button(page, 'Try again').click();
  await expect(answer(page)).toContainText('Kindred');
  await expect(answer(page)).not.toContainText('The query failed');
});

test('ui.screens.query.actions.next-page: with the arguments the answer was got with, added after', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await expect(items(page)).toHaveCount(10);
  await field(page, 'titleContains').getByRole('textbox').fill('changed since');
  await button(page, 'Load more').click();
  await expect(items(page)).toHaveCount(20);
  await expect(items(page).nth(0)).toContainText(bookId(1));
  await expect(items(page).nth(10)).toContainText(bookId(11));
  await button(page, 'Load more').click();
  await expect(items(page)).toHaveCount(25);
  await expect(button(page, 'Load more')).toHaveCount(0);
  await expect(page.getByText('That’s all of them.')).toBeFocused();
  const sent = service.requests.filter((r) => r.path === '/graphql' && r.body.includes('admin-ui:books'));
  expect(sent.map((r) => (JSON.parse(r.body) as { variables: unknown }).variables)).toEqual([
    expect.not.objectContaining({ titleContains: expect.anything() }),
    expect.objectContaining({ after: 'at-10' }),
    expect.objectContaining({ after: 'at-20' }),
  ]);
  expect(sent[2]!.body).not.toContain('changed since');
});

for (const behaviour of [{ kind: 'drop' }, { kind: 'error', code: 'BAD_USER_INPUT', message: 'Bad cursor.' }, { kind: 'error', code: 'INTERNAL_SERVER_ERROR' }] as const) {
  test(`ui.screens.query.actions.next-page.fails.otherwise: items stay, and again (${'code' in behaviour ? behaviour.code : behaviour.kind})`, async ({
    page,
    service,
  }) => {
    await signInAs(page, 'librarian', at('queries/books'));
    await expect(items(page)).toHaveCount(10);
    service.next('books', behaviour);
    await button(page, 'Load more').click();
    await expect(answer(page)).toContainText('No more could be loaded.');
    await expect(items(page)).toHaveCount(10);
    await expect(answer(page)).not.toContainText('The query failed');
    await expect(answer(page).locator('.outcome')).toHaveCount(1);
    await button(page, 'Try again').click();
    await expect(items(page)).toHaveCount(20);
    await expect(answer(page)).not.toContainText('No more could be loaded.');
    await button(page, 'Load more').click();
    await expect(items(page)).toHaveCount(25);
  });
}

test('ui.screens.query.actions.next-page.fails.UNAUTHENTICATED: signed in again, from the first page', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await expect(items(page)).toHaveCount(10);
  service.next('books', { kind: 'error', code: 'UNAUTHENTICATED' });
  await button(page, 'Load more').click();
  const issuerButton = page.locator('button[name="user"][value="librarian"]');
  await expect(issuerButton.or(button(page, 'Sign in')).or(items(page).first())).toBeVisible();
  await expect(async () => {
    if (await button(page, 'Sign in').isVisible()) await button(page, 'Sign in').click();
    if (await issuerButton.isVisible()) await issuerButton.click();
    await expect(items(page)).toHaveCount(10, { timeout: 1000 });
  }).toPass();
});

test('ui.screens.query.shows.form: pagination options with a problem in them don’t stay folded', async ({ page }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  const folded = page.locator('.folded-fields');
  await folded.locator('summary').click();
  await field(page, 'first').getByRole('spinbutton').fill('abc');
  await button(page, 'Run').click();
  await expect(field(page, 'first').locator('.field-problem')).toBeVisible();
  await folded.locator('summary').click();
  await expect(field(page, 'first').locator('.field-problem')).toBeVisible();
});
