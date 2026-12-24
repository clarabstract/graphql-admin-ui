/** One axe check of each screen. Only what is serious or critical fails. */
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { answer, at, button, expect, field, heading, IDS, signInAs, test } from './query-helpers.ts';

async function expectAccessible(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  const found = violations
    .filter(({ impact }) => impact === 'serious' || impact === 'critical')
    .map(({ id, nodes }) => ({ id, at: nodes.slice(0, 3).map(({ target }) => target.join(' ')) }));
  expect(found).toEqual([]);
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`accessible, ${colorScheme}`, () => {
    test.use({ colorScheme });

    test('start', async ({ page }) => {
      await signInAs(page, 'librarian', '/admin/');
      await expect(heading(page, 'library')).toBeVisible();
      await expectAccessible(page);
    });

    test('query, as blocks and as a table', async ({ page }) => {
      await signInAs(page, 'librarian', at('queries/books'));
      await expect(answer(page)).toContainText('Kindred');
      await page.locator('.folded-fields > summary').click();
      await expectAccessible(page);
      await button(page, 'Table').click();
      await expectAccessible(page);
    });

    test('mutation, filled in and refused', async ({ page }) => {
      await signInAs(page, 'librarian', at('mutations/updateBook', `&record=${IDS.bookFull}`));
      await expect(field(page, 'tags').locator('textarea').first()).toHaveValue('fantasy');
      await expectAccessible(page);
      await page.goto(at('mutations/createBook'));
      await button(page, 'Send').click();
      await expect(field(page, 'title').locator('.field-problem')).toBeVisible();
      await expectAccessible(page);
    });

    test('confirm', async ({ page }) => {
      await signInAs(page, 'librarian', at('mutations/deleteBook', `&record=${IDS.bookFull}`));
      await button(page, 'Send').click();
      await expect(heading(page, 'Send deleteBook?')).toBeVisible();
      await expectAccessible(page);
    });

    test('nothing here', async ({ page }) => {
      await signInAs(page, 'librarian', at('queries/nowhere'));
      await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
      await expectAccessible(page);
    });

    test('signed out', async ({ page }) => {
      await signInAs(page, 'librarian', '/admin/');
      await button(page, 'Sign out').click();
      await expect(heading(page, 'Sign in')).toBeVisible();
      await expectAccessible(page);
    });
  });
}
