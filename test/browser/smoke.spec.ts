/** Each thing a person comes to do, once, in a real browser. */
import type { Page } from '@playwright/test';
import { IDS } from '../fake/domain/store.ts';
import { expect, signInAs, test as base } from '../fake/playwright.ts';
import { TENANTS } from '../fake/users.ts';

/** Fails on anything in the console, and on what the page's policy stops. */
const test = base.extend<{ quiet: void }>({
  quiet: [
    async ({ context }, use) => {
      const heard: string[] = [];
      context.on('console', (message) => {
        // The browser itself writes down each answer with an error status.
        if (message.type() === 'error' && message.text().startsWith('Failed to load resource')) return;
        heard.push(`${message.type()}: ${message.text()}`);
      });
      context.on('weberror', (error) => heard.push(String(error.error())));
      await use();
      expect(heard).toEqual([]);
    },
    { auto: true },
  ],
});

const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { level: 1, name });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const at = (operation: string, query = '') => `/admin/${operation}?tenant=${TENANTS.main}${query}`;
const answer = (page: Page) => page.getByRole('region', { name: /What (comes|came) back/ });
const field = (page: Page, name: string) => page.locator('.field').filter({ has: page.locator(`> .field-heading .field-name:text-is("${name}")`) });

test('signs in, comes back to the address, and shows what can be run', async ({ page }) => {
  await signInAs(page, 'librarian', '/admin/queries/shelves');
  await expect(heading(page, 'shelves')).toBeFocused();
  expect(new URL(page.url()).search).toBe(`?tenant=${TENANTS.main}`);
  await expect(answer(page)).toContainText('Fiction');
  await page.getByRole('link', { name: 'library' }).click();
  await expect(heading(page, 'library')).toBeFocused();
  await expect(page.getByRole('main').getByRole('link', { name: 'createBook' })).toBeVisible();
  await page.goBack();
  await expect(heading(page, 'shelves')).toBeVisible();
  await expect(answer(page)).toContainText('Fiction');
});

test('runs a query, loads more, and comes back to all of it', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await expect(answer(page)).toContainText(IDS.bookFull);
  await button(page, 'Load more').dblclick();
  await expect(answer(page)).toContainText('01jdq8m2k4t9v6x3c5b7bk0020');
  await expect(answer(page)).not.toContainText('01jdq8m2k4t9v6x3c5b7bk0021');
  await page.getByRole('link', { name: 'library' }).click();
  await expect(heading(page, 'library')).toBeVisible();
  const ran = service.ranCount('books');
  await page.goBack();
  await expect(answer(page)).toContainText('01jdq8m2k4t9v6x3c5b7bk0020');
  expect(service.ranCount('books')).toBe(ran);
});

test('acts on a record with its current values, and shows the query anew after', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/book', `&record=${IDS.bookFull}`));
  await answer(page).getByRole('button', { name: /updateBook/ }).click();
  await expect(heading(page, 'updateBook')).toBeFocused();
  expect(await page.evaluate(() => JSON.stringify(history.state))).not.toContain(IDS.bookFull);
  const title = field(page, 'title').getByRole('textbox');
  const before = service.data().books[0]!.title;
  await expect(title).toHaveValue(before);
  await title.fill('A new title');
  await button(page, 'Send').dblclick();
  await expect(page.getByText('It worked.')).toBeVisible();
  expect(service.ranCount('updateBook')).toBe(1);
  expect(service.data().books[0]!.title).toBe('A new title');
  await expect(title).toBeDisabled();
  await page.goBack();
  await expect(heading(page, 'book')).toBeVisible();
  await expect(answer(page)).toContainText('A new title');
});

test('says beside a value that it could not be read', async ({ page, service }) => {
  await signInAs(page, 'librarian');
  // Its retries fail as well.
  for (let i = 0; i < 6; i++) service.next('book', { kind: 'error', code: 'INTERNAL_SERVER_ERROR' });
  await page.goto(at('mutations/updateBook', `&record=${IDS.bookFull}`));
  await expect(page.getByText('The record couldn’t be read just now.')).toBeVisible({ timeout: 20_000 });
  const title = field(page, 'title');
  await expect(title.getByText('The record’s current value isn’t known.')).toBeVisible();
  await expect(title.locator('[aria-invalid="true"]')).toHaveCount(0);
});

test('creates: a refused form, a declared error, then it works', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('mutations/createBook'));
  await button(page, 'Send').click();
  const title = field(page, 'title').getByRole('textbox');
  await expect(title).toBeFocused();
  await expect(title).toHaveAttribute('aria-invalid', 'true');
  await title.fill(service.data().books[0]!.title);
  await field(page, 'shelfId').getByRole('textbox').fill(IDS.shelfFiction);
  await button(page, 'Send').click();
  await expect(page.getByText('Nothing was changed.')).toBeVisible();
  await expect(answer(page)).toContainText('DuplicateTitle');
  await title.fill('Brand new');
  await button(page, 'Send').click();
  await expect(page.getByText('It worked.')).toBeVisible();
  await expect(button(page, 'Run it again')).toBeVisible();
  await expect(answer(page)).toContainText('Brand new');
  expect(service.data().books.filter((book) => book.title === 'Brand new')).toHaveLength(1);
});

test('asks before it destroys: cancel, then confirm', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/book', `&record=${IDS.bookFull}`));
  await answer(page).getByRole('button', { name: /deleteBook/ }).click();
  await expect(heading(page, 'Send deleteBook?')).toBeFocused();
  await expect(page.getByRole('main')).toContainText(IDS.bookFull);
  await button(page, 'Cancel').click();
  await expect(heading(page, 'deleteBook')).toBeVisible();
  expect(service.ranCount('deleteBook')).toBe(0);
  await button(page, 'Send').click();
  await button(page, 'Confirm').dblclick();
  await expect(page.getByText('It worked.')).toBeVisible();
  expect(service.ranCount('deleteBook')).toBe(1);
  await page.goBack();
  await expect(heading(page, 'book')).toBeVisible();
  await expect(page.getByText('No such record was found.')).toBeVisible();
});

test('is only the form again after a reload of the question', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('mutations/withdrawShelf', `&record=${IDS.shelfFiction}`));
  await field(page, 'reason').getByRole('textbox').fill('Too old');
  await button(page, 'Send').click();
  await expect(heading(page, 'Send withdrawShelf?')).toBeVisible();
  await expect(page.getByRole('main')).toContainText('Too old');
  page.on('dialog', (dialog) => void dialog.accept());
  await page.reload();
  await expect(heading(page, 'withdrawShelf')).toBeVisible();
  await expect(field(page, 'reason').getByRole('textbox')).toHaveValue('');
  expect(service.ranCount('withdrawShelf')).toBe(0);
});

test('an unknown outcome is tried again by itself, then by hand, and asks before leaving', async ({ page, service }) => {
  test.setTimeout(60_000);
  await signInAs(page, 'librarian', at('mutations/updateBook', `&record=${IDS.bookFull}`));
  const title = field(page, 'title').getByRole('textbox');
  await expect(title).toHaveValue(service.data().books[0]!.title);
  await title.fill('Sent more than once');
  for (let i = 0; i < 4; i++) service.next('updateBook', { kind: 'drop' });
  await button(page, 'Send').click();
  await expect(page.getByText('No answer yet. Trying again…')).toBeVisible();
  await page.getByRole('link', { name: 'library' }).click();
  await expect(page.getByRole('dialog', { name: 'Leave this screen?' })).toBeVisible();
  await button(page, 'Stay').click();
  await expect(page.getByText('It isn’t known whether anything changed.')).toBeVisible({ timeout: 15_000 });
  await button(page, 'Sign out').click();
  await expect(page.getByRole('dialog', { name: 'Sign out?' })).toBeVisible();
  await page.keyboard.press('Escape');
  await button(page, 'Try again').click();
  await expect(page.getByText('It worked.')).toBeVisible();
  expect(service.data().books[0]!.title).toBe('Sent more than once');
});

test('a call that may not be repeated is not tried again', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('mutations/createBook'));
  await field(page, 'title').getByRole('textbox').fill('Only once');
  await field(page, 'shelfId').getByRole('textbox').fill(IDS.shelfFiction);
  service.next('createBook', { kind: 'drop', when: 'after' });
  await button(page, 'Send').click();
  await expect(page.getByText('The change may have been made')).toBeVisible();
  await expect(button(page, 'Try again')).toHaveCount(0);
  await button(page, 'Change it').click();
  await expect(page.getByText('The earlier submission may have gone through.')).toBeVisible();
  await expect(field(page, 'title').getByRole('textbox')).toBeEnabled();
  expect(service.ranCount('createBook')).toBe(1);
});

test('signing out reaches the other tab', async ({ page, context }) => {
  await signInAs(page, 'librarian');
  await expect(heading(page, 'library')).toBeVisible();
  const other = await context.newPage();
  await other.goto('/admin/queries/shelves');
  await expect(heading(other, 'shelves')).toBeVisible();
  await button(page, 'Sign out').click();
  await expect(page.getByText('You are signed out.')).toBeVisible();
  await expect(heading(other, 'Sign in')).toBeVisible();
  await expect(other.getByRole('main')).not.toContainText('Fiction');
});

test('chooses a tenant, then changes it', async ({ page }) => {
  await signInAs(page, 'roamer');
  await expect(heading(page, 'Choose a tenant')).toBeFocused();
  await button(page, TENANTS.main).click();
  await expect(heading(page, 'library')).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: 'createBook' })).toBeVisible();
  await button(page, 'Change tenant').click();
  await page.getByRole('link', { name: TENANTS.annex }).click();
  await expect(page.getByRole('banner')).toContainText(TENANTS.annex);
  await expect(page.getByRole('main').getByRole('link', { name: 'shelves' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: 'createBook' })).toHaveCount(0);
});

test('a sign-in that ends midway brings back what was entered', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('mutations/updateBook', `&record=${IDS.bookFull}`));
  const title = field(page, 'title').getByRole('textbox');
  await expect(title).toHaveValue(service.data().books[0]!.title);
  await title.fill('Kept over the trip');
  service.next('updateBook', { kind: 'error', code: 'UNAUTHENTICATED' });
  await button(page, 'Send').click();
  const issuerButton = page.locator('button[name="user"][value="librarian"]');
  const notSent = page.getByText('You had to sign in again, so this wasn’t sent.');
  await expect(issuerButton.or(notSent).or(button(page, 'Sign in'))).toBeVisible();
  if (await button(page, 'Sign in').isVisible()) await button(page, 'Sign in').click();
  if (await issuerButton.isVisible()) await issuerButton.click();
  await expect(notSent).toBeVisible();
  await expect(title).toHaveValue('Kept over the trip');
  expect(service.ranCount('updateBook')).toBe(0);
});

test('fills in objects in objects and lists, and keeps them as they were sent', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('mutations/createBook'));
  await field(page, 'title').getByRole('textbox').fill('With tags');
  await field(page, 'shelfId').getByRole('textbox').fill(IDS.shelfFiction);
  const tags = field(page, 'tags');
  await tags.getByRole('button', { name: /^Add/ }).click();
  await tags.getByRole('textbox').fill('first');
  await button(page, 'Send').click();
  await expect(page.getByText('It worked.')).toBeVisible();
  expect(service.data().books.at(-1)!.tags).toEqual(['first']);
  await expect(tags.getByRole('textbox')).toBeDisabled();
  await expect(tags.getByRole('button', { name: /^Add/ })).toBeDisabled();
  await button(page, 'Run it again').click();
  await expect(tags.getByRole('textbox')).toBeEnabled();
  await expect(tags.getByRole('textbox')).toHaveValue('first');
});

test('follows a changed service without losing the message or what was entered', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('mutations/renameShelf', `&record=${IDS.shelfFiction}`));
  await expect(field(page, 'name').getByRole('textbox')).toHaveValue('Fiction');
  await field(page, 'name').getByRole('textbox').fill('Novels');
  service.change({
    operation: 'renameShelf',
    addArgument: { name: 'why', type: 'String', description: null, default: null, refersTo: null } as never,
  });
  service.next('renameShelf', { kind: 'error', code: 'BAD_USER_INPUT', message: 'Not like that.' });
  await button(page, 'Send').click();
  await expect(page.getByText('Not like that.')).toBeVisible();
  await expect(field(page, 'why')).toBeVisible();
  await expect(page.getByText('The service has changed, and this form with it.')).toBeVisible();
  await expect(page.getByText('Not like that.')).toBeVisible();
  await expect(field(page, 'name').getByRole('textbox')).toHaveValue('Novels');
  service.next('renameShelf', { kind: 'error', code: 'FORBIDDEN', message: 'Not you.' });
  service.change({ removeOperation: 'renameShelf' });
  await button(page, 'Send').click();
  await expect(page.getByText('can’t be run any more')).toBeVisible();
  await expect(page.getByText('Not you.')).toBeVisible();
});

test('says after signing in again that an unknown submission may have gone through', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('mutations/updateBook', `&record=${IDS.bookFull}`));
  const title = field(page, 'title').getByRole('textbox');
  await expect(title).toHaveValue(service.data().books[0]!.title);
  await title.fill('Went through');
  service.next('updateBook', { kind: 'drop', when: 'after' });
  service.next('updateBook', { kind: 'error', code: 'UNAUTHENTICATED' });
  await button(page, 'Send').click();
  const issuerButton = page.locator('button[name="user"][value="librarian"]');
  const mayHave = page.getByText('The earlier submission may have gone through.');
  await expect(issuerButton.or(mayHave).or(button(page, 'Sign in'))).toBeVisible();
  if (await button(page, 'Sign in').isVisible()) await button(page, 'Sign in').click();
  await expect(issuerButton.or(mayHave)).toBeVisible();
  if (await issuerButton.isVisible()) await issuerButton.click();
  await expect(mayHave).toBeVisible();
  await expect(title).toHaveValue('Went through');
});

test('keeps the last list view for the next visit, and forgets it on signing out', async ({ page }) => {
  await signInAs(page, 'librarian', at('queries/shelves'));
  await answer(page).getByRole('button', { name: 'Table' }).click();
  await expect(answer(page).getByRole('table')).toBeVisible();
  await page.goto(at('queries/books'));
  await expect(answer(page).getByRole('table').first()).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain(IDS.shelfFiction);
  await button(page, 'Sign out').click();
  await expect(page.getByText('You are signed out.')).toBeVisible();
  // The trip to the issuer to sign out there may still be under way.
  await expect(async () => {
    expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('table');
  }).toPass();
});

test('acts on a record by keyboard alone', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/book', `&record=${IDS.bookFull}`));
  await answer(page).getByRole('button', { name: /deleteBook/ }).focus();
  await page.keyboard.press('Enter');
  await expect(heading(page, 'Send deleteBook?')).toBeFocused();
  await expect(button(page, 'Confirm')).toBeEnabled();
  // What the record is called comes first, and opens it.
  await page.keyboard.press('Tab');
  await expect(page.getByRole('main').getByRole('link')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(button(page, 'Cancel')).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByText('It worked.')).toBeVisible();
  expect(service.ranCount('deleteBook')).toBe(1);
});

test.describe('with a token by hand', () => {
  test.use({ serviceOptions: { tokenByHand: true, app: false } });
  test('takes a pasted token, and says when one is refused', async ({ page, service }) => {
    await page.goto('/admin/');
    await expect(heading(page, 'Sign in')).toBeFocused();
    const box = page.getByLabel('Token', { exact: true });
    await box.fill('not.a.token');
    await button(page, 'Use this token').click();
    await expect(page.getByText('The service didn’t accept your token.')).toBeVisible();
    await expect(box).toHaveValue('');
    await box.fill(await service.tokenFor('librarian'));
    await button(page, 'Use this token').click();
    await expect(heading(page, 'library')).toBeVisible();
  });
});
