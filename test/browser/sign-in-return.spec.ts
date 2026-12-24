/** `everywhere.comes-back-from-sign-in`: only an answer this tab asked for counts, and it is gone from the address first. */
import type { Page } from '@playwright/test';
import { IDS } from '../fake/domain/store.ts';
import type { FakeIssuer } from '../fake/issuer.ts';
import {
  at, atIssuer, button, expect, expectNothingOfTheService, failed, heading, historyOf, kept, newTab, readable, signIn, storageOf, test, tripsToSignIn,
} from './sign-in-support.ts';

const EVIL = 'evil-words-of-the-issuer';
const injected = {
  'a code and a state': `/admin/?code=${EVIL}&state=${EVIL}`,
  'a code alone': `/admin/?code=${EVIL}`,
  'a state alone, as after a sign-out': `/admin/?state=${EVIL}`,
  'an error with its description': `/admin/?error=${EVIL}&error_description=${EVIL}&error_uri=https://${EVIL}.example&state=${EVIL}`,
  'an error without a state': `/admin/?error=${EVIL}&error_description=${EVIL}`,
};

/** The address the issuer would send this tab back to with a code. The tab itself stays at the issuer. */
async function catchReturn(page: Page): Promise<string> {
  await expect(atIssuer(page)).toBeVisible();
  const { origin, search } = new URL(page.url());
  const answered = await page.context().request.post(`${origin}/login`, { form: { user: 'librarian', request: search }, maxRedirects: 0 });
  return answered.headers()['location']!;
}

const lastState = (issuer: FakeIssuer) => tripsToSignIn(issuer).at(-1)!.get('state')!;

async function expectDropped(page: Page): Promise<void> {
  expect(await readable(page)).not.toContain(EVIL);
  expect(page.url()).not.toContain(EVIL);
}

test.describe('everywhere.comes-back-from-sign-in: with no trip pending', () => {
  for (const [name, address] of Object.entries(injected)) {
    test(`${name} is dropped, and signing in goes on as if it weren’t there`, async ({ page, issuer }) => {
      await page.goto(address);
      await atIssuer(page).click();
      await expect(heading(page, 'library')).toBeVisible();
      await expectDropped(page);
      expect((await historyOf(page)).join()).not.toContain(EVIL);
      expect(issuer.requests.map(({ body, path }) => path + body).join()).not.toContain(EVIL);
    });
  }

  for (const [name, address] of Object.entries(injected)) {
    test(`${name} changes nothing for who signed out`, async ({ page, issuer }) => {
      await signIn(page);
      await button(page, 'Sign out').click();
      await expect(page.getByText('You are signed out.')).toBeVisible();
      await page.waitForURL((url) => url.pathname === '/admin/' && url.search === '');
      const trips = tripsToSignIn(issuer).length;
      await page.goto(address);
      await expect(page.getByText('You are signed out.')).toBeVisible();
      await expect(failed(page)).toHaveCount(0);
      await expectDropped(page);
      expect(tripsToSignIn(issuer)).toHaveLength(trips);
    });
  }
});

test.describe('everywhere.comes-back-from-sign-in: with a trip pending', () => {
  for (const [name, address] of Object.entries(injected)) {
    test(`${name} is dropped`, async ({ page, issuer }) => {
      await page.goto(at('queries/shelves'));
      await expect(atIssuer(page)).toBeVisible();
      await page.goto(address);
      await expect(atIssuer(page).or(failed(page))).toBeVisible();
      await expectDropped(page);
      expect(issuer.requests.map(({ body, path }) => path + body).join()).not.toContain(EVIL);
      if (await failed(page).isVisible()) throw new Error('An answer that was not asked for is told of as a failed sign-in.');
      await atIssuer(page).click();
      await expect(button(page, 'Sign out')).toBeVisible();
    });
  }

  test('someone else’s code with a wrong state signs nobody in', async ({ page, browser, service, issuer }) => {
    const elsewhere = await browser.newContext({ baseURL: service.origin });
    const attacker = await elsewhere.newPage();
    await attacker.goto('/admin/');
    const url = await catchReturn(attacker);
    await page.goto('/admin/');
    await expect(atIssuer(page)).toBeVisible();
    const exchanges = issuer.requests.filter(({ method }) => method === 'POST').length;
    await page.goto(url);
    await expect(atIssuer(page)).toBeVisible();
    expect(issuer.requests.filter(({ method }) => method === 'POST')).toHaveLength(exchanges);
    await elsewhere.close();
  });

  test('someone else’s code with this tab’s state gets no token', async ({ page, browser, service, issuer }) => {
    const elsewhere = await browser.newContext({ baseURL: service.origin });
    const attacker = await elsewhere.newPage();
    await attacker.goto('/admin/');
    const stolen = new URL(await catchReturn(attacker));
    await page.goto('/admin/');
    await expect(atIssuer(page)).toBeVisible();
    stolen.searchParams.set('state', lastState(issuer));
    await page.goto(stolen.href);
    await expect(failed(page)).toBeVisible();
    await expectNothingOfTheService(page);
    await elsewhere.close();
  });
});

test('everywhere.comes-back-from-sign-in: another tab can’t use this tab’s answer', async ({ page, context }) => {
  await page.goto(at('queries/shelves'));
  const url = await catchReturn(page);
  const other = await context.newPage();
  await other.goto(url);
  // The issuer knows them by now, so the other tab signs in for itself, at the start.
  await expect(heading(other, 'library')).toBeVisible();
  expect(other.url()).not.toContain('code=');
});

test('everywhere.comes-back-from-sign-in: an answer is used once', async ({ page, issuer }) => {
  await page.goto(at('queries/shelves'));
  const url = await catchReturn(page);
  await page.goto(url);
  await expect(heading(page, 'shelves')).toBeVisible();
  const trips = tripsToSignIn(issuer).length;
  await page.goto(url);
  await expect(heading(page, 'library')).toBeVisible();
  expect(tripsToSignIn(issuer)).toHaveLength(trips + 1);
});

test('everywhere.comes-back-from-sign-in: the answer is gone from the address and the history before anything is asked', async ({ page, service, issuer }) => {
  const seen: string[] = [];
  await page.route((url) => url.origin === issuer.origin || url.pathname.endsWith('.json'), async (route) => {
    if (route.request().resourceType() !== 'document' && page.url().startsWith(service.origin)) seen.push(await page.evaluate(() => location.href));
    await route.continue();
  });
  await signIn(page, at('queries/shelves'));
  expect(seen.length).toBeGreaterThan(2);
  for (const url of seen) expect(url).not.toMatch(/code=|state=/);
  expect((await historyOf(page)).filter((url) => url.startsWith(service.origin)).join()).not.toMatch(/code=|state=/);
});

test('everywhere.comes-back-from-sign-in: what it keeps to finish is in that tab alone, and gone when the tab is back', async ({ page, context, service, issuer }) => {
  await page.goto(at('queries/shelves'));
  await expect(atIssuer(page)).toBeVisible();
  const state = lastState(issuer);
  const other = await context.newPage();
  expect(await kept(other, service)).not.toContain(state);
  await atIssuer(page).click();
  await expect(heading(page, 'shelves')).toBeVisible();
  const now = await storageOf(page);
  expect(now).not.toContain(state);
  expect(now).not.toContain('queries/shelves');
  expect(now).not.toContain('verifier');
});

test('everywhere.comes-back-from-sign-in: it is gone too when they come back without an answer', async ({ page, service, issuer }) => {
  await page.goto('about:blank');
  await page.goto(at('queries/shelves'));
  await expect(atIssuer(page)).toBeVisible();
  const state = lastState(issuer);
  await page.route((url) => url.origin === issuer.origin, (route) => route.fulfill({ status: 204 }));
  await page.goto('/admin/');
  // On the way there again, and staying: a 204 leaves the tab where it is.
  await expect(page.getByText('Signing you in…')).toBeVisible();
  expect(await storageOf(page)).not.toContain(state);
  expect(service.requests.filter(({ path }) => path === '/graphql')).toEqual([]);
});

test('everywhere.comes-back-from-sign-in: the issuer is told nothing of the address they were at', async ({ page, issuer }) => {
  await signIn(page, at('queries/book', `&record=${IDS.bookFull}`));
  await expect(heading(page, 'book')).toBeVisible();
  await expect(page).toHaveURL(at('queries/book', `&record=${IDS.bookFull}`));
  const told = issuer.requests.map(({ path, body, headers }) => decodeURIComponent(path) + decodeURIComponent(body) + JSON.stringify(headers)).join('\n');
  for (const word of [IDS.bookFull, 'queries', '01jdq8m2k4t9v6x3c5b7n0mn01', 'tenant=']) expect(told).not.toContain(word);
});

test('everywhere.comes-back-from-sign-in: tabs that are away at the same time each come back to their own address', async ({ page, context }) => {
  await page.goto(at('queries/shelves'));
  const other = await newTab(context, at('queries/books'));
  await atIssuer(other, 'reader').click();
  await expect(heading(other, 'books')).toBeVisible();
  await atIssuer(page).click();
  await expect(heading(page, 'shelves')).toBeVisible();
});
