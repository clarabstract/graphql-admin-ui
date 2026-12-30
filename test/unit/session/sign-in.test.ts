import assert from 'node:assert/strict';
import { test } from 'node:test';
import { safeReturnAddress } from '../../../src/session/address.ts';
import { originToSignInAt } from '../../../src/session/sign-in-details.ts';
import {
  headerIn,
  ISSUER,
  ORIGIN,
  TENANT,
  Tab,
  World,
  json,
  refuseToken,
  settle,
  signedInTab,
} from './fake-browser.ts';

const AT = `/admin/queries/items?tenant=${TENANT}&record=${TENANT}`;
const HOUR = 3_600_000;

test('opening an address goes to the issuer without asking', async () => {
  const world = new World();
  const tab = await new Tab(world).open(AT);
  const url = new URL(tab.wentTo ?? '');
  assert.equal(url.origin + url.pathname, `${ISSUER}authorize`);
  assert.equal(url.searchParams.get('prompt'), null);
  assert.ok(!decodeURIComponent(url.href).includes(TENANT));
  assert.ok(!decodeURIComponent(url.href).includes('items'));
});

test('they are back at that address, and the answer is gone first', async () => {
  const world = new World();
  const tab = await new Tab(world).open(AT);
  await tab.throughIssuer();
  assert.equal(tab.view.is, 'signed-in');
  // First cleaned, then back, both before any request.
  assert.deepEqual(tab.addresses.slice(1), ['/admin/', AT]);
  assert.equal(tab.own.size, 0);
});

test('the token is in no storage, view, address or serialised session', async () => {
  const world = new World();
  const tab = await signedInTab(world, AT);
  const token = (await headerIn(tab)).replace('Bearer ', '');
  const [refreshToken = ''] = world.live;
  assert.ok(token.length > 20 && refreshToken !== '');
  const seen =
    world.stored() +
    JSON.stringify([tab.view, tab.session, tab.addresses, tab.wentTo]);
  assert.ok(!seen.includes(token));
  assert.ok(!seen.includes(refreshToken));
});

test('the token is given for this origin only, and only to its own sign-in', async () => {
  const world = new World();
  const tab = await signedInTab(world);
  const { session, sessionId } = tab;
  const given = await session.authorizationFor(sessionId, '/graphql');
  assert.equal(given.is, 'given');
  assert.deepEqual(
    await session.authorizationFor(sessionId, `${ORIGIN}/graphql`),
    given,
  );
  const ended = { is: 'ended' };
  for (const url of [
    'https://evil.example/graphql',
    '//evil.example/graphql',
    '\\\\evil.example/graphql',
    `${ORIGIN}.evil.example/`,
    `${ORIGIN}@evil.example/`,
    'http://service.example/graphql',
    'https://service.example:444/graphql',
    'data:text/plain,x',
    'http://[',
  ]) {
    const other = await session.authorizationFor(sessionId, url);
    assert.deepEqual(other, ended, url);
  }
  assert.deepEqual(
    await session.authorizationFor('another', '/graphql'),
    ended,
  );
});

test('an answer nobody asked for is dropped and never described', async () => {
  for (const injected of [
    '/admin/?code=evil&state=evil',
    '/admin/?error=access_denied&error_description=Call+555-1234',
    '/admin/?state=evil',
  ]) {
    const world = new World();
    const tab = await new Tab(world).open(injected);
    assert.deepEqual(tab.addresses.slice(1), ['/admin/']);
    assert.ok(!world.requests.some(({ url }) => url.endsWith('/oauth/token')));
    assert.ok(!tab.views.includes('sign-in'));
    assert.ok(tab.wentTo?.startsWith(`${ISSUER}authorize`));
    assert.ok(!world.stored().includes('evil'));
  }
});

test('an injected code with another state uses the pending sign-in up', async () => {
  const world = new World();
  const tab = await new Tab(world).open(AT);
  const mine = world.authorize(tab.wentTo ?? '');
  const own = new Map(tab.own);
  await tab.open('/admin/?code=evil&state=evil');
  assert.notDeepEqual(tab.own, own);
  // The real answer now comes too late.
  await tab.open(mine);
  assert.ok(!world.requests.some(({ url }) => url.endsWith('/oauth/token')));
});

test('a state given twice is not the state', async () => {
  const world = new World();
  const tab = await new Tab(world).open(AT);
  const back = world.authorize(tab.wentTo ?? '');
  await tab.open(`${back}&state=evil`);
  assert.ok(!world.requests.some(({ url }) => url.endsWith('/oauth/token')));
});

test('an answer that names another issuer fails', async () => {
  const world = new World();
  const tab = await new Tab(world).open(AT);
  const back = world.authorize(tab.wentTo ?? '');
  await tab.open(`${back}&iss=https%3A%2F%2Fevil.example%2F`);
  assert.equal(tab.view.is === 'sign-in' && tab.view.why, 'failed');
  assert.ok(!world.requests.some(({ url }) => url.endsWith('/oauth/token')));
});

test('an answer is used once: a reload of it signs nobody in', async () => {
  const world = new World();
  const tab = await new Tab(world).open(AT);
  const back = world.authorize(tab.wentTo ?? '');
  await tab.open(back);
  assert.equal(tab.view.is, 'signed-in');
  await tab.open(back);
  assert.notEqual(tab.view.is, 'signed-in');
});

test('another tab cannot use the answer', async () => {
  const world = new World();
  const tab = await new Tab(world).open(AT);
  const other = await new Tab(world).open(world.authorize(tab.wentTo ?? ''));
  assert.notEqual(other.view.is, 'signed-in');
});

test('the return address is a path under /admin/ on this origin', () => {
  assert.equal(safeReturnAddress(AT, ORIGIN), AT);
  assert.equal(safeReturnAddress('/admin?tenant=1', ORIGIN), '/admin/?tenant=1');
  for (const bad of [
    'https://evil.example/admin/',
    '//evil.example/admin/',
    '\\\\evil.example/admin/',
    '/\\evil.example/admin/',
    '/\t/evil.example/admin/',
    'javascript:alert(1)//admin/',
    '/administrator',
    '/admin/../graphql',
    '/admin/%2e%2e/graphql',
    '/graphql',
    'http://service.example/admin/',
    '',
    null,
    7,
  ]) {
    assert.equal(safeReturnAddress(bad, ORIGIN), '/admin/', String(bad));
  }
});

test('a tampered return address in storage is not followed', async () => {
  const world = new World();
  const tab = await new Tab(world).open(AT);
  const back = world.authorize(tab.wentTo ?? '');
  for (const [key, value] of tab.own) {
    const trip = JSON.parse(value) as object;
    tab.own.set(
      key,
      JSON.stringify({ ...trip, returnTo: 'https://evil.example/admin/' }),
    );
  }
  await tab.open(back);
  assert.equal(tab.address, '/admin/');
});

test('an issuer the page can sign in at is one origin, written with its /', () => {
  for (const [issuer, origin] of [
    ['https://tenant.eu.auth0.com/', 'https://tenant.eu.auth0.com'],
    ['http://127.0.0.1:9411/', 'http://127.0.0.1:9411'],
    ['http://localhost:9411/', 'http://localhost:9411'],
    ['http://issuer.example/', null],
    ['https://issuer.example', null],
    ['https://issuer.example/realm/', null],
    ['https://ISSUER.example/', null],
    ['https://user@issuer.example/', null],
    ['https://issuer.example/?x', null],
    ['javascript:alert(1)//', null],
    ['', null],
  ] as const) {
    assert.equal(originToSignInAt(issuer), origin, issuer);
  }
});

test('an issuer that is not as required ends in failed', async () => {
  const world = new World();
  const { app } = world.details as { app: object };
  world.details = {
    app: { ...app, issuer: 'https://issuer.example/realm/' },
    tokenByHand: false,
  };
  const tab = await new Tab(world).open(AT);
  assert.equal(tab.wentTo, null);
  assert.equal(tab.view.is === 'sign-in' && tab.view.why, 'failed');
});

test('after a failed sign-in it waits to be asked, through reloads', async () => {
  const world = new World();
  const tab = await new Tab(world).open(AT);
  const state = new URL(tab.wentTo ?? '').searchParams.get('state');
  await tab.open(
    `/admin/?error=server_error&error_description=words&state=${state}`,
  );
  assert.equal(tab.address, AT);
  assert.deepEqual(tab.view, {
    is: 'sign-in',
    why: 'failed',
    ways: { issuer: true, pasteToken: false },
  });
  await tab.open(AT);
  assert.equal(tab.view.is === 'sign-in' && tab.view.why, 'failed');
  assert.equal(tab.wentTo, null);
  assert.ok(!world.stored().includes('words'));
  // Only this tab: another one goes by itself.
  const other = await new Tab(world).open(AT);
  assert.ok(other.wentTo);
  tab.session.signIn();
  await settle();
  await tab.throughIssuer();
  assert.equal(tab.view.is, 'signed-in');
  assert.equal(tab.address, AT);
});

test('a token refused at once ends the sign-in, through reloads', async () => {
  const world = new World();
  const tab = await new Tab(world).open(AT);
  await tab.throughIssuer();
  await world.pass(59_000);
  assert.equal(await refuseToken(tab, 'Not yours.'), 'ended');
  assert.equal(world.renewals(), 0);
  assert.equal(world.live.size, 0);
  assert.deepEqual(tab.view, {
    is: 'sign-in',
    why: 'token-refused',
    message: 'Not yours.',
    ways: { issuer: true, pasteToken: false },
  });
  assert.ok(!world.stored().includes('Not yours.'));
  await tab.open(AT);
  assert.equal(tab.wentTo, null);
  assert.equal(tab.view.is === 'sign-in' && tab.view.why, 'token-refused');
});

test('refused at once after it was accepted, the screen stays', async () => {
  const world = new World();
  const tab = await signedInTab(world, AT);
  assert.equal(await refuseToken(tab), 'ended');
  const { view } = tab;
  assert.ok(view.is === 'signed-in' && view.hasEnded);
  assert.ok(view.sending.aborted && !view.signal.aborted);
  await tab.open(AT);
  assert.equal(tab.wentTo, null);
  assert.equal(tab.view.is === 'sign-in' && tab.view.why, 'ended');
  tab.session.signIn();
  await settle();
  assert.equal(promptOf(tab), 'login');
});

test('a clock set back or forward does not make a refusal loop', async () => {
  for (const wallMs of [-HOUR, 1000]) {
    const world = new World();
    const tab = await signedInTab(world, AT);
    await world.pass(1000, wallMs);
    assert.equal(await refuseToken(tab), 'ended');
    assert.equal(world.renewals(), 0);
  }
});

test('an ended sign-in never goes to the issuer by itself', async () => {
  const world = new World();
  world.givesRefreshToken = false;
  const tab = await signedInTab(world, AT);
  await world.pass(HOUR);
  assert.equal(await headerIn(tab), 'ended', 'it has run out');
  await settle();
  assert.equal(tab.wentTo, null);
  tab.session.signInAgain({ sessionId: tab.sessionId, handOver: null });
  const { view } = tab;
  assert.equal(view.is, 'signing-in');
  await settle();
  assert.equal(promptOf(tab), null);
});

test('with nothing on the screen to keep, the sign-in screen shows', async () => {
  const world = new World();
  world.givesRefreshToken = false;
  const tab = await signedInTab(world, AT);
  tab.session.leaveEnded(tab.sessionId);
  assert.ok(tab.sessionId, 'not while it holds');
  await world.pass(HOUR);
  await headerIn(tab);
  tab.session.leaveEnded(tab.sessionId);
  assert.equal(tab.view.is === 'sign-in' && tab.view.why, 'ended');
});

test('a late refusal of an earlier sign-in ends nothing', async () => {
  const world = new World();
  const tab = await signedInTab(world, AT);
  await tab.session.serviceRefusedToken({
    sessionId: 'an-earlier-one',
    header: await headerIn(tab),
    message: null,
    isLast: false,
  });
  assert.ok(tab.view.is === 'signed-in' && !tab.view.hasEnded);
});

test('sign-in details that cannot be had can be fetched again', async () => {
  const world = new World();
  const address = `${ORIGIN}/admin/sign-in.json`;
  const good = world.routes.get(address);
  const tab = new Tab(world);
  for (const bad of [
    () => new Response('<html>'),
    () => json({}, 500),
    () => json({ app: {}, tokenByHand: false }),
    () => json([]),
  ]) {
    world.routes.set(address, bad);
    await tab.open(AT);
    assert.equal(tab.view.is, 'details-failed');
  }
  if (good) world.routes.set(address, good);
  tab.session.retryDetails();
  await settle();
  assert.ok(tab.wentTo);
});

test('a code is not lost when the details fail on the way back', async () => {
  const world = new World();
  const address = `${ORIGIN}/admin/sign-in.json`;
  const good = world.routes.get(address);
  const tab = await new Tab(world).open(AT);
  world.routes.delete(address);
  await tab.throughIssuer();
  assert.equal(tab.view.is, 'details-failed');
  if (good) world.routes.set(address, good);
  tab.session.retryDetails();
  await settle();
  assert.equal(tab.view.is, 'signed-in');
});

test('an issuer answer without a usable bearer token fails', async () => {
  const world = new World();
  for (const answer of [
    { access_token: 'a b' },
    { access_token: 'a\nb' },
    { access_token: 7 },
    {},
  ]) {
    world.routes.set(`${ISSUER}oauth/token`, () => json(answer));
    const tab = await new Tab(world).open(AT);
    await tab.throughIssuer();
    assert.equal(tab.view.is === 'sign-in' && tab.view.why, 'failed');
  }
});

test('with a token by hand it never goes to the issuer by itself', async () => {
  const world = new World();
  world.details = { ...(world.details as object), tokenByHand: true };
  const tab = await new Tab(world).open(AT);
  assert.deepEqual(tab.view, {
    is: 'sign-in',
    why: 'opened',
    ways: { issuer: true, pasteToken: true },
  });
  assert.equal(tab.wentTo, null);
});

test('a pasted token is not taken where the service does not say so', async () => {
  const world = new World();
  const tab = await signedInTab(world);
  tab.session.signOut();
  await settle();
  const before = world.requests.length;
  tab.session.usePastedToken('abc');
  assert.equal(world.requests.length, before);
  assert.equal(tab.view.is, 'sign-in');
});

test('a pasted token: refused, not checked, tried again, forgotten', async () => {
  const world = new World();
  world.details = { app: null, tokenByHand: true };
  const description = `${ORIGIN}/admin/description.json`;
  const tab = await new Tab(world).open(AT);

  world.routes.set(description, () => json({ message: 'Expired.' }, 401));
  tab.session.usePastedToken(' abc\n');
  await settle();
  assert.deepEqual(tab.view, {
    is: 'sign-in',
    why: 'token-refused',
    message: 'Expired.',
    ways: { issuer: false, pasteToken: true },
  });
  const before = world.requests.length;
  tab.session.tryTokenAgain();
  assert.equal(world.requests.length, before, 'a refused one is gone');

  world.routes.set(description, () => json({ message: 'Unexpected.' }, 500));
  tab.session.usePastedToken('second');
  await settle();
  assert.equal(tab.view.is === 'sign-in' && tab.view.why, 'token-not-checked');
  assert.ok(!JSON.stringify([tab.view, world.stored()]).includes('second'));

  world.routes.set(description, () => json({ name: 'svc' }));
  tab.session.tryTokenAgain();
  await settle();
  const last = world.requests.at(-1);
  const headers = new Headers(last?.init.headers);
  assert.equal(headers.get('Authorization'), 'Bearer second');
  assert.equal(headers.get('Tenant-Id'), TENANT);
  assert.ok(tab.sessionId);

  await tab.open(AT);
  assert.equal(tab.view.is === 'sign-in' && tab.view.why, 'opened');
});

test('a pasted token refused for its tenant is still signed in', async () => {
  for (const status of [400, 403]) {
    const world = new World();
    world.details = { app: null, tokenByHand: true };
    world.routes.set(`${ORIGIN}/admin/description.json`, () =>
      json({ message: 'Name a tenant.', tenants: [TENANT] }, status),
    );
    const tab = await new Tab(world).open('/admin/');
    tab.session.usePastedToken('abc');
    await settle();
    assert.equal(tab.view.is, 'signed-in');
  }
});

test('text that cannot be a token is sent nowhere', async () => {
  const world = new World();
  world.details = { app: null, tokenByHand: true };
  const tab = await new Tab(world).open(AT);
  const before = world.requests.length;
  for (const text of ['', 'a b', 'a\r\nX: y', 'é']) {
    tab.session.usePastedToken(text);
    assert.equal(tab.view.is === 'sign-in' && tab.view.why, 'token-refused');
  }
  assert.equal(world.requests.length, before);
});

test('a pasted token that is refused midway leaves the screen', async () => {
  const world = new World();
  world.details = { app: null, tokenByHand: true };
  world.routes.set(`${ORIGIN}/admin/description.json`, () => json({}));
  const tab = await new Tab(world).open(AT);
  tab.session.usePastedToken(world.token());
  await settle();
  const { session, sessionId } = tab;
  session.serviceAccepted({ sessionId, tenantId: TENANT });
  await world.pass(HOUR);
  assert.equal(await refuseToken(tab), 'ended');
  assert.ok(tab.view.is === 'signed-in' && tab.view.hasEnded);
  session.signInAgain({ sessionId, handOver: null });
  const after = session.getView();
  assert.equal(after.is === 'sign-in' && after.why, 'ended');
});

test('where storage cannot be written nothing signs in by itself', async () => {
  const world = new World();
  world.fill();
  const tab = await new Tab(world).open(AT);
  assert.equal(tab.view.is === 'sign-in' && tab.view.why, 'opened');
  assert.equal(tab.wentTo, null);
});

test('views are frozen, and stay the same object until they change', async () => {
  const world = new World();
  const tab = await signedInTab(world);
  assert.ok(Object.isFrozen(tab.view));
  assert.equal(tab.view, tab.session.getView());
});

test('a sign-in asked for twice makes one trip', async () => {
  const world = new World();
  const tab = await signedInTab(world);
  tab.session.signOut();
  await settle();
  tab.wentTo = null;
  const before = tab.views.length;
  tab.session.signIn();
  tab.session.signIn();
  assert.deepEqual(tab.views.slice(before), ['signing-in']);
  await settle();
  assert.ok(tab.wentTo);
});

const promptOf = (tab: Tab): string | null =>
  new URL(tab.wentTo ?? '').searchParams.get('prompt');

/** Signs in, and the service refuses the token at once. */
async function refusedTab(world: World): Promise<Tab> {
  const tab = await new Tab(world).open(AT);
  await tab.throughIssuer();
  await refuseToken(tab, 'No.');
  await settle();
  return tab;
}

test('after a refusal they are asked afresh, until a token is accepted', async () => {
  const world = new World();
  const tab = await refusedTab(world);
  await tab.open(AT);
  assert.equal(tab.wentTo, null);
  tab.session.signIn();
  await settle();
  assert.equal(promptOf(tab), 'login');
  // They go back instead. The page then signs in by itself, which never
  // asks for it, and the refusal that follows still counts.
  await tab.open(AT);
  assert.equal(promptOf(tab), null);
  await tab.throughIssuer();
  await refuseToken(tab, 'No.');
  tab.session.signIn();
  await settle();
  assert.equal(promptOf(tab), 'login');
  await tab.throughIssuer();
  const { session, sessionId } = tab;
  session.serviceAccepted({ sessionId, tenantId: TENANT });
  assert.equal(tab.own.size, 0);
  await tab.open(AT);
  assert.equal(promptOf(tab), null);
});

test('after a failed sign-in they are asked afresh, in this tab only', async () => {
  const world = new World();
  const tab = await new Tab(world).open(AT);
  const state = new URL(tab.wentTo ?? '').searchParams.get('state') ?? '';
  await tab.open(`/admin/?${new URLSearchParams({ error: 'access_denied', state })}`);
  tab.session.signIn();
  await settle();
  assert.equal(promptOf(tab), 'login');
  assert.equal(promptOf(await new Tab(world).open(AT)), null);
});

test('an error nobody asked for does not make the next one afresh', async () => {
  const world = new World();
  const tab = await new Tab(world).open('/admin/?error=access_denied&state=x');
  assert.equal(promptOf(tab), null);
});

test('a refusal that made it afresh does not settle a sign-out', async () => {
  const world = new World();
  const tab = await signedInTab(world);
  const refused = await refusedTab(world);
  refused.session.signIn();
  await settle();
  const back = world.authorize(refused.wentTo ?? '');
  refused.leave();
  tab.session.signOut();
  await refused.open(back);
  assert.equal(refused.view.is === 'sign-in' && refused.view.why, 'signed-out');
  refused.session.signIn();
  await settle();
  assert.equal(promptOf(refused), 'login');
});

test('a pasted token that is refused asks for nothing afresh', async () => {
  const world = new World();
  world.details = { ...(world.details as object), tokenByHand: true };
  world.routes.set(`${ORIGIN}/admin/description.json`, () => json({}, 401));
  const tab = await new Tab(world).open(AT);
  tab.session.usePastedToken('abc');
  await settle();
  tab.session.signIn();
  await settle();
  assert.equal(promptOf(tab), null);
});

test('back from the issuer with the app gone, nothing of the trip is left', async () => {
  const world = new World();
  const tab = await new Tab(world).open(AT);
  assert.ok([...tab.own.keys()].some((key) => key.startsWith('a0.spajs.txs.')));
  const back = world.authorize(tab.wentTo ?? '');
  world.details = { ...(world.details as object), app: null, tokenByHand: true };
  await tab.open(back);
  assert.deepEqual([...tab.own.keys()].filter((key) => /spajs|trip/.test(key)), []);
});

test('an answer nobody asked for is gone from the address without its last slash too', async () => {
  const tab = await new Tab(new World()).open('/admin?code=a&state=b');
  assert.equal(tab.address, '/admin/');
});
