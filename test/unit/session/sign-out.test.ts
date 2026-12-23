import assert from 'node:assert/strict';
import { test } from 'node:test';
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

const AT = `/admin/?tenant=${TENANT}`;
const DISCOVERY = `${ISSUER}.well-known/openid-configuration`;
const LIST_VIEW = 'graphql-admin-ui:list-view';

const why = (tab: Tab): string =>
  tab.view.is === 'sign-in' ? tab.view.why : tab.view.is;
const mayKnow = (tab: Tab): boolean | null =>
  tab.view.is === 'sign-in' && tab.view.why === 'signed-out'
    ? tab.view.issuerMayKnowThem
    : null;

test('the page lets go in every tab before anything else happens', async () => {
  const world = new World();
  const tab = await signedInTab(world);
  const other = await signedInTab(world);
  world.shared.set(LIST_VIEW, '"table"');
  const { view, sessionId } = tab;
  const theirs = other.view;
  world.routes.set(DISCOVERY, () => new Promise(() => {}));
  tab.session.signOut();
  // Not awaited: the discovery document hasn't been answered.
  assert.equal(why(tab), 'signed-out');
  assert.equal(why(other), 'signed-out');
  assert.ok(view.is === 'signed-in' && view.signal.aborted);
  assert.ok(theirs.is === 'signed-in' && theirs.signal.aborted);
  assert.equal(tab.session.authorizationFor(sessionId, '/graphql'), null);
  assert.equal(world.shared.has(LIST_VIEW), false);
});

test('then the tab goes to the issuer with nothing but what it may', async () => {
  const world = new World();
  const tab = await signedInTab(world);
  tab.session.signOut();
  await settle();
  const url = new URL(tab.wentTo ?? '');
  assert.equal(url.origin + url.pathname, `${ISSUER}logout`);
  const { state, ...rest } = Object.fromEntries(url.searchParams);
  assert.match(state ?? '', /^[\w-]{43}$/);
  assert.deepEqual(rest, {
    client_id: 'admin-page',
    post_logout_redirect_uri: `${ORIGIN}/admin/`,
  });
});

test('it counts as done at the issuer only when back with that state', async () => {
  const world = new World();
  const tab = await signedInTab(world);
  tab.session.signOut();
  await settle();
  assert.equal(mayKnow(tab), true);
  await tab.open(world.signOutAtIssuer(tab.wentTo ?? ''));
  assert.equal(tab.address, '/admin/');
  assert.equal(mayKnow(tab), false);
  assert.equal(tab.wentTo, null);
  await tab.open(AT);
  assert.equal(mayKnow(tab), false);
  tab.session.signIn();
  await settle();
  const url = new URL(tab.wentTo ?? '');
  assert.equal(url.searchParams.get('prompt'), null);
});

test('back with another state, or without one, the issuer may know them', async () => {
  for (const address of ['/admin/?state=forged', AT]) {
    const world = new World();
    const tab = await signedInTab(world);
    tab.session.signOut();
    await settle();
    await tab.open(address);
    assert.equal(mayKnow(tab), true);
    tab.session.signIn();
    await settle();
    const url = new URL(tab.wentTo ?? '');
    assert.equal(url.searchParams.get('prompt'), 'login');
    await tab.throughIssuer();
    assert.equal(tab.view.is, 'signed-in');
    // They were asked afresh once. The next time isn't.
    await tab.open(AT);
    const next = new URL(tab.wentTo ?? '');
    assert.equal(next.searchParams.get('prompt'), null);
  }
});

test('no usable end of session leaves them signed out here', async () => {
  for (const endpoint of [undefined, 'https://evil.example/logout']) {
    const world = new World();
    world.discovery = { ...world.discovery, end_session_endpoint: endpoint };
    const tab = await signedInTab(world);
    tab.session.signOut();
    await settle();
    assert.equal(tab.wentTo, null);
    assert.equal(mayKnow(tab), true);
  }
});

test('it holds for tabs opened later, until someone asks', async () => {
  const world = new World();
  const tab = await signedInTab(world);
  tab.session.signOut();
  await settle();
  const later = await new Tab(world).open(AT);
  assert.equal(why(later), 'signed-out');
  assert.equal(later.wentTo, null);
  later.session.signIn();
  await settle();
  await later.throughIssuer();
  assert.equal(later.view.is, 'signed-in');
  // The mark is cleared, so a new tab signs in by itself again.
  const next = await new Tab(world).open(AT);
  assert.ok(next.wentTo);
  // The tab that was open keeps its screen until it is asked.
  assert.equal(why(tab), 'signed-out');
});

test('a sign-in begun before the sign-out is dropped when back', async () => {
  const world = new World();
  const tab = await signedInTab(world);
  const away = await new Tab(world).open(AT);
  const back = world.authorize(away.wentTo ?? '');
  away.leave();
  tab.session.signOut();
  await away.open(back);
  assert.equal(why(away), 'signed-out');
  assert.ok(!away.addresses.slice(1).some((at) => at !== '/admin/'));
});

test('also when someone has signed in again since', async () => {
  const world = new World();
  const tab = await signedInTab(world);
  const away = await new Tab(world).open(AT);
  const back = world.authorize(away.wentTo ?? '');
  away.leave();
  tab.session.signOut();
  await settle();
  tab.session.signIn();
  await settle();
  await tab.throughIssuer();
  await away.open(back);
  assert.notEqual(away.view.is, 'signed-in');
  assert.equal(tab.view.is, 'signed-in');
});

test('a sign-out while the code is being traded wins', async () => {
  const world = new World();
  const tab = await signedInTab(world);
  const racing = await new Tab(world).open(AT);
  const gate = later<Response>();
  world.routes.set(`${ISSUER}token`, () => gate.promise);
  await racing.throughIssuer();
  assert.equal(racing.view.is, 'signing-in');
  // Its own events are late, so only the check before use can help.
  world.isSlow = true;
  tab.session.signOut();
  gate.resolve(json({ access_token: world.token(), token_type: 'Bearer' }));
  await settle();
  assert.equal(why(racing), 'signed-out');
  world.deliver();
  await settle();
  const next = await new Tab(world).open(AT);
  assert.equal(why(next), 'signed-out');
});

test('a sign-out while the sign-in is still leaving wins', async () => {
  const world = new World();
  const tab = await signedInTab(world);
  const gate = later<Response>();
  world.routes.set(DISCOVERY, () => gate.promise);
  const racing = await new Tab(world).open(AT);
  assert.equal(racing.view.is, 'signing-in');
  world.isSlow = true;
  tab.session.signOut();
  gate.resolve(json(world.discovery));
  await settle();
  assert.equal(racing.wentTo, null);
  assert.equal(racing.own.size, 0);
  assert.equal(why(racing), 'signed-out');
});

test('no call gets the token after a sign-out not heard of yet', async () => {
  const world = new World();
  const tab = await signedInTab(world);
  const other = await signedInTab(world);
  const { sessionId } = other;
  world.isSlow = true;
  tab.session.signOut();
  assert.equal(other.view.is, 'signed-in');
  assert.equal(other.session.authorizationFor(sessionId, '/graphql'), null);
  assert.equal(why(other), 'signed-out');
});

test('a page shown again from the back/forward cache is cleared', async () => {
  const world = new World();
  const tab = await signedInTab(world);
  const frozen = await signedInTab(world);
  world.isSlow = true;
  tab.session.signOut();
  world.waiting = [];
  frozen.showAgain();
  assert.equal(why(frozen), 'signed-out');
});

test('signing out with storage full still holds', async () => {
  const world = new World();
  const tab = await signedInTab(world);
  const other = await signedInTab(world);
  world.fill();
  tab.session.signOut();
  assert.equal(why(other), 'signed-out');
  assert.equal(why(await new Tab(world).open(AT)), 'signed-out');
});

test('two tabs signing out at once are both signed out', async () => {
  const world = new World();
  const one = await signedInTab(world);
  const two = await signedInTab(world);
  world.isSlow = true;
  one.session.signOut();
  two.session.signOut();
  world.deliver();
  await settle();
  assert.equal(why(one), 'signed-out');
  assert.equal(why(two), 'signed-out');
  assert.equal(why(await new Tab(world).open(AT)), 'signed-out');
});

test('asking to sign in again stops the trip to sign out', async () => {
  const world = new World();
  const tab = await signedInTab(world);
  const gate = later<Response>();
  world.routes.set(DISCOVERY, () => gate.promise);
  tab.session.signOut();
  tab.session.signIn();
  gate.resolve(json(world.discovery));
  await settle();
  assert.ok(tab.wentTo?.startsWith(`${ISSUER}authorize`));
});

test('a token waiting to be checked again is gone too', async () => {
  const world = new World();
  world.details = { ...(world.details as object), tokenByHand: true };
  world.routes.set(`${ORIGIN}/admin/description.json`, () => json({}));
  const tab = await new Tab(world).open(AT);
  tab.session.usePastedToken('abc');
  await settle();
  world.routes.set(`${ORIGIN}/admin/description.json`, () => json({}, 500));
  const other = await new Tab(world).open(AT);
  other.session.usePastedToken('def');
  await settle();
  assert.equal(why(other), 'token-not-checked');
  tab.session.signOut();
  assert.equal(why(other), 'signed-out');
  const before = world.requests.length;
  other.session.tryTokenAgain();
  assert.equal(world.requests.length, before);
});

test('a pasted token does not count as signing in afresh', async () => {
  const world = new World();
  world.details = { ...(world.details as object), tokenByHand: true };
  world.discovery = { ...world.discovery, end_session_endpoint: undefined };
  world.routes.set(`${ORIGIN}/admin/description.json`, () => json({}));
  const tab = await new Tab(world).open(AT);
  tab.session.usePastedToken('abc');
  await settle();
  tab.session.signOut();
  await settle();
  tab.session.usePastedToken('abc');
  await settle();
  assert.equal(tab.view.is, 'signed-in');
  await tab.open(AT);
  assert.equal(why(tab), 'opened');
  tab.session.signIn();
  await settle();
  const url = new URL(tab.wentTo ?? '');
  assert.equal(url.searchParams.get('prompt'), 'login');
});
