/** `everywhere.stored-text-is-text` and `everywhere.values-as-shown`. */
import type { Page } from '@playwright/test';
import type { FakeService } from '../fake/service.ts';
import { answer, at, expect, IDS, items, run, signInAs, test } from './query-helpers.ts';

const openBook = async (page: Page, id: string) => {
  await signInAs(page, 'librarian', at('queries/book', `&record=${id}`));
  await expect(answer(page)).toContainText(id);
};
/** The answer's value of a field of the one record shown. */
const valueOf = (page: Page, name: string) =>
  answer(page).locator('.answer-field').filter({ has: page.locator(`> dt > code:text-is("${name}")`) }).first().locator('> dd');

test('ui.everywhere.stored-text-is-text: markup and addresses are only text', async ({ page }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await expect(answer(page)).toContainText('<img src=x onerror="alert(1)"><script>alert(2)</script>');
  await expect(answer(page)).toContainText('<b>not bold</b> &amp;');
  await expect(answer(page)).toContainText('<i>tag</i>');
  await expect(answer(page)).toContainText('https://evil.example/claim?you=won');
  await expect(answer(page)).toContainText('javascript:alert(1)');
  await expect(answer(page).locator('img, script, b, i, a:not(.record-label[href^="/admin/queries/"])')).toHaveCount(0);
  await answer(page).getByRole('button', { name: 'Table' }).first().click();
  await expect(answer(page).getByRole('table')).toContainText('<b>not bold</b>');
  await expect(answer(page).locator('img, script, b, i, a:not(.record-label[href^="/admin/queries/"])')).toHaveCount(0);
});

test('ui.everywhere.stored-text-is-text: line breaks kept, direction changes stay inside', async ({ page }) => {
  await openBook(page, IDS.bookLines);
  const blurb = valueOf(page, 'blurb');
  expect((await blurb.innerText()).replaceAll('\r', '')).toBe('One.\nTwo.\n\n\tThree, indented.');
  await page.goto(at('queries/book', `&record=${IDS.bookBidi}`));
  await expect(answer(page)).toContainText(IDS.bookBidi);
  const loose = await page.evaluate(() => {
    const walker = document.createTreeWalker(document.querySelector('main')!, NodeFilter.SHOW_TEXT);
    const found: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent!.includes('\u202e')) continue;
      let at = node.parentElement;
      while (at && !getComputedStyle(at).unicodeBidi.includes('isolate')) at = at.parentElement;
      if (!at || at.tagName === 'MAIN') found.push(node.textContent!);
    }
    return found;
  });
  expect(loose).toEqual([]);
});

test('ui.everywhere.stored-text-is-text: the service’s own words and messages too', async ({ page, service }) => {
  const words = '<b>bold?</b>\nsecond https://evil.example';
  await page.route('**/admin/description.json', async (route) => {
    const body = structuredClone(service.describe('librarian')) as unknown as { name: string; description: string; operations: { description: string | null }[] };
    body.name = words;
    body.description = words;
    for (const operation of body.operations) operation.description = words;
    await route.fulfill({ json: body });
  });
  await signInAs(page, 'librarian');
  expect(await page.locator('.lead').innerText()).toBe(words);
  await expect(page.locator('main b, main a[href^="https"], header b')).toHaveCount(0);
  await page.getByRole('main').getByRole('link', { name: 'books', exact: true }).click();
  expect(await page.locator('.lead').innerText()).toBe(words);
  await expect(answer(page)).toContainText(IDS.bookFull);
  service.next('books', { kind: 'error', code: 'BAD_USER_INPUT', message: words });
  await run(page);
  await expect(answer(page).locator('.outcome .stored-text')).toBeVisible();
  expect(await answer(page).locator('.outcome .stored-text').innerText()).toBe(words);
  await expect(page.locator('main b')).toHaveCount(0);
});

test('ui.everywhere.stored-text-is-text: descriptions of arguments and of their choices keep line breaks', async ({ page, service }) => {
  await page.route('**/admin/description.json', async (route) => {
    const body = JSON.parse(JSON.stringify(service.describe('librarian')));
    const books = body.operations.find((o: { name: string }) => o.name === 'books');
    books.arguments.find((a: { name: string }) => a.name === 'first').description = 'one\ntwo';
    const format = body.types.find((t: { name: string }) => t.name === 'BookFormat');
    format.values[0].description = 'three\nfour';
    await route.fulfill({ json: body });
  });
  await signInAs(page, 'librarian', at('queries/books'));
  await page.locator('.folded-fields > summary').click();
  await expect(page.locator('.field-description').first()).toBeVisible();
  expect(await page.locator('.field-description').first().innerText()).toBe('one\ntwo');
  await page.getByRole('combobox').selectOption('HARDBACK');
  await expect(page.locator('.enum-description')).toBeVisible();
  expect(await page.locator('.enum-description').innerText()).toBe('three\nfour');
});

test('ui.everywhere.values-as-shown: the browser’s zone with its offset, everything else as sent', async ({ page }) => {
  await openBook(page, IDS.bookFull);
  await expect(valueOf(page, 'lastSeenAt')).toHaveText(/Oct\.? 31, 2026.*6:30:00\.250 p\.m\. -07:00|Oct\.? 31, 2026.*18:30:00\.250.*-07:00/);
  await expect(valueOf(page, 'acquiredOn')).toHaveText('2026-01-02');
  await expect(valueOf(page, 'rating')).toHaveText('4.90');
  await expect(valueOf(page, 'format')).toHaveText('HARDBACK');
  await expect(valueOf(page, 'signed')).toHaveText('true');
  await expect(valueOf(page, 'pages')).toHaveText('183');
});

test('ui.everywhere.values-as-shown: no value, empty text and an empty list are told apart', async ({ page }) => {
  await openBook(page, IDS.bookEmpty);
  await expect(valueOf(page, 'title')).toHaveText('empty text');
  await expect(valueOf(page, 'blurb')).toHaveText('empty text');
  await expect(valueOf(page, 'pages')).toHaveText('no value');
  await expect(valueOf(page, 'lastSeenAt')).toHaveText('no value');
  await expect(valueOf(page, 'price')).toHaveText('no value');
  await expect(valueOf(page, 'borrower')).toHaveText('no value');
  await expect(valueOf(page, 'tags')).toHaveText('none'); // The page's words for an empty list.
});

test('ui.everywhere.values-as-shown: white space is kept', async ({ page }) => {
  await openBook(page, IDS.bookBlank);
  expect(await valueOf(page, 'title').locator('.stored-text').textContent()).toBe('   ');
  expect((await valueOf(page, 'title').locator('.stored-text').boundingBox())!.width).toBeGreaterThan(4);
});

/** A list of lists with a null and an empty one, and null items among objects, which the fake's schema has none of. */
async function oddShelves(page: Page, service: FakeService): Promise<void> {
  const cell = (nullable: boolean) => ({ kind: 'object', type: 'Cell', nullable, fields: [{ name: 'word', shape: { kind: 'scalar', type: 'String', nullable: true } }] });
  await page.route('**/admin/description.json', async (route) => {
    const body = JSON.parse(JSON.stringify(service.describe('librarian')));
    body.types.push({ kind: 'object', name: 'Cell', description: null, refersTo: null, fields: [{ name: 'word', type: 'String', description: null, refersTo: null }] });
    const shelf = body.types.find((t: { name: string }) => t.name === 'Shelf');
    shelf.fields.push({ name: 'grid', type: '[[Cell]]', description: null, refersTo: null });
    const shelves = body.operations.find((o: { name: string }) => o.name === 'shelves');
    shelves.responseShape.item.fields.push({
      name: 'grid',
      shape: { kind: 'list', nullable: true, item: { kind: 'list', nullable: true, item: cell(true) } },
    });
    shelves.responseShape.item.nullable = true;
    shelves.document = shelves.document.replace('name }', 'name grid { word } }');
    await route.fulfill({ json: body });
  });
  await page.route('**/graphql', async (route) => {
    const word = (w: string | null) => ({ __typename: 'Cell', word: w });
    const shelf = (n: number, grid: unknown) => ({ __typename: 'Shelf', id: `01jdq8m2k4t9v6x3c5b7sh000${n}`, code: `C${n}`, name: `Shelf ${n}`, grid });
    await route.fulfill({
      json: { data: { shelves: [shelf(1, [[word('a'), null, word('')], null, []]), null, shelf(2, [[word('b')]])] } },
    });
  });
}

test('ui.everywhere.values-as-shown: null items and lists of lists', async ({ page, service }) => {
  await oddShelves(page, service);
  await signInAs(page, 'librarian', at('queries/shelves'));
  await expect(items(page)).toHaveCount(3);
  await expect(items(page).nth(1)).toHaveText('2 no value');
  const first = items(page).first();
  await expect(first).toContainText('no value');
  await expect(first).toContainText('empty text');
  await expect(first).toContainText('none');
});

test('ui.screens.query.actions.switch-list-view: lists of lists switch together, null items stay rows', async ({ page, service }) => {
  await oddShelves(page, service);
  await signInAs(page, 'librarian', at('queries/shelves'));
  // Only lists whose items have fields: the outer one and each inner list of cells, not the list of lists.
  await expect(answer(page).getByRole('group', { name: 'Show grid as' })).toHaveCount(2);
  await expect(answer(page).getByRole('group', { name: 'Show shelves as' })).toHaveCount(1);
  await answer(page).getByRole('group', { name: 'Show grid as' }).first().getByRole('button', { name: 'Table' }).click();
  await expect(answer(page).getByRole('group', { name: 'Show grid as' }).nth(1).getByRole('button', { name: 'Table' })).toHaveAttribute('aria-pressed', 'true');
  await answer(page).getByRole('group', { name: 'Show shelves as' }).getByRole('button', { name: 'Table' }).click();
  const outer = answer(page).locator('.returned-fields > .answer-list > .answer-table-box > table');
  await expect(outer.locator('> tbody > tr')).toHaveCount(3);
  await expect(outer.locator('> tbody > tr').nth(1)).toHaveText('no value');
});
