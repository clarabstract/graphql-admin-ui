import assert from 'node:assert/strict';
import { test } from 'node:test';
import { safeReturnAddress } from '../../../src/session/address.ts';
import {
  ISSUER,
  ORIGIN,
  TENANT,
  Tab,
  World,
  json,
  later,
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
  const { state, code_challenge, ...rest } = Object.fromEntries(
    url.searchParams,
  );
  assert.match(state ?? '', /^[\w-]{43}$/);
  assert.match(code_challenge ?? '', /^[\w-]{43}$/);
  assert.deepEqual(rest, {
    response_type: 'code',
    client_id: 'admin-page',
    redirect_uri: `${ORIGIN}/admin/`,
    audience: 'https://api.example',
    scope: 'svc:read svc:write',
    code_challenge_method: 'S256',
  });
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
  const token = world.token();
  const seen =
    world.stored() +
    JSON.stringify([tab.view, tab.session, tab.addresses, tab.wentTo]);
  assert.ok(!seen.includes(token));
  assert.ok(!seen.includes('never-asked-for'));
});

test('the token is given for this origin only, and only to its own sign-in', async () => {
  const world = new World();
  const tab = await signedInTab(world);
  const { session, sessionId } = tab;
  const header = `Bearer ${world.token()}`;
  assert.equal(session.authorizationFor(sessionId, '/graphql'), header);
  assert.equal(
    session.authorizationFor(sessionId, `${ORIGIN}/graphql`),
    header,
  );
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
    assert.equal(session.authorizationFor(sessionId, url), null, url);
  }
  assert.equal(session.authorizationFor('another', '/graphql'), null);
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
    assert.ok(!world.requests.some(({ url }) => url.endsWith('/token')));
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
  assert.ok(!world.requests.some(({ url }) => url.endsWith('/token')));
});

test('a state given twice is not the state', async () => {
  const world = new World();
  const tab = await new Tab(world).open(AT);
  const back = world.authorize(tab.wentTo ?? '');
  await tab.open(`${back}&state=evil`);
  assert.ok(!world.requests.some(({ url }) => url.endsWith('/token')));
});

test('an answer that names another issuer fails', async () => {
  const world = new World();
  const tab = await new Tab(world).open(AT);
  const back = world.authorize(tab.wentTo ?? '');
  await tab.open(`${back}&iss=https%3A%2F%2Fevil.example%2F`);
  assert.equal(tab.view.is === 'sign-in' && tab.view.why, 'failed');
  assert.ok(!world.requests.some(({ url }) => url.endsWith('/token')));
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

test('a discovery document that is not as required ends in failed', async () => {
  const world = new World();
  const good = world.discovery;
  for (const wrong of [
    { issuer: 'https://issuer.example' },
    { authorization_endpoint: 'https://evil.example/authorize' },
    { token_endpoint: 'https://evil.example/token' },
    { token_endpoint: 'http://issuer.example/token' },
    { token_endpoint: '/token' },
    { authorization_endpoint: undefined },
    { authorization_endpoint: 'javascript:alert(1)' },
  ]) {
    world.discovery = { ...good, ...wrong };
    const tab = await new Tab(world).open(AT);
    assert.equal(tab.wentTo, null, JSON.stringify(wrong));
    assert.equal(tab.view.is === 'sign-in' && tab.view.why, 'failed');
    tab.leave();
  }
});

test('a token endpoint that moved while away gets no code', async () => {
  const world = new World();
  const tab = await new Tab(world).open(AT);
  world.discovery = {
    ...world.discovery,
    token_endpoint: 'https://evil.example/token',
  };
  await tab.throughIssuer();
  assert.equal(tab.view.is === 'sign-in' && tab.view.why, 'failed');
  assert.ok(!world.requests.some(({ url }) => url.includes('evil')));
});

test('discovery that is not JSON, redirects nowhere and never hangs', async () => {
  const world = new World();
  const address = `${ISSUER}.well-known/openid-configuration`;
  world.routes.set(address, () => new Response('<html>'));
  const tab = await new Tab(world).open(AT);
  assert.equal(tab.view.is === 'sign-in' && tab.view.why, 'failed');
  world.routes.set(address, () => new Promise(() => {}));
  tab.session.signIn();
  await settle();
  assert.equal(tab.view.is, 'signing-in');
  await world.pass(30_000);
  assert.equal(tab.view.is, 'sign-in');
  assert.ok(world.requests.every(({ init }) => init.redirect === 'error'));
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

test('a token refused within a minute is not replaced by itself', async () => {
  const world = new World();
  const tab = await signedInTab(world, AT);
  await world.pass(59_000);
  tab.session.serviceRefusedToken({
    sessionId: tab.sessionId,
    message: 'Not yours.',
    handOver: null,
  });
  await settle();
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

test('a clock set back or forward does not make a refusal loop', async () => {
  for (const wallMs of [-HOUR, 1000]) {
    const world = new World();
    const tab = await signedInTab(world, AT);
    await world.pass(1000, wallMs);
    tab.session.serviceRefusedToken({
      sessionId: tab.sessionId,
      message: null,
      handOver: null,
    });
    await settle();
    assert.equal(tab.wentTo, null);
  }
});

test('a later refusal signs in again by itself', async () => {
  const world = new World();
  const tab = await signedInTab(world, AT);
  await world.pass(HOUR);
  const { view } = tab;
  tab.session.serviceRefusedToken({
    sessionId: tab.sessionId,
    message: 'Expired.',
    handOver: null,
  });
  assert.ok(view.is === 'signed-in' && view.signal.aborted);
  await settle();
  assert.ok(tab.wentTo);
  assert.equal(new URL(tab.wentTo).searchParams.get('prompt'), null);
});

test('a late refusal of an earlier sign-in ends nothing', async () => {
  const world = new World();
  const tab = await signedInTab(world, AT);
  tab.session.serviceRefusedToken({
    sessionId: 'an-earlier-one',
    message: null,
    handOver: null,
  });
  assert.equal(tab.view.is, 'signed-in');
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
    { access_token: 'a b', token_type: 'Bearer' },
    { access_token: 'a\nb', token_type: 'Bearer' },
    { access_token: 'abc', token_type: 'DPoP' },
    { access_token: 7, token_type: 'Bearer' },
    {},
  ]) {
    world.routes.set(`${ISSUER}token`, () => json(answer));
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

test('a pasted token that ends midway shows ended', async () => {
  const world = new World();
  world.details = { app: null, tokenByHand: true };
  world.routes.set(`${ORIGIN}/admin/description.json`, () => json({}));
  const tab = await new Tab(world).open(AT);
  tab.session.usePastedToken(world.token());
  await settle();
  const { session, sessionId } = tab;
  session.serviceAccepted({ sessionId, tenantId: TENANT });
  session.serviceRefusedToken({ sessionId, message: 'x', handOver: null });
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
  const gate = later<Response>();
  world.routes.set(
    `${ISSUER}.well-known/openid-configuration`,
    () => gate.promise,
  );
  const before = world.requests.length;
  tab.session.signIn();
  tab.session.signIn();
  assert.equal(world.requests.length, before + 1);
});
