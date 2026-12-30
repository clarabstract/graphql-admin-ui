/** `screens.start.actions.sign-out` and `everywhere.signed-out-stays-out`. */
import type { Page } from '@playwright/test';
import { chromium } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { IDS } from '../fake/domain/store.ts';
import type { FakeIssuer } from '../fake/issuer.ts';
import {
  answer, at, atIssuer, box, button, ended, expect, expectNothingOfTheService, heading, mayStillKnow, newTab, notSent, passAMinute,
  refuseNext, signInAgain, signedOut, signIn, signInButton, test, tokensSent, tripsToSignIn,
} from './sign-in-support.ts';

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Sign out?' });
const tripsToSignOut = (issuer: FakeIssuer) => issuer.requests.filter(({ path: target }) => target.startsWith('/v2/logout')).length;

async function signOut(page: Page): Promise<void> {
  await button(page, 'Sign out').click();
  await expect(signedOut(page)).toBeVisible();
}

/** The issuer shows a page of its own and hasn't signed them out yet, as when it asks them to confirm. */
async function issuerAsksFirst(page: Page, issuer: FakeIssuer): Promise<void> {
  await page.route((url) => url.origin === issuer.origin && url.pathname === '/v2/logout', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Issuer</title><h1>Really sign out?</h1>' }),
  );
}
const asksToConfirm = (page: Page) => page.getByRole('heading', { name: 'Really sign out?' });

test.describe('everywhere.signed-out-stays-out', () => {
  test('in every tab, whatever it shows', async ({ page, context, issuer }) => {
    await signIn(page);
    const others = await Promise.all([
      newTab(context, at('queries/shelves')),
      newTab(context, at('mutations/updateBook', `&record=${IDS.bookFull}`)),
      newTab(context, at('queries/book', `&record=${IDS.bookFull}`)),
      newTab(context, '/admin/no/such/place'),
    ]);
    for (const other of others) await expect(button(other, 'Sign out')).toBeVisible();
    await expect(box(others[1]!, 'title')).toHaveValue('A Wizard of Earthsea');
    await expect(answer(others[2]!)).toContainText('Earthsea');
    await signOut(page);
    const trips = tripsToSignIn(issuer).length;
    for (const other of others) {
      await expect(signedOut(other)).toBeVisible();
      await expect(mayStillKnow(other)).toBeVisible();
      await expectNothingOfTheServiceButItsAddress(other);
      await other.reload();
      await expect(signedOut(other)).toBeVisible();
    }
    expect(tripsToSignIn(issuer)).toHaveLength(trips);
  });

  test('in tabs opened later, until someone asks to sign in', async ({ page, context, issuer }) => {
    await signIn(page);
    await signOut(page);
    await page.close();
    const trips = tripsToSignIn(issuer).length;
    const later = await newTab(context, at('queries/shelves'));
    await expect(signedOut(later)).toBeVisible();
    await expect(mayStillKnow(later)).toBeVisible();
    const another = await newTab(context, '/admin/');
    await expect(signedOut(another)).toBeVisible();
    expect(tripsToSignIn(issuer)).toHaveLength(trips);
    await signInButton(later).click();
    await atIssuer(later).click();
    await expect(heading(later, 'shelves')).toBeVisible();
    // Someone asked, so the others may sign in by themselves again.
    await another.reload();
    await expect(heading(another, 'library')).toBeVisible();
  });

  test('also after the browser was closed', async ({ service, channel, headless }) => {
    // It starts two browsers of its own.
    test.slow();
    const profile = await mkdtemp(path.join(tmpdir(), 'admin-sign-out-'));
    const open = () => chromium.launchPersistentContext(profile, { ...(channel ? { channel } : {}), headless: headless ?? true, baseURL: service.origin });
    try {
      const first = await open();
      const page = await first.newPage();
      await signIn(page);
      await signOut(page);
      await page.waitForURL((url) => url.origin === service.origin);
      await first.close();
      const second = await open();
      const later = await second.newPage();
      await later.goto(at('queries/shelves'));
      await expect(signedOut(later)).toBeVisible();
      await second.close();
    } finally {
      await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    }
  });

  test('going back doesn’t bring anything back, in the tab that signed out and in another', async ({ page, context, service }) => {
    await signIn(page);
    await page.getByRole('main').getByRole('link', { name: 'shelves', exact: true }).click();
    await expect(answer(page)).toContainText('Fiction');
    const other = await newTab(context, at('queries/shelves'));
    await expect(answer(other)).toContainText('Fiction');
    await other.getByRole('link', { name: 'library', exact: true }).click();
    await expect(heading(other, 'library')).toBeVisible();
    // Another page, from which going back loads the page or shows it again.
    await other.goto('about:blank');
    await signOut(page);
    await page.waitForURL((url) => url.pathname === '/admin/' && url.search === '');
    const calls = service.requests.filter(({ path: target }) => target === '/graphql').length;
    for (let steps = 0; steps < 2; steps++) {
      await other.goBack();
      await expect(signedOut(other)).toBeVisible();
      await expectNothingOfTheServiceButItsAddress(other);
    }
    await page.goBack();
    await expect(signedOut(page)).toBeVisible();
    await expectNothingOfTheServiceButItsAddress(page);
    expect(service.requests.filter(({ path: target }) => target === '/graphql')).toHaveLength(calls);
  });

  test('a sign-in begun in another tab before the sign-out is dropped when it comes back', async ({ page, context, issuer }) => {
    await signIn(page);
    issuer.forgetSessions();
    const other = await newTab(context, at('queries/shelves'));
    await expect(atIssuer(other)).toBeVisible();
    await signOut(page);
    await atIssuer(other).click();
    await expect(signedOut(other)).toBeVisible();
    expect(new URL(other.url()).search).toBe('');
    await expectNothingOfTheServiceButItsAddress(other);
    // Signed in at the issuer again by now, and still the page doesn't by itself.
    await other.reload();
    await expect(signedOut(other)).toBeVisible();
  });

  test('also when someone signed in again in between', async ({ page, context, issuer }) => {
    await signIn(page);
    issuer.forgetSessions();
    const other = await newTab(context, at('queries/shelves'));
    await expect(atIssuer(other)).toBeVisible();
    await signOut(page);
    await signInButton(page).click();
    await atIssuer(page, 'reader').click();
    await expect(heading(page, 'library')).toBeVisible();
    await atIssuer(other, 'librarian').click();
    await expect(button(other, 'Sign out').or(signInButton(other)).or(atIssuer(other))).toBeVisible();
    await expect(heading(other, 'shelves')).toHaveCount(0);
  });

  test('a sign-out while another tab is being signed in wins', async ({ page, context, issuer }) => {
    await signIn(page);
    const other = await context.newPage();
    const slow = Promise.withResolvers<void>();
    const reached = Promise.withResolvers<void>();
    await other.route((url) => url.origin === issuer.origin, async (route) => {
      if (route.request().method() === 'POST') {
        reached.resolve();
        await slow.promise;
      }
      await route.continue().catch(() => {});
    });
    await other.goto(at('queries/shelves'));
    await reached.promise;
    await signOut(page);
    slow.resolve();
    await expect(signedOut(other)).toBeVisible();
    await other.waitForTimeout(300);
    await expect(signedOut(other)).toBeVisible();
  });
});

test.describe('screens.start.actions.sign-out', () => {
  test('the page has let go everywhere before anything else happens', async ({ page, context, issuer, service, heard }) => {
    await signIn(page, at('queries/shelves'));
    const other = await newTab(context, at('queries/books'));
    await expect(answer(other)).toContainText('Earthsea');
    const slow = Promise.withResolvers<void>();
    const asked = Promise.withResolvers<void>();
    await page.route((url) => url.origin === issuer.origin, async (route) => {
      asked.resolve();
      await slow.promise;
      await route.continue();
    });
    // Playwright reads nothing of a tab that is leaving, so the tab
    // itself notes what it showed when it asked for the issuer.
    await page.evaluate(() => {
      window.addEventListener('beforeunload', () => {
        sessionStorage.setItem('left-with', document.documentElement.outerHTML);
      });
    });
    // Not awaited: Playwright can wait here for the trip that is held.
    const clicked = button(page, 'Sign out').click();
    await asked.promise;
    await expect(signedOut(other)).toBeVisible();
    await expectNothingOfTheServiceButItsAddress(other);
    expect(tripsToSignOut(issuer)).toBe(0);
    slow.resolve();
    await clicked;
    await page.waitForURL((url) => url.pathname === '/admin/' && url.search === '');
    const left = await page.evaluate(() => sessionStorage.getItem('left-with'));
    expect(left).toContain('You are signed out.');
    expect(left).toContain('may still know you in this browser');
    for (const word of ['Fiction', 'updateBook', 'Run again']) expect(left).not.toContain(word);
    await expect(mayStillKnow(page)).toHaveCount(0);
    expect(tripsToSignOut(issuer)).toBe(1);
    // Nor did the issuer get the token.
    const told = JSON.stringify(issuer.requests);
    for (const token of tokensSent(heard, service)) expect(told).not.toContain(token);
  });

  test('done at the issuer: the next sign-in is an ordinary one', async ({ page, issuer }) => {
    await signIn(page);
    await signOut(page);
    await expect(mayStillKnow(page)).toHaveCount(0);
    await signInButton(page).click();
    await expect(atIssuer(page)).toBeVisible();
    expect(tripsToSignIn(issuer).at(-1)!.has('prompt')).toBe(false);
  });

  test('not confirmed there: the screen says so, and the next sign-in has them sign in afresh, once', async ({ page, issuer }) => {
    await signIn(page, at('queries/shelves'));
    await issuerAsksFirst(page, issuer);
    await button(page, 'Sign out').click();
    await expect(asksToConfirm(page)).toBeVisible();
    await page.goto(at('queries/shelves'));
    await expect(signedOut(page)).toBeVisible();
    await expect(mayStillKnow(page)).toBeVisible();
    await signInButton(page).click();
    // It still knows them, and asks all the same.
    await atIssuer(page, 'reader').click();
    await expect(heading(page, 'shelves')).toBeVisible();
    expect(tripsToSignIn(issuer).at(-1)!.get('prompt')).toBe('login');
    await page.reload();
    await expect(heading(page, 'shelves')).toBeVisible();
    expect(tripsToSignIn(issuer).at(-1)!.has('prompt')).toBe(false);
  });

  test('not confirmed there: afresh also from another tab, and again after a sign-in that was given up', async ({ page, context, issuer }) => {
    await signIn(page);
    await issuerAsksFirst(page, issuer);
    await button(page, 'Sign out').click();
    await expect(asksToConfirm(page)).toBeVisible();
    for (let i = 0; i < 2; i++) {
      const other = await newTab(context, '/admin/');
      await signInButton(other).click();
      await expect(atIssuer(other)).toBeVisible();
      await other.close();
    }
    expect(tripsToSignIn(issuer).slice(-2).map((query) => query.get('prompt'))).toEqual(['login', 'login']);
  });

  test('an answer to the sign-out that isn’t the one asked for doesn’t count as done', async ({ page, issuer }) => {
    await signIn(page);
    await issuerAsksFirst(page, issuer);
    await button(page, 'Sign out').click();
    await expect(asksToConfirm(page)).toBeVisible();
    await page.goto('/admin/?state=made-up');
    await expect(mayStillKnow(page)).toBeVisible();
    await signInButton(page).click();
    await expect(atIssuer(page)).toBeVisible();
  });

  test('the issuer can’t be reached: signed out all the same', async ({ page, issuer }) => {
    await signIn(page);
    await page.route((url) => url.origin === issuer.origin, (route) => route.abort());
    // Before the tab has left for there, going anywhere else would be cut off.
    const left = page.waitForEvent('requestfailed', (request) => new URL(request.url()).pathname === '/v2/logout');
    await button(page, 'Sign out').click();
    await left;
    await expect(signedOut(page).or(page.getByText('This site can’t be reached'))).toBeVisible();
    await page.goto('/admin/');
    await expect(signedOut(page)).toBeVisible();
    await expect(mayStillKnow(page)).toBeVisible();
  });

  for (const [name, tokenOf] of [['choose-tenant', 'roamer'], ['a refusal', 'outsider'], ['an empty start screen', 'idle']] as const) {
    test(`can be done from ${name}`, async ({ page }) => {
      await signIn(page, '/admin/', tokenOf);
      await signOut(page);
    });
  }

  test('asks first while a mutation is being sent in another tab', async ({ page, context, service }) => {
    await signIn(page);
    const other = await newTab(context, at('mutations/updateBook', `&record=${IDS.bookFull}`));
    await expect(box(other, 'title')).toHaveValue('A Wizard of Earthsea');
    const sent = service.next('updateBook', { kind: 'hold' });
    await button(other, 'Send').click();
    await sent.reached;
    await button(page, 'Sign out').click();
    await expect(dialog(page)).toBeVisible();
    await button(page, 'Stay signed in').click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(heading(page, 'library')).toBeVisible();
    sent.release();
    await expect(other.getByText('It worked.')).toBeVisible();
    await signOut(page);
    await expect(signedOut(other)).toBeVisible();
  });

  test('asks first while an outcome is unknown, in another tab and in its own', async ({ page, context, service }) => {
    await signIn(page);
    const other = await newTab(context, at('mutations/createBook'));
    await box(other, 'title').fill('Unknown');
    await box(other, 'shelfId').fill(IDS.shelfFiction);
    service.next('createBook', { kind: 'drop', when: 'after' });
    await button(other, 'Send').click();
    await expect(other.getByText('The change may have been made')).toBeVisible();
    for (const one of [page, other]) {
      await button(one, 'Sign out').click();
      await expect(dialog(one)).toBeVisible();
      await button(one, 'Stay signed in').click();
    }
    await button(page, 'Sign out').click();
    await dialog(page).getByRole('button', { name: 'Sign out' }).click();
    await expect(signedOut(page)).toBeVisible();
    await expect(signedOut(other)).toBeVisible();
    await expectNothingOfTheServiceButItsAddress(other);
  });

  test('asks first while the tab of an unknown outcome is at the issuer, whose form is then gone', async ({ page, context, service, issuer }) => {
    await page.clock.install();
    await signIn(page, at('mutations/updateBook', `&record=${IDS.bookFull}`));
    const other = await newTab(context, '/admin/');
    await expect(heading(other, 'library')).toBeVisible();
    await box(page, 'title').fill('Away with this');
    await passAMinute(page);
    issuer.endRefreshTokens();
    issuer.forgetSessions();
    service.next('updateBook', { kind: 'drop' });
    refuseNext(service, 'updateBook');
    await button(page, 'Send').click();
    await signInAgain(page).click();
    await expect(atIssuer(page)).toBeVisible();
    await button(other, 'Sign out').click();
    await expect(dialog(other)).toBeVisible();
    await dialog(other).getByRole('button', { name: 'Sign out' }).click();
    await expect(signedOut(other)).toBeVisible();
    await atIssuer(page).click();
    await expect(signedOut(page)).toBeVisible();
    await signInButton(page).click();
    await expect(atIssuer(page).or(button(page, 'Sign out'))).toBeVisible();
    if (await atIssuer(page).isVisible()) await atIssuer(page).click();
    await expect(button(page, 'Sign out')).toBeVisible();
    await expect(notSent(page)).toHaveCount(0);
    await page.goto(at('mutations/updateBook', `&record=${IDS.bookFull}`));
    await expect(box(page, 'title')).toHaveValue('A Wizard of Earthsea');
  });

  test('doesn’t ask when nothing is unsettled', async ({ page }) => {
    await signIn(page, at('mutations/createBook'));
    await box(page, 'title').fill('Never sent');
    await signOut(page);
  });

  test('with a pasted token and no issuer, every tab is signed out', async ({ page, service }) => {
    Object.assign(service.signIn, { app: false, tokenByHand: true });
    await page.goto(at('queries/shelves'));
    await page.getByLabel('Token', { exact: true }).fill(await service.tokenFor('librarian'));
    await button(page, 'Use this token').click();
    await expect(answer(page)).toContainText('Fiction');
    await signOut(page);
    await expect(ended(page)).toHaveCount(0);
    await expectNothingOfTheServiceButItsAddress(page);
    await expect(page.getByLabel('Token', { exact: true })).toHaveValue('');
  });
});

/** The address keeps its tenant and record, which leaves-nothing-behind lets through. It isn't on the screen. */
async function expectNothingOfTheServiceButItsAddress(page: Page): Promise<void> {
  await expectNothingOfTheService(page, IDS.bookFull);
}
