/** `screens.sign-in`, and the rules on when the page signs in by itself. */
import { TENANTS } from '../fake/users.ts';
import {
  answer, at, atIssuer, button, ended, expect, expectNothingOfTheService, failed, heading, mayStillKnow, newTab, endSignInAt,
  readable, refused, refuseNext, signedOut, signInAgain, signIn, signInButton, test, tripsToSignIn,
} from './sign-in-support.ts';

const tokenBox = (page: import('@playwright/test').Page) => page.getByLabel('Token', { exact: true });
const useToken = (page: import('@playwright/test').Page) => button(page, 'Use this token');

test.describe('everywhere.signed-in-only', () => {
  for (const address of ['/admin', '/admin/', at('queries/shelves'), at('mutations/updateBook'), '/admin/no/such/place']) {
    test(`${address} shows nothing about the service`, async ({ page, issuer, service }) => {
      issuer.knobs.authorizeError = 'access_denied';
      await page.goto(address);
      await expect(failed(page)).toBeVisible();
      await expect(heading(page, 'Sign in')).toBeVisible();
      await expectNothingOfTheService(page);
      expect(service.requests.filter(({ path }) => path.includes('description.json') || path === '/graphql')).toEqual([]);
    });
  }
});

test.describe('everywhere.signs-in-by-itself', () => {
  test('goes to the issuer without asking, which asks someone it doesn’t know', async ({ page }) => {
    await page.goto(at('queries/shelves'));
    await expect(atIssuer(page)).toBeVisible();
  });

  test('is back at that address without doing anything, and going back leads to the screen before', async ({ page, issuer }) => {
    await signIn(page, at('queries/shelves'));
    await page.goto('about:blank');
    await page.goto(at('queries/books'));
    await expect(heading(page, 'books')).toBeVisible();
    await page.goto(at('queries/shelves'));
    await expect(heading(page, 'shelves')).toBeVisible();
    await page.reload();
    await expect(heading(page, 'shelves')).toBeVisible();
    await expect(page).toHaveURL(at('queries/shelves'));
    expect(tripsToSignIn(issuer)).toHaveLength(4);
    await page.goBack();
    await expect(heading(page, 'books')).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL('about:blank');
  });

  test('each tab signs in for itself', async ({ page, context, issuer }) => {
    await signIn(page);
    const others = await Promise.all(['queries/shelves', 'queries/books', 'mutations/createBook'].map((one) => newTab(context, at(one))));
    for (const [index, name] of ['shelves', 'books', 'createBook'].entries()) await expect(heading(others[index]!, name)).toBeVisible();
    expect(tripsToSignIn(issuer)).toHaveLength(4);
  });

  test('not after a sign-in in this tab that failed, through reloads, until asked', async ({ page, context, issuer }) => {
    issuer.knobs.authorizeError = 'access_denied';
    await page.goto(at('queries/shelves'));
    await expect(failed(page)).toBeVisible();
    issuer.knobs.authorizeError = null;
    await page.reload();
    await expect(failed(page)).toBeVisible();
    await page.goto(at('queries/books'));
    await expect(failed(page)).toBeVisible();
    expect(tripsToSignIn(issuer)).toHaveLength(1);
    // Only in this tab.
    await expect(atIssuer(await newTab(context, '/admin/'))).toBeVisible();
    await signInButton(page).click();
    await atIssuer(page).click();
    await expect(heading(page, 'books')).toBeVisible();
    await page.reload();
    await expect(heading(page, 'books')).toBeVisible();
  });

  test('not after a token refused within a minute, through reloads, until asked', async ({ page, issuer, service }) => {
    refuseNext(service, 'description.json', 'Not this one.');
    await page.goto(at('queries/shelves'));
    await atIssuer(page).click();
    await expect(refused(page)).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('Not this one.');
    await page.reload();
    await expect(refused(page)).toBeVisible();
    expect(tripsToSignIn(issuer)).toHaveLength(1);
    await signInButton(page).click();
    // The issuer is asked to have them sign in afresh.
    await atIssuer(page).click();
    await expect(heading(page, 'shelves')).toBeVisible();
  });

  test('not when a sign-in that was in use ends, until asked', async ({ page, issuer, service }) => {
    await page.clock.install();
    await signIn(page, at('queries/shelves'));
    await expect(answer(page)).toContainText('Fiction');
    await endSignInAt(page, service, issuer, 'shelves');
    await button(page, 'Run').click();
    await expect(signInAgain(page)).toBeVisible();
    await page.waitForTimeout(300);
    expect(tripsToSignIn(issuer)).toHaveLength(1);
    await signInAgain(page).click();
    await expect(answer(page)).toContainText('Fiction');
    expect(tripsToSignIn(issuer)).toHaveLength(2);
  });

  test('not where a token may be pasted in', async ({ page, issuer, service }) => {
    service.signIn.tokenByHand = true;
    await page.goto('/admin/');
    await expect(heading(page, 'Sign in')).toBeVisible();
    await page.reload();
    await expect(signInButton(page)).toBeVisible();
    expect(issuer.requests).toEqual([]);
  });
});

test.describe('screens.sign-in.shows.ways-in', () => {
  test('the issuer only', async ({ page, issuer }) => {
    issuer.knobs.authorizeError = 'access_denied';
    await page.goto('/admin/');
    await expect(signInButton(page)).toBeVisible();
    await expect(tokenBox(page)).toHaveCount(0);
  });
  test('a token only', async ({ page, service }) => {
    Object.assign(service.signIn, { app: false, tokenByHand: true });
    await page.goto('/admin/');
    await expect(tokenBox(page)).toBeVisible();
    await expect(signInButton(page)).toHaveCount(0);
  });
  test('both', async ({ page, service }) => {
    service.signIn.tokenByHand = true;
    await page.goto('/admin/');
    await expect(tokenBox(page)).toBeVisible();
    await expect(signInButton(page)).toBeVisible();
  });
});

test.describe('screens.sign-in.states', () => {
  test('loading, until how to sign in has arrived', async ({ page, service }) => {
    const details = service.next('sign-in.json', { kind: 'hold' });
    await page.goto('/admin/');
    await expect(page.getByRole('status')).toHaveText('Loading…');
    details.release();
    await expect(atIssuer(page)).toBeVisible();
  });

  for (const behaviour of [{ kind: 'drop' }, { kind: 'error', code: 'INTERNAL_SERVER_ERROR' }, { kind: 'answer', as: 'html' }, { kind: 'answer', as: 'json' }] as const) {
    test(`error, and trying again: ${JSON.stringify(behaviour)}`, async ({ page, service }) => {
      service.next('sign-in.json', behaviour);
      service.next('sign-in.json', behaviour);
      await page.goto(at('queries/shelves'));
      await expect(page.getByRole('alert')).toContainText('couldn’t be loaded');
      await button(page, 'Try again').click();
      await expect(page.getByRole('alert')).toContainText('couldn’t be loaded');
      await button(page, 'Try again').click();
      await atIssuer(page).click();
      await expect(heading(page, 'shelves')).toBeVisible();
    });
  }

  test('leaving: being signed in, on the way there and just back', async ({ page, issuer }) => {
    const atTheIssuer = (url: URL) => url.origin === issuer.origin;
    // An answer without a page leaves the tab where it is. Playwright reads nothing of one that is held on its way.
    await page.route(atTheIssuer, (route) => route.fulfill({ status: 204 }));
    await page.goto('/admin/');
    await expect(page.getByRole('status')).toHaveText('Signing you in…');
    await page.unroute(atTheIssuer);
    await page.goto('/admin/');
    await expect(atIssuer(page)).toBeVisible();
    // Once back, what the page itself asks of the issuer is slow.
    const slow = Promise.withResolvers<void>();
    await page.route(atTheIssuer, async (route) => {
      if (route.request().resourceType() !== 'document') await slow.promise;
      await route.continue();
    });
    await atIssuer(page).click();
    await expect(page.getByRole('status')).toHaveText('Signing you in…');
    expect(new URL(page.url()).search).toBe('');
    slow.resolve();
    await expect(heading(page, 'library')).toBeVisible();
  });

  test('ended: where the page doesn’t sign in by itself', async ({ page, service, issuer }) => {
    service.signIn.tokenByHand = true;
    await page.clock.install();
    await page.goto(at('queries/shelves'));
    await signInButton(page).click();
    await atIssuer(page).click();
    await expect(answer(page)).toContainText('Fiction');
    await endSignInAt(page, service, issuer, 'shelves');
    await button(page, 'Run').click();
    await signInAgain(page).click();
    await expect(ended(page)).toBeVisible();
    await expect(tokenBox(page)).toBeVisible();
    await expectNothingOfTheService(page);
    await signInButton(page).click();
    await expect(answer(page)).toContainText('Fiction');
  });

  test('failed: the issuer’s error, in none of its words', async ({ page, issuer }) => {
    issuer.knobs.authorizeError = 'access_denied';
    await page.goto('/admin/');
    await expect(failed(page)).toBeVisible();
    const text = await readable(page);
    for (const word of ['access_denied', 'says no', 'The issuer']) expect(text).not.toContain(word);
    await expect(signInButton(page)).toBeVisible();
    expect(new URL(page.url()).search).toBe('');
  });

  for (const how of ['fail', 'html', 'drop'] as const) {
    test(`failed: the token couldn’t be fetched (${how})`, async ({ page, issuer }) => {
      issuer.knobs.token = how;
      await page.goto(at('queries/shelves'));
      await atIssuer(page).click();
      await expect(failed(page)).toBeVisible();
      expect(await readable(page)).not.toContain('invalid_grant');
      issuer.knobs.token = 'ok';
      await signInButton(page).click();
      // The issuer is asked to have them sign in afresh.
      await atIssuer(page).click();
      await expect(heading(page, 'shelves')).toBeVisible();
    });
  }
});

test.describe('screens.sign-in.actions.sign-in', () => {
  test('they are back at the address they were at', async ({ page }) => {
    await signIn(page, at('queries/books', '', TENANTS.annex));
    await expect(page).toHaveURL(at('queries/books', '', TENANTS.annex));
    await expect(answer(page)).toContainText('Only in the annex');
  });

  test('with several tenants and no default they choose one first', async ({ page }) => {
    await page.goto('/admin/queries/shelves');
    await atIssuer(page, 'roamer').click();
    await expect(heading(page, 'Choose a tenant')).toBeVisible();
    await button(page, TENANTS.annex).click();
    await expect(heading(page, 'shelves')).toBeVisible();
    await expect(page).toHaveURL(at('queries/shelves', '', TENANTS.annex));
  });
});

test.describe('screens.sign-in.actions.paste-token', () => {
  test.use({ serviceOptions: { tokenByHand: true, app: false } });

  test('works as signing in does, and a reload forgets it', async ({ page, service }) => {
    await page.goto(at('queries/shelves'));
    await tokenBox(page).fill(`  ${await service.tokenFor('librarian')}\n`);
    await useToken(page).click();
    await expect(answer(page)).toContainText('Fiction');
    await page.reload();
    await expect(tokenBox(page)).toHaveValue('');
    await expect(ended(page)).toHaveCount(0);
    await expect(signedOut(page)).toHaveCount(0);
  });

  test('with several tenants and no default they choose one first', async ({ page, service }) => {
    await page.goto('/admin/');
    await tokenBox(page).fill(await service.tokenFor('roamer'));
    await useToken(page).click();
    await expect(heading(page, 'Choose a tenant')).toBeVisible();
  });

  test('UNAUTHENTICATED: refused, with the service’s message, and the box is empty', async ({ page, service }) => {
    await page.goto('/admin/');
    await tokenBox(page).fill(await service.tokenFor('librarian', { exp: 1 }));
    await useToken(page).click();
    await expect(refused(page)).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('A valid bearer token is required.');
    await expect(tokenBox(page)).toHaveValue('');
    await expect(button(page, 'Try the same token again')).toHaveCount(0);
  });

  for (const behaviour of [{ kind: 'drop' }, { kind: 'error', code: 'INTERNAL_SERVER_ERROR' }, { kind: 'answer', as: 'html' }, { kind: 'answer', as: 'text' }] as const) {
    test(`otherwise: couldn’t be checked, and again with the same one: ${JSON.stringify(behaviour)}`, async ({ page, service }) => {
      const token = await service.tokenFor('librarian');
      await page.goto('/admin/');
      await tokenBox(page).fill(token);
      service.next('description.json', behaviour);
      await useToken(page).click();
      await expect(page.getByText('The service couldn’t check the token.')).toBeVisible();
      expect(await readable(page)).not.toContain(token);
      await button(page, 'Try the same token again').click();
      await expect(heading(page, 'library')).toBeVisible();
    });
  }

  test('a refusal is as description-refused says', async ({ page, service }) => {
    await page.goto(at('queries/shelves'));
    await tokenBox(page).fill(await service.tokenFor('outsider'));
    await useToken(page).click();
    await expect(page.getByText('You belong to no tenant of this service.')).toBeVisible();
    await expect(button(page, 'Sign out')).toBeVisible();
  });

  test('what cannot be a token is refused and sent nowhere', async ({ page, service }) => {
    await page.goto('/admin/');
    await tokenBox(page).fill('Bearer “quoted” ünfit');
    await useToken(page).click();
    await expect(refused(page)).toBeVisible();
    await expect(tokenBox(page)).toHaveValue('');
    expect(service.requests.filter(({ path }) => path.includes('description.json'))).toEqual([]);
  });

  test('screens.sign-in.states.token-refused: a pasted token the service refuses later', async ({ page, service }) => {
    await page.goto(at('queries/shelves'));
    await tokenBox(page).fill(await service.tokenFor('librarian'));
    await useToken(page).click();
    await expect(answer(page)).toContainText('Fiction');
    refuseNext(service, 'shelves');
    await button(page, 'Run').click();
    await signInAgain(page).click();
    await expect(ended(page)).toBeVisible();
    await expect(tokenBox(page)).toHaveValue('');
    await expectNothingOfTheService(page);
  });
});

test('screens.sign-in.states.signed-out: says that the issuer may still know them only when it may', async ({ page, context, issuer }) => {
  await signIn(page);
  const other = await newTab(context, '/admin/');
  await expect(heading(other, 'library')).toBeVisible();
  await button(page, 'Sign out').click();
  await expect(signedOut(page)).toBeVisible();
  await expect(mayStillKnow(page)).toHaveCount(0);
  await expect(signedOut(other)).toBeVisible();
  await expect(mayStillKnow(other)).toBeVisible();
  await page.reload();
  await expect(signedOut(page)).toBeVisible();
  await expect(mayStillKnow(page)).toHaveCount(0);
  await expect(signInButton(page)).toBeVisible();
  expect(tripsToSignIn(issuer)).toHaveLength(2);
});
