/**
 * What is on the wire between the page and the issuer, as `SignInDetails`
 * has it: the discovery document, PKCE, and what each trip carries.
 * Everything here goes with a change of who does that part; the other
 * sign-in tests stay.
 */
import { createHash } from 'node:crypto';
import type { IssuerKnobs } from '../fake/issuer.ts';
import { AUDIENCE, CLIENT_ID, READ_SCOPE, WRITE_SCOPE } from '../fake/users.ts';
import { at, atIssuer, button, expect, failed, heading, mayStillKnow, signedOut, signIn, signInButton, test, tripsToSignIn } from './sign-in-support.ts';

const wrong: Record<string, Partial<IssuerKnobs>> = {
  'can’t be fetched': { discovery: 'fail' },
  'breaks off': { discovery: 'drop' },
  'isn’t JSON': { discovery: 'html' },
  'names another issuer': { discoveryIssuer: 'https://evil.example/' },
};
const wrongToSignIn: Record<string, Partial<IssuerKnobs>> = {
  ...wrong,
  'has its authorization endpoint elsewhere': { elsewhere: ['authorization'] },
  'has its token endpoint elsewhere': { elsewhere: ['token'] },
};

test.describe('screens.sign-in.states.failed: a discovery document that', () => {
  for (const [name, knobs] of Object.entries(wrongToSignIn)) {
    test(name, async ({ page, issuer }) => {
      const right = { ...issuer.knobs };
      Object.assign(issuer.knobs, knobs);
      await page.goto(at('queries/shelves'));
      await expect(failed(page)).toBeVisible();
      await expect(page.getByRole('alert')).not.toContainText('evil');
      expect(tripsToSignIn(issuer)).toEqual([]);
      await page.reload();
      await expect(failed(page)).toBeVisible();
      Object.assign(issuer.knobs, right);
      await signInButton(page).click();
      await atIssuer(page).click();
      await expect(heading(page, 'shelves')).toBeVisible();
    });
  }

  test('changed while they were away', async ({ page, issuer }) => {
    await page.goto('/admin/');
    await expect(atIssuer(page)).toBeVisible();
    issuer.knobs.elsewhere = ['token'];
    await atIssuer(page).click();
    await expect(failed(page)).toBeVisible();
    expect(issuer.requests.filter(({ path }) => path === '/token')).toEqual([]);
  });
});

test.describe('screens.start.actions.sign-out: a discovery document that', () => {
  const noWayOut: Record<string, Partial<IssuerKnobs>> = {
    ...wrongToSignIn,
    'has no end_session_endpoint': { endSession: 'none' },
    'has its end_session_endpoint elsewhere': { elsewhere: ['endSession'] },
  };
  for (const [name, knobs] of Object.entries(noWayOut)) {
    test(name, async ({ page, issuer }) => {
      await signIn(page);
      const right = { ...issuer.knobs };
      Object.assign(issuer.knobs, knobs);
      await button(page, 'Sign out').click();
      await expect(signedOut(page)).toBeVisible();
      await expect(mayStillKnow(page)).toBeVisible();
      await page.waitForTimeout(300);
      await expect(signedOut(page)).toBeVisible();
      expect(issuer.requests.filter(({ path }) => path.startsWith('/logout'))).toEqual([]);
      Object.assign(issuer.knobs, right);
      await signInButton(page).click();
      // The issuer still knows them, and is asked to have them sign in afresh.
      await expect(atIssuer(page)).toBeVisible();
      expect(tripsToSignIn(issuer).at(-1)!.get('prompt')).toBe('login');
    });
  }
});

test('contracts.admin-ui-surface: the trip to sign in, and the exchange', async ({ page, issuer, service }) => {
  await signIn(page, at('queries/shelves'));
  await page.reload();
  await expect(heading(page, 'shelves')).toBeVisible();
  const trips = tripsToSignIn(issuer).map((query) => Object.fromEntries(query));
  const exchanges = issuer.requests.filter(({ path }) => path === '/token').map(({ body }) => Object.fromEntries(new URLSearchParams(body)));
  expect(trips).toHaveLength(2);
  expect(exchanges).toHaveLength(2);
  for (const [index, trip] of trips.entries()) {
    const { state, code_challenge: challenge, ...rest } = trip;
    expect(rest).toEqual({
      response_type: 'code',
      client_id: CLIENT_ID,
      redirect_uri: `${service.origin}/admin/`,
      audience: AUDIENCE,
      scope: `${READ_SCOPE} ${WRITE_SCOPE}`,
      code_challenge_method: 'S256',
    });
    expect(state!.length).toBeGreaterThanOrEqual(22);
    const { code_verifier: verifier, code, ...exchange } = exchanges[index]!;
    expect(createHash('sha256').update(verifier!).digest('base64url')).toBe(challenge);
    expect(code).toBeTruthy();
    expect(exchange).toEqual({ grant_type: 'authorization_code', client_id: CLIENT_ID, redirect_uri: `${service.origin}/admin/` });
  }
  expect(trips[0]!['state']).not.toBe(trips[1]!['state']);
  expect(trips[0]!['code_challenge']).not.toBe(trips[1]!['code_challenge']);
});

test('screens.start.actions.sign-out: the client ID, the return address, a fresh state, and nothing else', async ({ page, issuer, service }) => {
  const states: string[] = [];
  for (let i = 0; i < 2; i++) {
    if (i === 0) await signIn(page);
    else {
      await signInButton(page).click();
      await atIssuer(page).click();
    }
    await button(page, 'Sign out').click();
    await expect(signedOut(page)).toBeVisible();
    await expect(mayStillKnow(page)).toHaveCount(0);
    const { state, ...rest } = Object.fromEntries(new URL(issuer.requests.filter(({ path }) => path.startsWith('/logout')).at(-1)!.path, issuer.origin).searchParams);
    expect(rest).toEqual({ client_id: CLIENT_ID, post_logout_redirect_uri: `${service.origin}/admin/` });
    states.push(state!);
  }
  expect(states[0]!.length).toBeGreaterThanOrEqual(22);
  expect(states[0]).not.toBe(states[1]);
  // The screen said so before the trip too, so this waits for the tab to be back.
  await expect(page).toHaveURL(`${service.origin}/admin/`);
  await expect(signedOut(page)).toBeVisible();
});
