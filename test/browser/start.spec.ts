/** `screens.start`, but for signing out. */
import { button, expect, field, heading, signInAs, TENANTS, test } from './query-helpers.ts';

const operationNames = (page: import('@playwright/test').Page, kind: string) => page.locator(`section[aria-labelledby="operations-${kind}"] li > a`).allTextContents();

test('ui.screens.start.shows.service and shows.operations: queries then mutations, in the schema’s order', async ({ page, service }) => {
  await signInAs(page, 'librarian');
  await expect(heading(page, 'library')).toBeVisible();
  await expect(page.locator('.lead')).toHaveText('Keeps track of a small library’s books.');
  const { operations } = service.describe('librarian');
  expect(await operationNames(page, 'query')).toEqual(operations.filter((o) => o.kind === 'query').map((o) => o.name));
  expect(await operationNames(page, 'mutation')).toEqual(operations.filter((o) => o.kind === 'mutation').map((o) => o.name));
  await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText(['Queries', 'Mutations']);
  for (const operation of operations) {
    const item = page.locator('main li').filter({ has: page.getByRole('link', { name: operation.name, exact: true }) });
    await expect(item).toContainText(operation.description!);
    await expect(item.getByText('destructive')).toHaveCount(operation.effect === 'DESTRUCTIVE' ? 1 : 0);
  }
});

test('ui.screens.start.url: `/admin` is the same screen, with the default tenant in the address', async ({ page }) => {
  await signInAs(page, 'librarian', '/admin');
  await expect(heading(page, 'library')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/admin/\\?tenant=${TENANTS.main}$`));
});

test('ui.screens.start.states.loading', async ({ page, service }) => {
  const held = service.next('description.json', { kind: 'hold' });
  await signInAs(page, 'librarian');
  await expect(page.getByText('Loading the service…')).toBeVisible();
  held.release();
  await expect(heading(page, 'library')).toBeVisible();
});

for (const behaviour of [{ kind: 'error', code: 'INTERNAL_SERVER_ERROR' }, { kind: 'drop' }, { kind: 'answer', as: 'html' }] as const) {
  test(`ui.screens.start.states.error: try again without signing in again (${behaviour.kind})`, async ({ page, service, issuer }) => {
    service.next('description.json', behaviour);
    await signInAs(page, 'librarian');
    await expect(page.getByText('It can’t be reached, or it failed.')).toBeVisible();
    const trips = issuer.requests.length;
    await button(page, 'Try again').click();
    await expect(heading(page, 'library')).toBeVisible();
    expect(issuer.requests.length).toBe(trips);
  });
}

test('ui.screens.start.states.not-allowed: shows what description-refused says', async ({ page }) => {
  await signInAs(page, 'outsider');
  await expect(page.getByRole('alert')).toContainText('You belong to no tenant of this service.');
  await expect(button(page, 'Sign out')).toBeVisible();
  await expect(page.getByRole('link', { name: /without this tenant/ })).toHaveCount(0);
});

test('ui.screens.start.states.empty: the service, and that there is nothing to run', async ({ page }) => {
  await signInAs(page, 'idle');
  await expect(heading(page, 'library')).toBeVisible();
  await expect(page.locator('.lead')).toBeVisible();
  await expect(page.getByText('There is nothing you can run in this tenant.')).toBeVisible();
  await expect(page.getByRole('heading', { level: 2 })).toHaveCount(0);
});

test('ui.screens.start.actions.open-query: its screen opens with an empty form, each time', async ({ page }) => {
  await signInAs(page, 'librarian');
  await page.getByRole('main').getByRole('link', { name: 'books', exact: true }).click();
  const title = field(page, 'titleContains').getByRole('textbox');
  await title.fill('typed');
  await page.getByRole('link', { name: 'library' }).click();
  await page.getByRole('main').getByRole('link', { name: 'books', exact: true }).click();
  await expect(title).toHaveValue('');
});

test('ui.screens.start.actions.open-mutation: its screen opens with an empty form', async ({ page, service }) => {
  await signInAs(page, 'librarian');
  await page.getByRole('main').getByRole('link', { name: 'createBook', exact: true }).click();
  await expect(heading(page, 'createBook')).toBeVisible();
  const title = field(page, 'title').getByRole('textbox');
  await expect(title).toHaveValue('');
  await title.fill('typed');
  await page.getByRole('link', { name: 'library' }).click();
  await page.getByRole('main').getByRole('link', { name: 'createBook', exact: true }).click();
  await expect(title).toHaveValue('');
  expect(service.ranCount('createBook')).toBe(0);
});

test('ui.screens.start.actions.change-tenant: not offered when the description lists one', async ({ page }) => {
  await signInAs(page, 'reader');
  await expect(heading(page, 'library')).toBeVisible();
  await expect(button(page, 'Change tenant')).toHaveCount(0);
});

test('ui.screens.start.actions.change-tenant: the start screen for that tenant, and back stays in the one before', async ({ page }) => {
  await signInAs(page, 'roamer');
  await page.getByRole('button', { name: TENANTS.main }).click();
  await expect(page.getByRole('main').getByRole('link', { name: 'createBook' })).toBeVisible();
  await page.getByRole('main').getByRole('link', { name: 'books', exact: true }).click();
  await expect(heading(page, 'books')).toBeVisible();
  await button(page, 'Change tenant').click();
  await expect(page.getByRole('navigation', { name: 'Other tenants' }).getByRole('link')).toHaveText([TENANTS.annex]);
  await page.getByRole('link', { name: TENANTS.annex }).click();
  await expect(heading(page, 'library')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/admin/\\?tenant=${TENANTS.annex}$`));
  await expect(page.getByRole('main').getByRole('link', { name: 'createBook' })).toHaveCount(0);
  await page.goBack();
  await expect(heading(page, 'books')).toBeVisible();
  await expect(page.getByRole('banner')).toContainText(TENANTS.main);
});

for (const [code, check] of [
  ['INTERNAL_SERVER_ERROR', 'It can’t be reached, or it failed.'],
  ['FORBIDDEN', 'Scripted FORBIDDEN.'],
] as const) {
  test(`ui.screens.start.actions.change-tenant.fails: for the new tenant (${code})`, async ({ page, service }) => {
    await signInAs(page, 'librarian');
    await expect(heading(page, 'library')).toBeVisible();
    service.next('description.json', { kind: 'error', code });
    await button(page, 'Change tenant').click();
    await page.getByRole('link', { name: TENANTS.annex }).click();
    await expect(page.getByRole('main')).toContainText(check);
    await expect(page.getByRole('banner')).toContainText(TENANTS.annex);
    await expect(button(page, 'Sign out')).toBeVisible();
    await expect(page.getByRole('main').getByRole('link', { name: 'createBook' })).toHaveCount(0);
    await expect(button(page, 'Change tenant')).toBeVisible();
    if (code === 'INTERNAL_SERVER_ERROR') await button(page, 'Try again').click();
    else await page.getByRole('link', { name: /without this tenant/ }).click();
    await expect(heading(page, 'library')).toBeVisible();
  });
}
