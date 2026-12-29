/** What is on the wire between the page and the issuer, as `SignInDetails` has it, and what Auth0's library leaves behind. */
import { createHash } from 'node:crypto';
import type { IssuerKnobs } from '../fake/issuer.ts';
import { ADMIN_SCOPE, AUDIENCE, CLIENT_ID, READ_SCOPE, WRITE_SCOPE } from '../fake/users.ts';
import { at, atIssuer, button, expect, failed, heading, mayStillKnow, refused, refuseNext, signedOut, signIn, signInButton, storageOf, test, tripsToSignIn } from './sign-in-support.ts';

const badAnswers: Record<string, Partial<IssuerKnobs>> = {
  'an ID token of another issuer': { idToken: { iss: 'https://evil.example/' } },
  'an ID token of the issuer without its last /': { idToken: { iss: 'https://evil.example' } },
  'an ID token for another app': { idToken: { aud: 'another-app' } },
  'an ID token with another nonce': { idToken: { nonce: 'evil' } },
  'an ID token without a nonce': { idToken: { nonce: undefined } },
  'no ID token': { tokenAnswer: { id_token: undefined } },
  'a token that isn’t a bearer token': { tokenAnswer: { token_type: 'DPoP' } },
  'no access token': { tokenAnswer: { access_token: undefined } },
};

test.describe('screens.sign-in.states.failed: the issuer gives', () => {
  for (const [name, knobs] of Object.entries(badAnswers)) {
    test(name, async ({ page, issuer, service }) => {
      const right = { ...issuer.knobs };
      Object.assign(issuer.knobs, knobs);
      await page.goto(at('queries/shelves'));
      await atIssuer(page).click();
      await expect(failed(page)).toBeVisible();
      await expect(page.getByRole('alert')).not.toContainText('evil');
      expect(await storageOf(page)).not.toMatch(/a0\.spajs|is\.authenticated/);
      expect(service.requests.filter(({ headers }) => headers['authorization'] !== undefined)).toEqual([]);
      Object.assign(issuer.knobs, right);
      await signInButton(page).click();
      await atIssuer(page).click();
      await expect(heading(page, 'shelves')).toBeVisible();
    });
  }
});

test.describe('contracts.admin-ui-surface: an issuer that isn’t as required', () => {
  for (const change of [(issuer: string) => issuer.slice(0, -1), (issuer: string) => `${issuer}realm/`, () => 'http://issuer.example/']) {
    test(change('https://issuer/'), async ({ page, issuer, service }) => {
      await page.route(`${service.origin}/admin/sign-in.json`, async (route) => {
        const response = await route.fetch();
        const details = (await response.json()) as { app: { issuer: string } };
        details.app.issuer = change(details.app.issuer);
        await route.fulfill({ response, json: details });
      });
      await page.goto('/admin/');
      await expect(failed(page)).toBeVisible();
      expect(issuer.requests).toEqual([]);
    });
  }
});

test('contracts.admin-ui-surface: the trip to sign in, and the exchange', async ({ page, issuer, service }) => {
  await signIn(page, at('queries/shelves'));
  await page.reload();
  await expect(heading(page, 'shelves')).toBeVisible();
  const trips = tripsToSignIn(issuer).map((query) => Object.fromEntries(query));
  const exchanges = issuer.requests.filter(({ method, path }) => method === 'POST' && path === '/oauth/token').map(({ body }) => Object.fromEntries(new URLSearchParams(body)));
  expect(trips).toHaveLength(2);
  expect(exchanges).toHaveLength(2);
  for (const [index, trip] of trips.entries()) {
    const { state, nonce, code_challenge: challenge, scope, auth0Client: library, ...rest } = trip;
    expect(rest).toEqual({
      response_type: 'code',
      response_mode: 'query',
      client_id: CLIENT_ID,
      redirect_uri: `${service.origin}/admin/`,
      audience: AUDIENCE,
      code_challenge_method: 'S256',
    });
    expect(scope!.split(' ').sort()).toEqual([READ_SCOPE, WRITE_SCOPE, ADMIN_SCOPE, 'openid'].sort());
    expect(Object.keys(JSON.parse(atob(library!)) as object).sort()).toEqual(['name', 'version']);
    expect(state!.length).toBeGreaterThanOrEqual(22);
    expect(nonce!.length).toBeGreaterThanOrEqual(22);
    const { code_verifier: verifier, code, ...exchange } = exchanges[index]!;
    expect(createHash('sha256').update(verifier!).digest('base64url')).toBe(challenge);
    expect(code).toBeTruthy();
    expect(exchange).toEqual({ grant_type: 'authorization_code', client_id: CLIENT_ID, redirect_uri: `${service.origin}/admin/` });
  }
  for (const name of ['state', 'nonce', 'code_challenge']) expect(trips[0]![name]).not.toBe(trips[1]![name]);
  // Only at these addresses, and never in a frame.
  const paths = new Set(issuer.requests.map(({ path }) => path.split('?')[0]).filter((path) => path !== '/favicon.ico'));
  expect([...paths].sort()).toEqual(['/authorize', '/login', '/oauth/token']);
  await expect(page.locator('iframe')).toHaveCount(0);
});

test('everywhere.token-in-memory-only: Auth0’s library leaves nothing once they are signed in', async ({ page, service }) => {
  await signIn(page, at('queries/shelves'));
  const cookies = (await page.context().cookies()).filter(({ name }) => !name.startsWith('fake_issuer_'));
  expect(cookies).toEqual([]);
  expect(await storageOf(page)).not.toMatch(/a0\.spajs|auth0\./);
  expect(new URL(page.url()).origin).toBe(service.origin);
});

test('screens.start.actions.sign-out: the client ID, the return address with a fresh state, the library, and nothing else', async ({ page, issuer, service }) => {
  const states: string[] = [];
  for (let i = 0; i < 2; i++) {
    if (i === 0) await signIn(page);
    else {
      await signInButton(page).click();
      await atIssuer(page).click();
    }
    await button(page, 'Sign out').click();
    await expect.poll(() => issuer.requests.filter(({ path }) => path.startsWith('/v2/logout')).length).toBe(i + 1);
    await expect(signedOut(page)).toBeVisible();
    await expect(mayStillKnow(page)).toHaveCount(0);
    const { returnTo, auth0Client: library, ...rest } = Object.fromEntries(new URL(issuer.requests.filter(({ path }) => path.startsWith('/v2/logout')).at(-1)!.path, issuer.origin).searchParams);
    expect(rest).toEqual({ client_id: CLIENT_ID });
    expect(Object.keys(JSON.parse(atob(library!)) as object).sort()).toEqual(['name', 'version']);
    const back = new URL(returnTo!);
    expect(back.origin + back.pathname).toBe(`${service.origin}/admin/`);
    expect([...back.searchParams.keys()]).toEqual(['state']);
    states.push(back.searchParams.get('state')!);
    await expect(page).toHaveURL(`${service.origin}/admin/`);
  }
  expect(states[0]!.length).toBeGreaterThanOrEqual(22);
  expect(states[0]).not.toBe(states[1]);
});

test.describe('screens.sign-in.actions.sign-in: they are asked afresh', () => {
  test('after the issuer turned them away, until a token is accepted', async ({ page, issuer }) => {
    // The issuer knows the wrong account.
    await signIn(page, '/admin/', 'reader');
    issuer.knobs.authorizeError = 'access_denied';
    await page.reload();
    await expect(failed(page)).toBeVisible();
    issuer.knobs.authorizeError = null;
    await page.reload();
    await signInButton(page).click();
    // It would have used the same account again; now they can choose.
    await atIssuer(page, 'librarian').click();
    await expect(button(page, 'Sign out')).toBeVisible();
    expect(tripsToSignIn(issuer).map((query) => query.get('prompt'))).toEqual([null, null, 'login']);
    await page.reload();
    await expect(button(page, 'Sign out')).toBeVisible();
    expect(tripsToSignIn(issuer).at(-1)!.has('prompt')).toBe(false);
  });

  test('after the service refused a token the issuer had just given', async ({ page, issuer, service }) => {
    refuseNext(service, 'shelves');
    await page.goto(at('queries/shelves'));
    await atIssuer(page).click();
    await expect(refused(page)).toBeVisible();
    await signInButton(page).click();
    await expect(atIssuer(page)).toBeVisible();
    expect(tripsToSignIn(issuer).at(-1)!.get('prompt')).toBe('login');
  });
});
