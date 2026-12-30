/** `everywhere.stays-signed-in` and what the screen says when renewing didn't work. */
import { IDS } from '../fake/domain/store.ts';
import { TENANTS } from '../fake/users.ts';
import {
  answer, at, box, button, endSignInAt, expect, expectNowhere, field, heading, newTab, passAMinute, refuseNext, signedOut, signIn, signInAgain, signInButton,
  test, tripsToSignIn,
} from './sign-in-support.ts';

const HOUR = 3_600_000;
const TYPED = 'Typed long ago';
const updateBook = at('mutations/updateBook', `&record=${IDS.bookFull}`);
const notRenewed = /sign-in couldn’t be renewed/;

test.beforeEach(async ({ page }) => {
  await page.clock.install();
});

test('past the hour a change is sent with a new token, and nothing is asked', async ({ page, service, issuer }) => {
  await signIn(page, updateBook);
  await box(page, 'title').fill(TYPED);
  await page.clock.fastForward(HOUR);
  await button(page, 'Send').click();
  await expect(page.getByText('It worked.')).toBeVisible();
  expect(service.ranCount('updateBook')).toBe(1);
  expect(tripsToSignIn(issuer)).toHaveLength(1);
  expect(issuer.liveRefreshTokens()).toHaveLength(1);
});

test('a token the service refuses is renewed, and the call sent again', async ({ page, service, issuer }) => {
  await signIn(page, updateBook);
  await box(page, 'title').fill(TYPED);
  await passAMinute(page);
  refuseNext(service, 'updateBook');
  await button(page, 'Send').click();
  await expect(page.getByText('It worked.')).toBeVisible();
  expect(service.ranCount('updateBook')).toBe(1);
  expect(tripsToSignIn(issuer)).toHaveLength(1);
});

test('with the issuer out of reach nothing is sent or lost, and trying again works', async ({ page, service, issuer }) => {
  await signIn(page, updateBook);
  await box(page, 'title').fill(TYPED);
  await page.clock.fastForward(HOUR);
  issuer.knobs.renewal = 'drop';
  await button(page, 'Send').click();
  await expect(page.getByText(notRenewed).first()).toBeVisible();
  await expect(signInAgain(page)).toHaveCount(0);
  await expect(box(page, 'title')).toHaveValue(TYPED);
  await expect(box(page, 'title')).toBeEnabled();
  expect(service.ranCount('updateBook')).toBe(0);
  issuer.knobs.renewal = 'ok';
  await page.waitForTimeout(800);
  await button(page, 'Send').click();
  await expect(page.getByText('It worked.')).toBeVisible();
});

test('a query says the same, with the last answer still there', async ({ page, service, issuer }) => {
  await signIn(page, at('queries/shelves'));
  await expect(answer(page)).toContainText('Fiction');
  await page.clock.fastForward(HOUR);
  issuer.knobs.renewal = { status: 503 };
  const ran = service.ranCount('shelves');
  await button(page, 'Run').click();
  await expect(page.getByText(notRenewed).first()).toBeVisible();
  await expect(answer(page)).toContainText('Fiction');
  expect(service.ranCount('shelves')).toBe(ran);
  issuer.knobs.renewal = 'ok';
  await button(page, 'Try again').first().click();
  await expect(answer(page)).toContainText('Fiction');
  await expect(page.getByText(notRenewed)).toHaveCount(0);
});

test('once it has ended the screen stays, sends nothing, and Send leads to signing in again', async ({ page, service, issuer }) => {
  await signIn(page, updateBook);
  await box(page, 'title').fill(TYPED);
  await endSignInAt(page, service, issuer, 'updateBook');
  await button(page, 'Send').click();
  await expect(page.getByRole('alert').filter({ hasText: 'Your sign-in has ended.' })).toBeVisible();
  await expect(box(page, 'title')).toHaveValue(TYPED);
  await box(page, 'title').fill('Typed after it ended');
  await page.waitForTimeout(800);
  const { length } = service.requests;
  await button(page, 'Send').click();
  await expect(signInAgain(page)).toBeFocused();
  expect(service.requests).toHaveLength(length);
  await page.keyboard.press('Enter');
  await expect(page.getByText('You had to sign in again, so this wasn’t sent.')).toBeVisible();
  await expect(box(page, 'title')).toHaveValue('Typed after it ended');
});

test('someone else’s token ends it', async ({ page, service, issuer }) => {
  await signIn(page, at('queries/shelves'));
  await expect(answer(page)).toContainText('Fiction');
  await page.clock.fastForward(HOUR);
  issuer.knobs.renewsFor = 'roamer';
  const { length } = service.requests;
  await button(page, 'Run').click();
  await expect(signInAgain(page)).toBeVisible();
  expect(service.requests).toHaveLength(length);
  await expect.poll(() => issuer.liveRefreshTokens()).toEqual([]);
});

test('without a refresh token it ends with its token', async ({ page, issuer }) => {
  issuer.knobs.givesRefreshToken = false;
  await signIn(page, at('queries/shelves'));
  await expect(answer(page)).toContainText('Fiction');
  await page.clock.fastForward(HOUR);
  await button(page, 'Run').click();
  await expect(signInAgain(page)).toBeVisible();
  await expect(answer(page)).toContainText('Fiction');
  expect(tripsToSignIn(issuer)).toHaveLength(1);
});

test('signing out ends the refresh tokens of every tab, before the issuer’s own sign-out', async ({ page, context, issuer }) => {
  await signIn(page);
  const other = await newTab(context, at('queries/shelves'));
  await expect(heading(other, 'shelves')).toBeVisible();
  expect(issuer.liveRefreshTokens()).toHaveLength(2);
  await button(page, 'Sign out').click();
  await expect(signedOut(other)).toBeVisible();
  await expect(signedOut(page)).toBeVisible();
  await expect.poll(() => issuer.liveRefreshTokens()).toEqual([]);
  const paths = issuer.requests.map(({ path }) => path.split('?')[0]);
  expect(paths.indexOf('/oauth/revoke')).toBeGreaterThan(-1);
  expect(paths.indexOf('/oauth/revoke')).toBeLessThan(paths.indexOf('/v2/logout'));
});

test('the refresh token is nowhere to be found, and goes only to the issuer', async ({ page, service, issuer, heard }) => {
  await signIn(page, at('queries/shelves'));
  await expect(answer(page)).toContainText('Fiction');
  const first = issuer.liveRefreshTokens();
  await page.clock.fastForward(HOUR);
  await button(page, 'Run').click();
  await expect.poll(() => service.ranCount('shelves')).toBe(2);
  const tokens = [...first, ...issuer.liveRefreshTokens()];
  expect(new Set(tokens).size).toBe(2);
  const toOthers = { ...heard, requests: heard.requests.filter(({ url }) => new URL(url).origin !== issuer.origin) };
  await expectNowhere(page, toOthers, service, tokens);
  for (const { url } of heard.requests) for (const token of tokens) expect(url).not.toContain(token);
  await button(page, 'Sign out').click();
  // The tab goes to the issuer and comes back.
  await expect.poll(() => issuer.requests.some(({ path }) => path.startsWith('/v2/logout'))).toBe(true);
  await page.waitForURL((url) => url.origin === service.origin);
  await expect(signInButton(page)).toBeVisible();
  await expectNowhere(page, toOthers, service, tokens);
});

test('changing tenant past the hour renews first', async ({ page, issuer }) => {
  await signIn(page, at('queries/shelves'));
  await page.clock.fastForward(HOUR);
  await page.goto(at('queries/shelves', '', TENANTS.annex));
  await expect(field(page, 'first').or(answer(page)).first()).toBeAttached();
  expect(issuer.liveRefreshTokens().length).toBeGreaterThan(0);
});

test('ui.everywhere.sign-in-ends-midway: signing in again is in sight however far down the page they are', async ({ page, service, issuer }) => {
  await signIn(page, at('mutations/updateBook', `&record=${IDS.bookFull}`));
  await box(page, 'title').fill('Not lost');
  await endSignInAt(page, service, issuer, 'updateBook');
  await button(page, 'Send').click();
  await expect(signInAgain(page)).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(100);
});

test('ui.everywhere.sign-in-ends-midway: from the list to pick a record from, with what was entered in the form', async ({ page, issuer }) => {
  await signIn(page, at('mutations/updateBook'));
  await box(page, 'title').fill('Not lost');
  await page.getByRole('button', { name: 'Pick book for id' }).click();
  const list = page.getByRole('dialog', { name: 'Pick book' });
  await expect(list.locator('.record-choice')).toHaveCount(10);
  await page.clock.fastForward(HOUR);
  issuer.endRefreshTokens();
  await list.getByRole('button', { name: 'Load more' }).click();
  await expect(list).toContainText('This wasn’t sent, because your sign-in has ended.');
  await expect(list.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await list.getByRole('button', { name: 'Sign in again' }).click();
  await expect(box(page, 'title')).toHaveValue('Not lost');
});
