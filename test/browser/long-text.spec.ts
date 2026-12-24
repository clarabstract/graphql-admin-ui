/** Long text in a table, and what would come back while nothing has. */
import { answer, at, button, expect, heading, run, field, IDS, signInAs, test } from './query-helpers.ts';

const LONG = 'A girl opens the green door and finds a library. '.repeat(20).trim();

test('ui.screens.query.actions.switch-list-view: long text in a table shows its first lines, and the rest in place when asked', async ({ page, service }) => {
  service.data().books[1]!.blurb = LONG;
  await signInAs(page, 'librarian', at('queries/books'));
  await expect(answer(page)).toContainText('Kindred');
  // As blocks there is room for all of it.
  await expect(button(page, 'Show all of blurb')).toHaveCount(0);
  await button(page, 'Table').click();
  const cell = answer(page).getByRole('cell').filter({ hasText: 'green door' });
  const short = (await cell.boundingBox())!.height;
  await button(page, 'Show all of blurb').press('Enter');
  const less = button(page, 'Show less of blurb');
  await expect(less).toBeFocused();
  await expect(less).toHaveAttribute('aria-expanded', 'true');
  expect((await cell.boundingBox())!.height).toBeGreaterThan(short * 1.5);
  await expect(heading(page, 'books')).toHaveCount(1);
  await less.click();
  await expect.poll(async () => (await cell.boundingBox())!.height).toBe(short);
  expect(service.ranCount('books')).toBe(1);
});

test('ui.screens.query.shows.answer: the fields that would come back are folded away until something has', async ({ page }) => {
  await signInAs(page, 'librarian', at('queries/shelf'));
  await expect(answer(page).getByRole('heading', { name: 'What comes back' })).toBeVisible();
  await expect(answer(page).getByText('code', { exact: true })).toBeHidden();
  await answer(page).locator('summary').click();
  await expect(answer(page).getByText('code', { exact: true })).toBeVisible();
  await field(page, 'id').getByRole('textbox').fill(IDS.shelfFiction);
  await run(page);
  await expect(answer(page).getByRole('heading', { name: 'What came back' })).toBeVisible();
  await expect(answer(page)).toContainText('Fiction');
  await expect(answer(page).locator('.folded-structure')).toHaveCount(0);
});
