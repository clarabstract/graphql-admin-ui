/** ReturnedFields and what it is made of, in a browser, without the rest of the page. */
import { expect, test, type Page } from '@playwright/test';
import { IDS } from '../fake/domain/store.ts';
import { serveAnswerPage } from './serve.ts';

let served: Awaited<ReturnType<typeof serveAnswerPage>>;
test.beforeAll(async () => {
  served = await serveAnswerPage();
});
test.afterAll(() => served.close());

async function open(page: Page, operation: string, variables: object = {}, more: Record<string, string> = {}) {
  const query = new URLSearchParams({ operation, variables: JSON.stringify(variables), ...more });
  await page.goto(`${served.url}?${query}`);
  await expect(page.locator('.returned-fields')).toBeVisible();
}

const tableOf = (page: Page) => page.getByRole('button', { name: 'Table', exact: true });
const names = (page: Page) => page.locator('.record-menu-button, .record-offers').evaluateAll((offers) => offers.map((one) => one.getAttribute('aria-label')));

test('the same records, values and offers show as blocks and as a table', async ({ page }) => {
  await open(page, 'books', { first: 11 });
  await expect(page.locator('.record-label')).not.toHaveCount(0);
  const offers = await names(page);
  const values = await page.locator('.answer-values, .no-value').allTextContents();
  await tableOf(page).click();
  await expect(tableOf(page)).toBeFocused();
  await expect(tableOf(page)).toHaveAttribute('aria-pressed', 'true');
  expect(await names(page)).toEqual(offers);
  expect(await page.locator('.answer-values, .no-value').allTextContents()).toEqual(values);
  await expect(page.locator('thead th').nth(2)).toHaveText('title String');
  await expect(page.locator('tbody tr')).toHaveCount(11);
  await page.getByRole('row').filter({ hasText: IDS.bookLent }).getByRole('button', { name: `Operations on book ${IDS.bookLent}` }).click();
  await page.getByRole('menuitem', { name: 'returnBook' }).click();
  await expect(page.locator('output')).toHaveText(`returnBook book ${IDS.bookLent}`);
});

test('the same list in every item switches together, and an empty one has no switch', async ({ page }) => {
  await open(page, 'shelfReport');
  // The outer list, and the books of the three shelves that have some.
  await expect(tableOf(page)).toHaveCount(4);
  await expect(page.getByText('none', { exact: true })).not.toHaveCount(0);
  await tableOf(page).nth(1).press('Enter');
  await expect(page.getByRole('table')).toHaveCount(3);
  await tableOf(page).nth(0).press('Enter');
  await expect(page.getByRole('table')).toHaveCount(4);
});

test('declared errors show as blocks, aliases undone', async ({ page }) => {
  await open(page, 'lendBook', { input: { id: IDS.bookFull, memberId: IDS.memberFull } });
  const error = page.locator('.answer-errors > li');
  await expect(error).toHaveText(/^LimitReached They have as many as they may\.current3limit3$/);
  await expect(tableOf(page)).toHaveCount(0);
});

test('a label stands beside the ID, and the ID alone until it is there', async ({ page }) => {
  await open(page, 'book', { id: IDS.bookFull });
  await expect(page.getByRole('heading')).toHaveText(`A Wizard of Earthsea (A1 · Fiction) ${IDS.bookFull}`);
  await expect(page.getByRole('button', { name: 'book', exact: true })).toHaveCount(0);
  await open(page, 'book', { id: IDS.bookFull }, { labels: 'never' });
  await expect(page.getByRole('heading')).toHaveText(IDS.bookFull);
});

test('stored text stays text', async ({ page }) => {
  await open(page, 'books', { first: 11 });
  await expect(page.locator('.returned-fields').locator('a:not(.record-label), img, script, b, i, [title]:not(.record-offer, .mark), [style]')).toHaveCount(0);
  await expect(page.locator('.stored-text').getByText('One.')).toHaveCSS('white-space-collapse', 'preserve');
});

test('characters that turn the direction change nothing outside', async ({ page }) => {
  for (const stored of ['\u202Eabc', '\u2069\u202Eabc', '\u2069\u2069\u202E\u2067abc', '\u05D0\u05D1']) {
    await open(page, 'shelves', {}, { stored });
    const line = page.getByTestId('isolation');
    const before = (await line.locator('.stored-text').boundingBox())!;
    const lefts = await line.locator('span').last().evaluate((element) => {
      const text = element.firstChild!;
      return [...text.textContent!].map((_, index) => {
        const range = document.createRange();
        range.setStart(text, index);
        range.setEnd(text, index + 1);
        return range.getBoundingClientRect().x;
      });
    });
    expect(lefts[0]).toBeGreaterThanOrEqual(before.x + before.width);
    expect(lefts).toEqual([...lefts].sort((one, other) => one - other));
  }
});

test('a narrow screen scrolls only inside a table', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  for (const [operation, variables] of [['books', { first: 11 }], ['shelfReport', {}], ['searchBooks', { filter: {} }]] as const) {
    await open(page, operation, variables);
    const wide = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(await wide()).toBe(0);
    await tableOf(page).first().click();
    expect(await wide()).toBe(0);
  }
});

test('without an answer the fields show with their types, and no value', async ({ page }) => {
  await open(page, 'lendBook', {}, { structure: '' });
  await expect(page.locator('.answer-error-type')).toHaveText(['NotFound', 'BookUnavailable', 'LimitReached']);
  await expect(page.locator('.no-value, .record-id, button')).toHaveCount(0);
});
