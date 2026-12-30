/** `screens.choose-tenant`, the tenant in addresses, refusals, operations not offered, and what is sent. */
import { answer, at, button, expect, field, heading, IDS, items, run, signInAs, TENANTS, test } from './query-helpers.ts';
import { TENANT_NAMES } from '../fake/users.ts';
import { pickOffer } from './record-menu.ts';

/** One with a name in the token, and one without. */
const MAIN = `${TENANT_NAMES[TENANTS.main]} ID ${TENANTS.main}`;
const ANNEX = TENANTS.annex;

test('ui.screens.choose-tenant.shows.tenants: in the order given, none chosen', async ({ page, service }) => {
  await signInAs(page, 'roamer', '/admin/queries/shelves');
  await expect(heading(page, 'Choose a tenant')).toBeVisible();
  await expect(page.locator('.tenants button')).toHaveText([MAIN, ANNEX]);
  await expect(page.locator('.tenants button[aria-pressed="true"]')).toHaveCount(0);
  await expect(button(page, 'Sign out')).toBeVisible();
  await expect(button(page, 'Change tenant')).toHaveCount(0);
  expect(service.ranCount('shelves')).toBe(0);
});

test('ui.screens.choose-tenant.shows.tenants: none chosen even when there is one', async ({ page, service }) => {
  service.next('description.json', { kind: 'refusal', status: 400, message: 'Name one.', tenants: [TENANTS.main] });
  await signInAs(page, 'librarian');
  await expect(page.locator('.tenants button')).toHaveText([TENANTS.main]);
});

test('ui.screens.choose-tenant.actions.choose: loading, then the screen at the address opened', async ({ page, service }) => {
  await signInAs(page, 'roamer', '/admin/queries/shelves');
  await expect(heading(page, 'Choose a tenant')).toBeVisible();
  const held = service.next('description.json', { kind: 'hold' });
  await button(page, ANNEX).click();
  await expect(page.getByRole('main').getByRole('status')).toContainText(`Loading tenant ${TENANTS.annex}`);
  held.release();
  await expect(heading(page, 'shelves')).toBeVisible();
  await expect(answer(page)).toContainText('Annex shelf');
  await expect(page).toHaveURL(new RegExp(`/admin/queries/shelves\\?tenant=${TENANTS.annex}$`));
});

test('ui.screens.choose-tenant.states.error: the tenants, what failed, and a way to try again', async ({ page, service }) => {
  await signInAs(page, 'roamer');
  await expect(heading(page, 'Choose a tenant')).toBeVisible();
  service.next('description.json', { kind: 'drop' });
  await button(page, MAIN).click();
  await expect(page.getByRole('main')).toContainText(`Tenant ${MAIN} couldn’t be loaded.`);
  await expect(page.locator('.tenants button')).toHaveCount(2);
  service.next('description.json', { kind: 'error', code: 'INTERNAL_SERVER_ERROR' });
  await button(page, ANNEX).click();
  await expect(page.getByRole('main')).toContainText(`Tenant ${TENANTS.annex} couldn’t be loaded.`);
  await button(page, 'Try again').click();
  await expect(heading(page, 'library')).toBeVisible();
  await expect(page.getByRole('banner')).toContainText(TENANTS.annex);
});

test('ui.screens.choose-tenant.actions.choose.fails: a refusal is as description-refused says', async ({ page, service }) => {
  await signInAs(page, 'roamer');
  await expect(heading(page, 'Choose a tenant')).toBeVisible();
  service.next('description.json', { kind: 'error', code: 'FORBIDDEN', message: 'Not this one.' });
  await button(page, MAIN).click();
  await expect(page.getByRole('alert')).toContainText('Not this one.');
  // At once it would be the second half of a double click.
  await page.waitForTimeout(800);
  await page.getByRole('link', { name: /without this tenant/ }).click();
  await expect(heading(page, 'Choose a tenant')).toBeVisible();
});

test('ui.everywhere.one-tenant-at-a-time: an address without one, or with a bad one, gets the default', async ({ page }) => {
  await signInAs(page, 'librarian', '/admin/queries/shelves');
  await expect(page).toHaveURL(new RegExp(`/admin/queries/shelves\\?tenant=${TENANTS.main}$`));
  await page.goto(`/admin/queries/shelves?tenant=not-one&record=x`);
  await expect(page).toHaveURL(new RegExp(`/admin/queries/shelves\\?tenant=${TENANTS.main}&record=x$`));
  await expect(page.getByRole('banner')).toContainText(TENANTS.main);
  await page.goto(at('queries/shelves', '', TENANTS.annex.toUpperCase()));
  await expect(page).toHaveURL(new RegExp(`tenant=${TENANTS.annex}$`));
  await expect(answer(page)).toContainText('Annex shelf');
});

test('ui.everywhere.one-tenant-at-a-time: by its name, with the ID beside it when there are several', async ({ page }) => {
  await signInAs(page, 'librarian', '/admin/');
  await expect(page.getByRole('banner')).toContainText(`Tenant ${MAIN}`);
  await button(page, 'Change tenant').click();
  // A name is plain text, whatever is in it.
  const annex = page.getByRole('navigation', { name: 'Other tenants' }).getByRole('link');
  await expect(annex).toHaveText(`${TENANT_NAMES[TENANTS.annex]} ID ${TENANTS.annex}`);
  await annex.click();
  await expect(page.getByRole('banner')).toContainText(TENANT_NAMES[TENANTS.annex]);
  // Names are for reading: none is in an address, a title or the browser's storage.
  const kept = await page.evaluate(() => [location.href, document.title, JSON.stringify(history.state), ...Object.values(localStorage), ...Object.values(sessionStorage)].join(' '));
  for (const name of Object.values(TENANT_NAMES)) {
    expect(kept).not.toContain(name);
    expect(kept).not.toContain(encodeURIComponent(name));
  }
});

test('ui.everywhere.one-tenant-at-a-time: by its ID when it has no name', async ({ page }) => {
  await signInAs(page, 'reader', '/admin/');
  await expect(page.locator('.tenant')).toHaveText(`Tenant ${TENANTS.main}`);
});

test('ui.everywhere.one-tenant-at-a-time: a reload or new tab opens in the same one, and every call names it', async ({ page, context, service }) => {
  await signInAs(page, 'librarian', at('queries/books', '', TENANTS.annex));
  await expect(answer(page)).toContainText('Only in the annex');
  await page.reload();
  await expect(answer(page)).toContainText('Only in the annex');
  const other = await context.newPage();
  await other.goto(at('queries/books', '', TENANTS.annex));
  await expect(answer(other)).toContainText('Only in the annex');
  const calls = service.requests.filter((r) => r.path === '/graphql' || r.path === '/admin/description.json');
  expect(calls.length).toBeGreaterThan(4);
  expect(calls.map((r) => r.headers['tenant-id'])).toEqual(calls.map(() => TENANTS.annex));
});

test('ui.everywhere.description-refused: the message, sign out, and the start screen without the tenant', async ({ page }) => {
  await signInAs(page, 'librarian', at('queries/books', '', '01jdq8m2k4t9v6x3c5b7n0zz09'));
  await expect(page.getByRole('alert')).toContainText('You don’t belong to that tenant.');
  await expect(button(page, 'Sign out')).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText('books');
  await page.getByRole('link', { name: /without this tenant/ }).click();
  await expect(heading(page, 'library')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/admin/\\?tenant=${TENANTS.main}$`));
});

test('ui.everywhere.only-what-is-offered: any other address shows the same nothing', async ({ page, service }) => {
  await signInAs(page, 'reader');
  await expect(heading(page, 'library')).toBeVisible();
  const addresses = ['queries/searchBooks', 'mutations/createBook', 'queries/noSuchThing', 'mutations/book', 'queries', 'queries/books/more', 'elsewhere'];
  const seen = new Set<string>();
  for (const address of addresses) {
    await page.goto(at(address));
    await expect(heading(page, 'Nothing here for you')).toBeVisible();
    seen.add(await page.getByRole('main').innerText());
    expect(await page.title()).toBe('library');
  }
  expect(seen.size).toBe(1);
  await page.getByRole('link', { name: 'Go to the start screen' }).click();
  await expect(heading(page, 'library')).toBeVisible();
  expect(service.requests.filter((r) => r.path === '/graphql')).toHaveLength(0);
});

test('ui.everywhere.account-on-every-screen: the tenant can be changed from every screen', async ({ page }) => {
  await signInAs(page, 'librarian');
  for (const address of [at(''), at('queries/books'), at('mutations/createBook'), at('nowhere')]) {
    await page.goto(address);
    await expect(button(page, 'Change tenant')).toBeVisible();
    await expect(button(page, 'Sign out')).toBeVisible();
  }
  await page.goto(at('queries/book', `&record=${IDS.bookFull}`));
  await answer(page).getByRole('button', { name: /deleteBook/ }).click();
  await expect(heading(page, 'Send deleteBook?')).toBeVisible();
  await button(page, 'Change tenant').click();
  await page.getByRole('link', { name: TENANTS.annex }).click();
  await expect(heading(page, 'library')).toBeVisible();
});

test('ui.everywhere.secrets: /graphql gets only a document of the description, as it is there, and its variables', async ({ page, service }) => {
  await signInAs(page, 'librarian', at('queries/books'));
  await expect(items(page)).toHaveCount(10);
  await button(page, 'Load more').click();
  await field(page, 'titleContains').getByRole('textbox').fill('Kindred');
  await run(page);
  await expect(items(page)).toHaveCount(1);
  await pickOffer(page, 'book', IDS.bookLent, 'updateBook');
  await field(page, 'title').getByRole('textbox').fill('Kindred again');
  await button(page, 'Send').click();
  await expect(page.getByText('It worked.')).toBeVisible();
  const sent = service.requests.filter((r) => r.path.startsWith('/graphql'));
  expect(sent.length).toBeGreaterThan(4);
  const documents = service.describe('librarian').operations.map((o) => o.document);
  for (const request of sent) {
    expect(request.method).toBe('POST');
    expect(request.path).toBe('/graphql');
    const body = JSON.parse(request.body) as { query: string };
    expect(Object.keys(body).sort()).toEqual(['query', 'variables']);
    expect(documents).toContain(body.query);
  }
});
