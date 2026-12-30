/** `everywhere.who-is-signed-in`. */
import { emailOf, USERS } from '../fake/users.ts';
import { at, button, endSignInAt, ended, expect, heading, passAMinute, refuseNext, signIn, signedOut, test } from './sign-in-support.ts';

test('everywhere.who-is-signed-in: the email address, on every screen, as text', async ({ page, issuer }) => {
  issuer.knobs.idToken = { email: '<b>ana</b>@library.example' };
  await signIn(page, at('queries/shelves'));
  const banner = page.getByRole('banner');
  for (const [address, title] of [[at('queries/shelves'), 'shelves'], [at(''), 'library'], [at('nowhere'), /./]] as const) {
    await page.goto(address);
    await expect(heading(page, title)).toBeVisible();
    await expect(banner).toContainText('Signed in as <b>ana</b>@library.example');
  }
});

test('everywhere.who-is-signed-in: on the choose-tenant screen, and another person is another address', async ({ page }) => {
  await signIn(page, '/admin/', 'roamer');
  await expect(heading(page, 'Choose a tenant')).toBeVisible();
  await expect(page.getByRole('banner')).toContainText(`Signed in as ${emailOf('roamer')}`);
});

for (const email of [undefined, '  ', 7]) {
  test(`everywhere.who-is-signed-in: the account ID when the email is ${JSON.stringify(email)}`, async ({ page, issuer }) => {
    issuer.knobs.idToken = { email };
    await signIn(page);
    await expect(page.getByRole('banner')).toContainText(`Signed in with account ID ${USERS.librarian.sub}`);
  });
}

test.describe('with a pasted token', () => {
  test.use({ serviceOptions: { tokenByHand: true, app: false } });
  test('everywhere.who-is-signed-in: the account ID for a pasted token', async ({ page, service }) => {
    await page.goto('/admin/');
    await page.getByLabel('Token', { exact: true }).fill(await service.tokenFor('reader'));
    await button(page, 'Use this token').click();
    await expect(page.getByRole('banner')).toContainText(`Signed in with account ID ${USERS.reader.sub}`);
  });
});

test('everywhere.who-is-signed-in: through a renewal, and until they sign out once it has ended', async ({ page, issuer, service }) => {
  const line = page.getByText(`Signed in as ${emailOf('librarian')}`);
  await signIn(page, at('queries/shelves'));
  await expect(heading(page, 'shelves')).toBeVisible();
  await passAMinute(page);
  refuseNext(service, 'shelves');
  await button(page, 'Run').click();
  await expect.poll(() => issuer.requests.filter(({ body }) => body.includes('grant_type=refresh_token')).length).toBe(1);
  await expect(line).toBeVisible();
  await endSignInAt(page, service, issuer, 'shelves');
  await button(page, 'Run').click();
  await expect(ended(page).first()).toBeVisible();
  await expect(line).toBeVisible();
  await button(page, 'Sign out').click();
  await expect(signedOut(page)).toBeVisible();
  await expect(line).toHaveCount(0);
});

test('everywhere.who-is-signed-in: the address is only on the screen', async ({ page, context, heard }) => {
  const email = emailOf('librarian');
  await signIn(page, at('queries/shelves'));
  await expect(page.getByRole('banner')).toContainText(email);
  const { origins, cookies } = await context.storageState();
  const tab = await page.evaluate(() => JSON.stringify([{ ...sessionStorage }, history.state, location.href, document.title]));
  expect(JSON.stringify([origins, cookies, tab, heard.console])).not.toContain(email);
  for (const { url, body, headers } of heard.requests) {
    expect(`${url} ${decodeURIComponent(body)} ${JSON.stringify(headers)}`).not.toContain(email);
  }
});
