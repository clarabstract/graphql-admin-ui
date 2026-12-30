/** `screens.query`: acting on records, blocks and tables, and coming back. */
import type { Page } from '@playwright/test';
import { answer, at, button, expect, field, heading, IDS, items, run, signInAs, TENANTS, test } from './query-helpers.ts';
import { pickOffer } from './record-menu.ts';

const toTable = (page: Page, name: string) => answer(page).getByRole('group', { name: `Show ${name} as` }).first().getByRole('button', { name: 'Table' }).click();

test('ui.screens.query.actions.act-on-record: opens filled in with its label, nothing sent', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await pickOffer(page, 'book', IDS.bookFull, 'updateBook');
  await expect(heading(page, 'updateBook')).toBeVisible();
  await expect(field(page, 'id').getByRole('textbox')).toHaveValue(IDS.bookFull);
  await expect(field(page, 'id')).toContainText('A Wizard of Earthsea (A1 · Fiction)');
  await expect(field(page, 'title').getByRole('textbox')).toHaveValue('A Wizard of Earthsea');
  expect(service.ranCount('updateBook')).toBe(0);
});

test('ui.screens.query.actions.switch-list-view: the same values and offers, a list inside items in all together, no new run', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/shelfReport'));
  const outer = answer(page).locator('.returned-fields > .answer-list').first();
  await expect(outer.locator('> ol > li')).toHaveCount(4);
  // In sight for a record in a block, behind a button in a table and for a link.
  const offers = answer(page).locator('.record-menu-button, .record-offers');
  const offersBefore = await offers.count();
  const inner = answer(page).getByRole('group', { name: 'Show books as' });
  await expect(inner).toHaveCount(3); // A shelf without books has no switch.
  await inner.first().getByRole('button', { name: 'Table' }).click();
  await expect(answer(page).getByRole('table')).toHaveCount(4); // Three inner, and the untouched outer one.
  await expect(inner.nth(1).getByRole('button', { name: 'Table' })).toHaveAttribute('aria-pressed', 'true');
  expect(await offers.count()).toBe(offersBefore);
  // Outer list was never switched: it follows the last choice for any list, the inner ones inside its cells.
  await expect(answer(page).getByRole('group', { name: 'Show shelfReport as' }).getByRole('button', { name: 'Table' })).toHaveAttribute('aria-pressed', 'true');
  expect(service.ranCount('shelfReport')).toBe(1);
});

test('ui.screens.query.actions.switch-list-view: a table has the schema’s fields as columns, nested values in cells', async ({ page }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await toTable(page, 'items');
  const table = answer(page).getByRole('table').first();
  const columns = await table.locator('> thead th code').allTextContents();
  expect(columns).toEqual(['id', 'title', 'blurb', 'pages', 'rating', 'signed', 'acquiredOn', 'lastSeenAt', 'format', 'shelf', 'price', 'finesOwed', 'state', 'borrower', 'tags', 'version']);
  const first = table.locator('> tbody > tr').first();
  await expect(first).toContainText('24.50');
  await expect(first).toContainText('A1 · Fiction');
  await expect(first).toContainText('fantasy');
});

test('ui.screens.query.rules.list-view-kept: per list, added items too, else the last choice, kept through reload', async ({ page }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await toTable(page, 'items');
  await button(page, 'Load more').click();
  await expect(answer(page).getByRole('table').first().locator('> tbody > tr')).toHaveCount(20);
  await page.getByRole('link', { name: 'library' }).click();
  await page.getByRole('main').getByRole('link', { name: 'shelves', exact: true }).click();
  await expect(answer(page).getByRole('table')).toBeVisible(); // Never switched: as last chosen.
  await answer(page).getByRole('button', { name: 'Blocks' }).click();
  await page.getByRole('link', { name: 'library' }).click();
  await page.getByRole('main').getByRole('link', { name: 'books', exact: true }).click();
  await expect(answer(page).getByRole('table').first()).toBeVisible(); // Switched itself: keeps its own.
  const kept = await page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.includes('list')));
  expect(kept).toEqual([['graphql-admin-ui:list-view', '"blocks"']]);
  await answer(page).getByRole('button', { name: 'Table' }).first().click();
  await page.reload();
  const pressed = (name: string) => answer(page).getByRole('group', { name: 'Show items as' }).getByRole('button', { name });
  await expect(pressed('Table')).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Sign out').click();
  await expect(page.getByText('You are signed out.')).toBeVisible();
  await button(page, 'Sign in').click();
  const issuerButton = page.locator('button[name="user"][value="librarian"]');
  await expect(issuerButton.or(heading(page, 'library'))).toBeVisible();
  if (await issuerButton.isVisible()) await issuerButton.click();
  await page.getByRole('main').getByRole('link', { name: 'books', exact: true }).click();
  await expect(pressed('Blocks')).toHaveAttribute('aria-pressed', 'true');
});

for (const [name, whileAway] of [['released while away', true], ['released after coming back', false]] as const) {
  test(`ui.screens.query.actions.next-page: left while loading more, ${name}, each item once`, async ({ page, service }) => {
    await signInAs(page, 'librarian', at('queries/books'));
    await expect(items(page)).toHaveCount(10);
    const held = service.next('books', { kind: 'hold' });
    await button(page, 'Load more').click();
    await held.reached;
    await page.getByRole('link', { name: 'library' }).click();
    await expect(heading(page, 'library')).toBeVisible();
    if (whileAway) held.release();
    await page.waitForTimeout(200);
    await page.goBack();
    await expect(heading(page, 'books')).toBeVisible();
    if (!whileAway) held.release();
    await page.waitForTimeout(300);
    const more = button(page, 'Load more');
    if ((await items(page).count()) === 10) await more.click();
    await expect(items(page)).toHaveCount(20);
    await more.click();
    await expect(items(page)).toHaveCount(25);
  });
}

test('ui.screens.query.rules.as-it-was-on-return: arguments and every page, without running again', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await field(page, 'titleContains').getByRole('textbox').fill('e');
  await run(page);
  await expect(items(page)).toHaveCount(10);
  await button(page, 'Load more').click();
  await expect(items(page)).not.toHaveCount(10);
  const count = await items(page).count();
  await field(page, 'titleContains').getByRole('textbox').fill('edited, not run');
  await page.getByRole('link', { name: 'library' }).click();
  await expect(heading(page, 'library')).toBeVisible();
  const ran = service.ranCount('books');
  await page.goBack();
  await expect(items(page)).toHaveCount(count);
  await expect(field(page, 'titleContains').getByRole('textbox')).toHaveValue('edited, not run');
  expect(service.ranCount('books')).toBe(ran);
});

async function renameShelf(page: Page, name: string): Promise<void> {
  await pickOffer(page, 'shelf', IDS.shelfFiction, 'renameShelf');
  await expect(field(page, 'name').getByRole('textbox')).toHaveValue('Fiction');
  await field(page, 'name').getByRole('textbox').fill(name);
  await button(page, 'Send').click();
  await expect(page.getByText('It worked.')).toBeVisible();
}

test('ui.screens.query.rules.as-it-was-on-return: after a change it runs again, for as many pages as were shown', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await button(page, 'Load more').click();
  await expect(items(page)).toHaveCount(20);
  await button(page, 'Load more').click();
  await expect(items(page)).toHaveCount(25);
  await page.getByRole('link', { name: 'library' }).click();
  await page.getByRole('main').getByRole('link', { name: 'shelves', exact: true }).click();
  await renameShelf(page, 'Novels');
  const before = service.ranCount('books');
  await page.goBack(); // shelves
  await page.goBack(); // start
  await page.goBack(); // books
  await expect(items(page)).toHaveCount(25);
  expect(service.ranCount('books') - before).toBe(3);
  await expect(button(page, 'Load more')).toHaveCount(0);
});

test('ui.screens.query.rules.as-it-was-on-return: a page that fails while catching up can be tried again', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await button(page, 'Load more').click();
  await expect(items(page)).toHaveCount(20);
  await button(page, 'Load more').click();
  await expect(items(page)).toHaveCount(25);
  await page.getByRole('link', { name: 'library' }).click();
  await page.getByRole('main').getByRole('link', { name: 'shelves', exact: true }).click();
  await renameShelf(page, 'Novels');
  await page.goBack();
  await page.goBack();
  service.next('books', { kind: 'pass' });
  service.next('books', { kind: 'drop' });
  await page.goBack();
  await expect(answer(page)).toContainText('No more could be loaded.');
  await expect(items(page)).toHaveCount(10);
  await button(page, 'Try again').click();
  await expect(items(page)).toHaveCount(25);
});

test('ui.screens.query.rules.as-it-was-on-return: left while the run was waiting', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await expect(items(page)).toHaveCount(10);
  const held = service.next('books', { kind: 'hold' });
  await field(page, 'titleContains').getByRole('textbox').fill('Kindred');
  await run(page);
  await held.reached;
  await page.getByRole('link', { name: 'library' }).click();
  await expect(heading(page, 'library')).toBeVisible();
  await page.goBack();
  await expect(field(page, 'titleContains').getByRole('textbox')).toHaveValue('Kindred');
  await expect(items(page)).toHaveCount(1);
  held.release();
});

test('ui.screens.query.rules.as-it-was-on-return: after a reload only what the address holds', async ({ page }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await field(page, 'titleContains').getByRole('textbox').fill('Kindred');
  await run(page);
  await expect(items(page)).toHaveCount(1);
  page.on('dialog', (d) => void d.accept());
  await page.reload();
  await expect(field(page, 'titleContains').getByRole('textbox')).toHaveValue('');
  await expect(items(page)).toHaveCount(10);
});

test('ui.screens.query.rules.as-it-was-on-return: going back across a tenant change stays in the old tenant', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await field(page, 'titleContains').getByRole('textbox').fill('Kindred');
  await run(page);
  await expect(items(page)).toHaveCount(1);
  await button(page, 'Change tenant').click();
  await page.getByRole('link', { name: TENANTS.annex }).click();
  await page.getByRole('main').getByRole('link', { name: 'books', exact: true }).click();
  await expect(answer(page)).toContainText('Only in the annex');
  await expect(answer(page)).not.toContainText('Kindred');
  const ran = service.ranCount('books');
  await page.goBack();
  await expect(heading(page, 'library')).toBeVisible();
  await expect(page.getByRole('banner')).toContainText(TENANTS.annex);
  await page.goBack();
  await expect(page.getByRole('banner')).toContainText(TENANTS.main);
  await expect(field(page, 'titleContains').getByRole('textbox')).toHaveValue('Kindred');
  await expect(items(page)).toHaveCount(1);
  await expect(answer(page)).not.toContainText('annex');
  expect(service.ranCount('books')).toBe(ran);
});

test('ui.screens.query.rules.filling-in: left out, no value and empty text are told apart; bad values are not sent', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await expect(items(page)).toHaveCount(10);
  await expect(field(page, 'titleContains')).toContainText('Left out');
  await page.locator('.folded-fields > summary').click();
  await field(page, 'first').getByRole('spinbutton').fill('abc');
  const ran = service.requests.length;
  await run(page);
  await expect(field(page, 'first').locator('.field-problem')).toBeVisible();
  await expect(field(page, 'first').getByRole('spinbutton')).toHaveValue('abc');
  expect(service.requests.length).toBe(ran);
});
