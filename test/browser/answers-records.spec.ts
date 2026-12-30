/** `everywhere.records-by-label` and `everywhere.offers-on-records`. */
import type { Page } from '@playwright/test';
import type { FakeService } from '../fake/service.ts';
import { answer, at, bookId, expect, field, IDS, items, signInAs, test } from './query-helpers.ts';
import { openOffers } from './record-menu.ts';

/** The requests for one operation: the variables of each. */
const asked = (service: FakeService, operation: string) =>
  service.requests
    .filter((r) => r.path === '/graphql' && r.body.includes(`query ${operation}(`))
    .map((r) => (JSON.parse(r.body) as { variables: Record<string, unknown> }).variables);
const shelfLinks = (page: Page) => answer(page).locator('.record-link').filter({ hasText: IDS.shelfFiction });

/** Changes what `/graphql` answers for one operation. */
async function answering(page: Page, operation: string, change: (data: Record<string, unknown>) => unknown): Promise<void> {
  await page.route('**/graphql', async (route) => {
    if (!route.request().postData()!.includes(`query ${operation}(`)) return route.fallback();
    const response = await route.fetch();
    const body = (await response.json()) as { data: Record<string, unknown> };
    await route.fulfill({ response, json: { data: change(body.data) } });
  });
}

test('ui.everywhere.records-by-label: from the answer, or findById once for each record', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await expect(items(page)).toHaveCount(10);
  await expect(items(page).first().locator('.record-label').first()).toHaveText('A Wizard of Earthsea (A1 · Fiction)');
  await expect(shelfLinks(page).first()).toContainText('A1 · Fiction');
  await page.getByRole('button', { name: 'Load more' }).click();
  await expect(items(page)).toHaveCount(20);
  await expect(shelfLinks(page).last()).toContainText('A1 · Fiction');
  expect(asked(service, 'shelf').filter((v) => v['id'] === IDS.shelfFiction)).toHaveLength(1);
  expect(asked(service, 'book')).toHaveLength(0);
});

test('ui.everywhere.records-by-label: nothing is looked up for a record the answer has in full', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/shelfReport'));
  await expect(shelfLinks(page).first()).toContainText('A1 · Fiction');
  expect(asked(service, 'book')).toHaveLength(0);
  // Each shelf once, for its link and for the labels of the books on it.
  const ids = asked(service, 'shelf').map((v) => v['id']);
  expect(ids.length).toBe(new Set(ids).size);
});

test('ui.everywhere.records-by-label: the ID shows until the label is there', async ({ page, service }) => {
  // One is for the answer, the other for what the form calls the book. Either can come first.
  const held = [service.next('shelf', { kind: 'hold' }), service.next('shelf', { kind: 'hold' })];
  await signInAs(page, 'librarian', at('queries/book', `&record=${IDS.bookFull}`));
  for (const { reached } of held) await reached;
  await expect(shelfLinks(page)).toContainText(IDS.shelfFiction);
  await expect(shelfLinks(page).locator('.record-label')).toHaveCount(0);
  for (const { release } of held) release();
  await expect(shelfLinks(page).locator('.record-label')).toHaveText('A1 · Fiction');
  await expect(shelfLinks(page)).toContainText(IDS.shelfFiction);
});

for (const [why, change] of [
  ['another record’s ID', (data: Record<string, unknown>) => ({ shelf: { ...(data['shelf'] as object), id: IDS.shelfMarkup } })],
  ['nothing found', () => ({ shelf: null })],
  ['an empty label', (data: Record<string, unknown>) => ({ shelf: { ...(data['shelf'] as object), code: '', name: '' } })],
  ['a label of white space', (data: Record<string, unknown>) => ({ shelf: { ...(data['shelf'] as object), code: ' ', name: '\n\t' } })],
] as const) {
  test(`ui.everywhere.records-by-label: the ID stays, without a word, for ${why}`, async ({ page }) => {
    await answering(page, 'shelf', change);
    const done = page.waitForResponse((r) => r.url().endsWith('/graphql') && r.request().postData()!.includes('query shelf('));
    await signInAs(page, 'librarian', at('queries/book', `&record=${IDS.bookFull}`));
    await done;
    await expect(shelfLinks(page)).toContainText(IDS.shelfFiction);
    await page.waitForTimeout(200);
    // The separator the label has between its two properties is the page's to keep.
    await expect(shelfLinks(page).locator('.record-label')).toHaveCount(0);
    await expect(answer(page)).not.toContainText(/couldn’t|failed/);
  });
}

test('ui.everywhere.records-by-label: the ID stays when the query fails', async ({ page }) => {
  await page.route('**/graphql', async (route) => {
    if (!route.request().postData()!.includes('query shelf(')) return route.fallback();
    await route.fulfill({ json: { errors: [{ message: 'no', extensions: { code: 'INTERNAL_SERVER_ERROR' } }] } });
  });
  await signInAs(page, 'librarian', at('queries/book', `&record=${IDS.bookFull}`));
  await expect(shelfLinks(page)).toContainText(IDS.shelfFiction);
  await page.waitForTimeout(300);
  await expect(shelfLinks(page).locator('.record-label')).toHaveCount(0);
  await expect(answer(page)).not.toContainText(/couldn’t|failed/);
});

test('ui.everywhere.records-by-label: a link inside a label, and an ID in a form', async ({ page }) => {
  await signInAs(page, 'librarian', at('mutations/updateBook', `&record=${IDS.bookFull}`));
  await expect(field(page, 'id').locator('.record-label')).toHaveText('A Wizard of Earthsea (A1 · Fiction)');
  await expect(field(page, 'shelfId').locator('.record-label')).toHaveText('A1 · Fiction');
  await page.goto(at('queries/shelf'));
  await field(page, 'id').getByRole('textbox').fill(IDS.shelfFiction);
  await expect(field(page, 'id').locator('.record-label')).toHaveText('A1 · Fiction');
});

const offers = (page: Page, entity: string, id: string) => answer(page).getByRole('group', { name: `Operations on ${entity} ${id}`, exact: true }).first();

test('ui.everywhere.offers-on-records: by entity and state, in the schema’s order, links included', async ({ page }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  const offered = async (entity: string, id: string, names: string[]) => {
    const items = await openOffers(page, entity, id);
    await expect(items).toHaveText(names);
    if (id === IDS.bookFull) await expect(items.last()).toHaveAccessibleName(/^deleteBook.*destructive/);
    if (entity === 'book') return;
    await page.keyboard.press('Escape');
    await expect(items).toHaveCount(0);
  };
  await offered('book', IDS.bookFull, ['book', 'updateBook', 'chargeFine', 'lendBook', 'markLost', 'deleteBook']);
  await offered('book', IDS.bookLent, ['book', 'updateBook', 'chargeFine', 'returnBook', 'markLost', 'deleteBook']);
  await offered('book', bookId(5), ['book', 'updateBook', 'chargeFine', 'deleteBook']);
  // A record only linked to.
  await offered('shelf', IDS.shelfFiction, [
    'shelf', 'searchBooks', 'createBook', 'updateBook', 'withdrawShelf as id', 'withdrawShelf as moveBooksTo', 'renameShelf',
    'mergeShelves as from', 'mergeShelves as to',
  ]);
  await expect(answer(page).getByText('State unknown')).toHaveCount(0);
});

test('ui.everywhere.offers-on-records: not the query shown, for that same record', async ({ page }) => {
  await signInAs(page, 'librarian', at('queries/book', `&record=${IDS.bookFull.toUpperCase()}`));
  await expect(offers(page, 'book', IDS.bookFull).getByRole('button', { name: 'book', exact: true })).toHaveCount(0);
  await expect(offers(page, 'book', IDS.bookFull).getByRole('button', { name: 'updateBook' })).toBeVisible();
  await expect((await openOffers(page, 'shelf', IDS.shelfFiction)).first()).toHaveText('shelf');
});

for (const [why, state] of [['a value the description lacks', 'BURNED'], ['no value', null]] as const) {
  test(`ui.everywhere.offers-on-records: held back and named when the state is unknown (${why})`, async ({ page }) => {
    await answering(page, 'book', (data) => ({ book: { ...(data['book'] as object), state } }));
    await signInAs(page, 'librarian', at('queries/book', `&record=${IDS.bookFull}`));
    await expect(offers(page, 'book', IDS.bookFull).getByRole('button')).toHaveText(['updateBook', 'chargeFine', 'deleteBook']);
    await expect(answer(page).locator('.record-held-back')).toHaveText('State unknown, so not offered: lendBook, returnBook, markLost');
  });
}

test('ui.everywhere.offers-on-records: only the description’s operations', async ({ page }) => {
  await signInAs(page, 'reader', at('queries/books'));
  await expect(await openOffers(page, 'book', IDS.bookFull)).toHaveText(['book']);
});
