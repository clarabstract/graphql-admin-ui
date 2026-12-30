import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keyStore } from '../../../src/session/browser.ts';
import { readPerson } from '../../../src/session/token.ts';
import {
  ISSUER,
  ORIGIN,
  OTHER_TENANT,
  TENANT,
  Tab,
  World,
  json,
  jwt,
  refuseToken,
  settle,
  signedInTab,
} from './fake-browser.ts';

const AT = `/admin/mutations/addItem?tenant=${TENANT}`;
const MINUTE = 60_000;
const PREFIX = 'graphql-admin-ui:brought-back:';
const typed = {
  value: { title: 'typed-by-hand' },
  tenantId: TENANT,
  outcomeUnknown: false,
};

const keptKeys = (world: World): string[] =>
  [...world.shared.keys()].filter((key) => key.startsWith(PREFIX));

/** The issuer no longer renews it, and the service refuses it. */
async function endSignIn(tab: Tab): Promise<void> {
  const { world } = tab;
  world.onRenewal = () => json({ error: 'invalid_grant' }, 403);
  assert.equal(await refuseToken(tab), 'ended');
  world.onRenewal = null;
}

/** Signed in for an hour, then ended, and on the way to the issuer. */
async function refusedTab(world: World, handOver = typed): Promise<Tab> {
  const tab = await signedInTab(world, AT);
  await world.pass(60 * MINUTE);
  await endSignIn(tab);
  assert.equal(tab.view.is, 'signed-in', 'the screen stays');
  assert.equal(tab.wentTo, null);
  tab.session.signInAgain({ sessionId: tab.sessionId, handOver });
  await settle();
  assert.ok(tab.wentTo);
  return tab;
}

function accept(tab: Tab, tenantId = TENANT) {
  const { sessionId, session } = tab;
  session.serviceAccepted({ sessionId, tenantId });
  return session.takeHandOver({ sessionId, tenantId });
}

test('what they entered is back once the service accepts the token', async () => {
  const world = new World();
  const tab = await refusedTab(world);
  assert.equal(keptKeys(world).length, 1);
  assert.ok(!world.stored().includes('typed-by-hand'));
  assert.ok(!world.stored().includes('clara'));
  await tab.throughIssuer();
  assert.deepEqual(keptKeys(world), [], 'gone as soon as the page opens');
  const { sessionId, session } = tab;
  const from = { sessionId, tenantId: TENANT };
  assert.equal(session.takeHandOver(from), null, 'not accepted yet');
  assert.deepEqual(accept(tab), typed);
  assert.equal(session.takeHandOver(from), null, 'once');
});

test('it is dropped for another person, issuer or tenant', async () => {
  for (const [token, tenantId] of [
    [jwt({ iss: ISSUER, sub: 'mallory' }), TENANT],
    [jwt({ iss: 'https://other.example/', sub: 'clara' }), TENANT],
    [jwt({ sub: 'clara' }), TENANT],
    [jwt({ iss: ISSUER, sub: 7 }), TENANT],
    ['opaque', TENANT],
    [jwt({ iss: ISSUER, sub: 'clara' }), OTHER_TENANT],
  ] as const) {
    const world = new World();
    const tab = await refusedTab(world);
    world.routes.set(`${ISSUER}oauth/token`, () =>
      json({ access_token: token }),
    );
    await tab.throughIssuer();
    assert.equal(accept(tab, tenantId), null, token);
    assert.equal(accept(tab), null, 'and stays dropped');
  }
});

test('nothing is kept when the first token cannot be read', async () => {
  const world = new World();
  world.routes.set(`${ISSUER}oauth/token`, () =>
    json({ access_token: 'opaque' }),
  );
  await refusedTab(world);
  assert.deepEqual(keptKeys(world), []);
});

test('only that tab can read it', async () => {
  const world = new World();
  const tab = await refusedTab(world);
  const entry = [...world.shared].find(([key]) => key.startsWith(PREFIX));
  const other = await signedInTab(world);
  assert.equal(accept(other), null);
  assert.ok(entry && world.shared.has(entry[0]), 'another tab leaves it');
  // The key is in the tab at the issuer and nowhere in shared storage.
  const trip = JSON.parse(tab.own.get('graphql-admin-ui:trip') ?? '') as {
    handOver: { key: string };
  };
  assert.ok(!JSON.stringify([...world.shared]).includes(trip.handOver.key));
});

test('of a tab duplicated at the issuer, only the first back gets it', async () => {
  const world = new World();
  const tab = await refusedTab(world);
  const copy = new Tab(world, tab);
  copy.wentTo = tab.wentTo;
  await copy.throughIssuer();
  assert.deepEqual(accept(copy), typed);
  await tab.throughIssuer();
  assert.equal(accept(tab), null);
});

test('it is removed whoever is back, however they are back', async () => {
  for (const address of [AT, '/admin/?code=evil&state=evil']) {
    const world = new World();
    const tab = await refusedTab(world);
    await tab.open(address);
    // A new trip, with nothing brought along.
    assert.deepEqual(keptKeys(world), []);
    await tab.throughIssuer();
    assert.equal(accept(tab), null);
  }
});

test('a sign-out in any tab removes it, also for a tab at the issuer', async () => {
  const world = new World();
  const other = await signedInTab(world);
  const tab = await refusedTab(world);
  const back = world.authorize(tab.wentTo ?? '');
  tab.leave();
  other.session.signOut();
  assert.deepEqual(keptKeys(world), []);
  await tab.open(back);
  assert.equal(tab.view.is, 'sign-in');
});

test('an entry written just after a sign-out is swept by the open tab', async () => {
  const world = new World();
  const other = await signedInTab(world);
  const tab = await refusedTab(world);
  const [key = ''] = keptKeys(world);
  const entry = world.shared.get(key) ?? '';
  tab.leave();
  other.session.signOut();
  world.shared.set(key, entry);
  other.hearShared(key);
  assert.deepEqual(keptKeys(world), []);
});

test('after 15 minutes it is not brought back, and is removed', async () => {
  const world = new World();
  const tab = await refusedTab(world);
  const back = world.authorize(tab.wentTo ?? '');
  tab.leave();
  await world.pass(15 * MINUTE);
  assert.equal(keptKeys(world).length, 1);
  const other = await new Tab(world).open(AT);
  assert.deepEqual(keptKeys(world), []);
  other.leave();
  await tab.open(back);
  assert.equal(tab.view.is, 'signed-in');
  assert.equal(accept(tab), null);
});

test('a page that stays open removes it when its time is up', async () => {
  const world = new World();
  await signedInTab(world);
  const tab = await refusedTab(world);
  tab.leave();
  await world.pass(15 * MINUTE);
  assert.deepEqual(keptKeys(world), []);
});

test('a clock set back does not make it last longer', async () => {
  const world = new World();
  const tab = await refusedTab(world);
  tab.leave();
  await world.pass(1000, -60 * MINUTE);
  await new Tab(world).open(AT);
  assert.deepEqual(keptKeys(world), []);
});

test('changed ciphertext brings nothing back', async () => {
  const world = new World();
  const tab = await refusedTab(world);
  const [key = ''] = keptKeys(world);
  const entry = JSON.parse(world.shared.get(key) ?? '') as {
    sealed: { data: string };
  };
  const { data } = entry.sealed;
  entry.sealed.data = (data.startsWith('A') ? 'B' : 'A') + data.slice(1);
  world.shared.set(key, JSON.stringify(entry));
  await tab.throughIssuer();
  assert.equal(tab.view.is, 'signed-in');
  assert.equal(accept(tab), null);
});

test('a failed sign-in keeps it for the next try, no longer than before', async () => {
  const world = new World();
  const tab = await refusedTab(world);
  const state = new URL(tab.wentTo ?? '').searchParams.get('state');
  await tab.open(`/admin/?error=server_error&state=${state}`);
  assert.deepEqual(keptKeys(world), []);
  await world.pass(5 * MINUTE);
  tab.session.signIn();
  await settle();
  const [key = ''] = keptKeys(world);
  const { expires } = JSON.parse(world.shared.get(key) ?? '') as {
    expires: number;
  };
  assert.equal(expires - world.now, 10 * MINUTE);
  await tab.throughIssuer();
  assert.deepEqual(accept(tab), typed);
});

test('a storage that is full costs what they typed, not the sign-in', async () => {
  const world = new World();
  const tab = await signedInTab(world, AT);
  await world.pass(60 * MINUTE);
  await endSignIn(tab);
  world.fill();
  tab.session.signInAgain({ sessionId: tab.sessionId, handOver: typed });
  await settle();
  await tab.throughIssuer();
  assert.equal(tab.view.is, 'signed-in');
  assert.equal(accept(tab), null);
});

test('with a pasted token it comes back without being stored', async () => {
  const world = new World();
  world.details = { app: null, tokenByHand: true };
  world.routes.set(`${ORIGIN}/admin/description.json`, () => json({}));
  const tab = await new Tab(world).open(AT);
  const paste = async (): Promise<void> => {
    tab.session.usePastedToken(world.token());
    await settle();
  };
  await paste();
  accept(tab);
  const refuse = async (): Promise<void> => {
    await endSignIn(tab);
    tab.session.signInAgain({ sessionId: tab.sessionId, handOver: typed });
    const after = tab.session.getView();
    assert.equal(after.is === 'sign-in' && after.why, 'ended');
  };
  await refuse();
  assert.deepEqual(keptKeys(world), []);
  await paste();
  assert.deepEqual(accept(tab), typed);
  await refuse();
  world.subject = 'mallory';
  await paste();
  assert.equal(accept(tab), null);
});

test('a token refused before it was accepted does not take its place', async () => {
  const world = new World();
  const tab = await refusedTab(world);
  await tab.throughIssuer();
  await refuseToken(tab);
  tab.session.signIn();
  await settle();
  await tab.throughIssuer();
  assert.deepEqual(accept(tab), typed);
});

test('unsettled submissions are known in every tab', async () => {
  const world = new World();
  const one = await signedInTab(world);
  const two = await signedInTab(world);
  assert.equal(await two.session.anyUnsettled(), false);
  const release = one.session.trackUnsettled();
  assert.equal(await two.session.anyUnsettled(), true);
  assert.equal(await one.session.anyUnsettled(), true);
  release();
  release();
  await settle();
  assert.equal(await two.session.anyUnsettled(), false);
  one.session.trackUnsettled();
  one.leave();
  assert.equal(await two.session.anyUnsettled(), false, 'a closed tab');
});

test('one of a tab at the issuer is known until its form is back', async () => {
  const world = new World();
  const other = await signedInTab(world);
  const tab = await refusedTab(world, { ...typed, outcomeUnknown: true });
  const back = world.authorize(tab.wentTo ?? '');
  tab.leave();
  assert.equal(await other.session.anyUnsettled(), true);
  await tab.open(back);
  assert.equal(await other.session.anyUnsettled(), true);
  assert.equal(accept(tab)?.outcomeUnknown, true);
  await settle();
  assert.equal(await other.session.anyUnsettled(), false);
});

test('it is known also when nobody can be tied to it', async () => {
  const world = new World();
  const other = await signedInTab(world);
  world.routes.set(`${ISSUER}oauth/token`, () =>
    json({ access_token: 'opaque' }),
  );
  const tab = await refusedTab(world, { ...typed, outcomeUnknown: true });
  tab.leave();
  assert.equal(await other.session.anyUnsettled(), true);
  assert.ok(!world.stored().includes('typed-by-hand'));
});

test('a person is read from a token, or not at all', () => {
  assert.deepEqual(readPerson(jwt({ iss: 'i', sub: 'é' })), {
    issuer: 'i',
    subject: 'é',
  });
  for (const token of ['', 'a.b', 'a.b.c.d', 'a.%%.c', jwt([]), jwt({})]) {
    assert.equal(readPerson(token), null, token);
  }
});

test('a storage that throws keeps nothing and says so', () => {
  const store = keyStore(() => {
    throw new DOMException('Denied', 'SecurityError');
  });
  assert.equal(store.set('a', 'b'), false);
  assert.equal(store.get('a'), null);
  assert.deepEqual(store.keys(), []);
  store.remove('a');
});

test('it is only for the address they were at', async () => {
  const world = new World();
  world.details = { app: null, tokenByHand: true };
  world.routes.set(`${ORIGIN}/admin/description.json`, () => json({}));
  const tab = await new Tab(world).open(AT);
  const paste = async (): Promise<void> => {
    tab.session.usePastedToken(world.token());
    await settle();
  };
  await paste();
  accept(tab);
  await endSignIn(tab);
  tab.session.signInAgain({ sessionId: tab.sessionId, handOver: typed });
  // The sign-in screen is in the same page: they went back from it.
  tab.address = `${AT}&record=another`;
  await paste();
  assert.equal(accept(tab), null);
});

test('a small step back of the clock loses nothing', async () => {
  const world = new World();
  const tab = await refusedTab(world);
  await world.pass(0, -50);
  await new Tab(world).open('/admin/');
  assert.equal(keptKeys(world).length, 1);
  await tab.throughIssuer();
  assert.deepEqual(accept(tab), typed);
});
