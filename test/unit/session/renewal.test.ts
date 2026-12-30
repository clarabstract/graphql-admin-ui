import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  headerIn,
  ISSUER,
  json,
  later,
  ORIGIN,
  refuseToken,
  settle,
  signedInTab,
  Tab,
  TENANT,
  World,
} from './fake-browser.ts';

const HOUR = 3_600_000;
const TRY_AGAIN =
  "Signing in isn't working right now. Try again in a few minutes.";

const hasEnded = ({ view }: Tab): boolean =>
  view.is === 'signed-in' && view.hasEnded;

async function runOut(world: World): Promise<Tab> {
  const tab = await signedInTab(world);
  await world.pass(HOUR);
  return tab;
}

test('it is renewed with less than a minute left, not before', async () => {
  const world = new World();
  const tab = await signedInTab(world);
  const [first] = world.live;
  await world.pass(HOUR - 60_000);
  const before = await headerIn(tab);
  assert.equal(world.renewals(), 0);
  await world.pass(1);
  const after = await headerIn(tab);
  assert.notEqual(after, before);
  assert.equal(world.renewals(), 1);
  assert.equal(world.live.size, 1);
  assert.ok(first !== undefined && !world.live.has(first));
  assert.ok(tab.view.is === 'signed-in' && tab.view.renewals === 1);
  assert.equal(await headerIn(tab), after);
  assert.equal(world.renewals(), 1);
  // And with the new refresh token the next time.
  await world.pass(HOUR);
  assert.match(await headerIn(tab), /^Bearer /);
  assert.equal(world.renewals(), 2);
});

test('a computer that slept counts as time passed', async () => {
  const world = new World();
  const tab = await signedInTab(world);
  await world.pass(1000, HOUR);
  await headerIn(tab);
  assert.equal(world.renewals(), 1);
});

test('what is sent to renew is only what it takes', async () => {
  const world = new World();
  const tab = await runOut(world);
  const [refreshToken = ''] = world.live;
  await headerIn(tab);
  const sent = world.requests.at(-1);
  assert.equal(sent?.url, `${ISSUER}oauth/token`);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(String(sent?.init.body))), {
    grant_type: 'refresh_token',
    client_id: 'admin-page',
    refresh_token: refreshToken,
  });
  assert.equal(sent?.init.credentials, 'omit');
  assert.equal(sent?.init.redirect, 'error');
});

test('one renewal at a time, and calls wait for it', async () => {
  const world = new World();
  const tab = await runOut(world);
  const gate = later<Response>();
  world.onRenewal = () => gate.promise;
  const calls = [headerIn(tab), headerIn(tab), refuseToken(tab)];
  await settle();
  assert.equal(world.renewals(), 1);
  gate.resolve(json(world.tokens()));
  const [one, two, three] = await Promise.all(calls);
  assert.match(one ?? '', /^Bearer /);
  assert.equal(two, one);
  assert.equal(world.renewals(), 1);
  // Refused right after it was got, so that one ended it.
  assert.equal(three, 'ended');
});

test('a refusal renews it, and a call sent before that gets the new one', async () => {
  const world = new World();
  const tab = await signedInTab(world);
  await world.pass(120_000);
  const old = await headerIn(tab);
  const next = await refuseToken(tab);
  assert.match(next, /^Bearer /);
  assert.notEqual(next, old);
  const { session, sessionId } = tab;
  const late = { sessionId, header: old, message: null, isLast: false };
  assert.deepEqual(await session.serviceRefusedToken(late), {
    is: 'given',
    header: next,
  });
  assert.equal(world.renewals(), 1);
});

test('after no answer everything is kept and the next call tries again', async () => {
  const noAnswers: [string, () => Response | Promise<Response>][] = [
    ['broken', () => Promise.reject(new TypeError('gone'))],
    ['429', () => json({ error: 'too_many_requests' }, 429)],
    ['500', () => json({}, 500)],
    ['502 of a proxy', () => new Response('<h1>', { status: 502 })],
    ['403 without words', () => new Response('', { status: 403 })],
    ['503 with an error', () => json({ error: 'temporarily_unavailable' }, 503)],
    ['the Action being broken', () => json({ error: 'access_denied', error_description: TRY_AGAIN }, 403)],
    ['200 without a token', () => json({ token_type: 'Bearer' })],
    ['200 that is no JSON', () => new Response('ok')],
  ];
  for (const [name, answer] of noAnswers) {
    const world = new World();
    const tab = await runOut(world);
    world.onRenewal = answer;
    assert.equal(await headerIn(tab), 'not-renewed', name);
    assert.ok(!hasEnded(tab), name);
    assert.deepEqual(world.ended, [], name);
    world.onRenewal = null;
    assert.match(await headerIn(tab), /^Bearer /, name);
  }
});

test('30 seconds without an answer is none, and a late one is not used', async () => {
  const world = new World();
  const tab = await runOut(world);
  const gate = later<Response>();
  world.onRenewal = () => gate.promise;
  const call = headerIn(tab);
  await world.pass(29_999);
  assert.equal(world.renewals(), 1);
  await world.pass(1);
  assert.equal(await call, 'not-renewed');
  gate.resolve(json(world.tokens()));
  await settle();
  assert.ok(tab.view.is === 'signed-in' && tab.view.renewals === 0);
});

test('a refusal of the issuer ends it, whatever the status', async () => {
  const refusals: [Response, boolean][] = [
    [json({ error: 'invalid_grant' }, 403), false],
    [json({ error: 'invalid_grant' }, 200), false],
    [json({ error: 'invalid_grant' }, 500), false],
    [json({ error: 'access_denied', error_description: 'Banned.' }, 403), true],
    [json({ error: 'access_denied' }, 500), true],
    [json({ error: 'access_denied', error_description: `${TRY_AGAIN} ` }, 403), true],
    [json({ error: 'unauthorized_client' }, 401), true],
  ];
  for (const [answer, isAskedToEnd] of refusals) {
    const world = new World();
    const tab = await runOut(world);
    const [refreshToken] = world.live;
    world.onRenewal = () => answer;
    assert.equal(await headerIn(tab), 'ended');
    assert.ok(hasEnded(tab));
    assert.deepEqual(world.ended, isAskedToEnd ? [refreshToken] : []);
    const { length } = world.requests;
    assert.equal(await headerIn(tab), 'ended');
    assert.equal(world.requests.length, length, 'and nothing is sent');
    assert.equal(tab.wentTo, null);
  }
});

test('a token of someone else, or of nobody, is dropped', async () => {
  for (const claims of [
    { sub: 'mallory' },
    { iss: 'https://other.example/' },
    { sub: undefined },
  ]) {
    const world = new World();
    const tab = await runOut(world);
    world.onRenewal = () => json(world.tokens(claims));
    assert.equal(await headerIn(tab), 'ended');
    assert.ok(hasEnded(tab));
    assert.ok(world.ended.includes('refresh-2'), 'the one it brought');
  }
});

test('the old refresh token stays when no new one came', async () => {
  const world = new World();
  const tab = await runOut(world);
  const [refreshToken = ''] = world.live;
  world.onRenewal = () => {
    return json({ ...world.tokens(), refresh_token: undefined });
  };
  assert.match(await headerIn(tab), /^Bearer /);
  await world.pass(HOUR);
  await headerIn(tab);
  const body = new URLSearchParams(String(world.requests.at(-1)?.init.body));
  assert.equal(body.get('refresh_token'), refreshToken);
});

test('a sign-out during a renewal wins, and what it brings is ended', async () => {
  const world = new World();
  const tab = await runOut(world);
  const other = await signedInTab(world);
  const gate = later<Response>();
  world.onRenewal = () => gate.promise;
  const call = headerIn(tab);
  await settle();
  other.session.signOut();
  gate.resolve(json(world.tokens()));
  assert.equal(await call, 'ended');
  assert.equal(tab.view.is, 'sign-in');
  assert.equal(world.live.size, 0);
});

test('a sign-out not heard of yet stops a renewed token too', async () => {
  const world = new World();
  const tab = await runOut(world);
  const other = await signedInTab(world);
  const gate = later<Response>();
  world.onRenewal = () => gate.promise;
  const call = headerIn(tab);
  await settle();
  world.isSlow = true;
  other.session.signOut();
  gate.resolve(json(world.tokens()));
  assert.equal(await call, 'ended');
  assert.equal(world.live.size, 0);
});

test('a token refused twice in one call ends it', async () => {
  const world = new World();
  const tab = await signedInTab(world);
  await world.pass(HOUR / 2);
  assert.equal(await refuseToken(tab, null, true), 'ended');
  assert.equal(world.renewals(), 0);
});

test('a pasted token is never renewed', async () => {
  const world = new World();
  world.details = { ...(world.details as object), tokenByHand: true };
  world.routes.set(`${ORIGIN}/admin/description.json`, () => json({}));
  const tab = await signedInByHand(world);
  await world.pass(10 * HOUR);
  assert.equal(await headerIn(tab), `Bearer ${world.token()}`);
  assert.equal(await refuseToken(tab), 'ended');
  assert.equal(world.renewals(), 0);
  assert.deepEqual(world.ended, []);
});

async function signedInByHand(world: World): Promise<Tab> {

  const tab = await new Tab(world).open(`/admin/?tenant=${TENANT}`);
  tab.session.usePastedToken(world.token());
  await settle();
  const { session, sessionId } = tab;
  session.serviceAccepted({ sessionId, tenantId: TENANT });
  return tab;
}

test('ending a token is one simple request that outlives the page', async () => {
  const world = new World();
  const tab = await signedInTab(world);
  const [refreshToken = ''] = world.live;
  tab.session.signOut();
  const sent = world.requests.at(-1);
  assert.equal(sent?.url, `${ISSUER}oauth/revoke`);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(String(sent?.init.body))), {
    client_id: 'admin-page',
    token: refreshToken,
  });
  assert.equal(sent?.init.keepalive, true);
  assert.equal(sent?.init.mode, 'no-cors');
  assert.deepEqual(sent?.init.headers, {
    'Content-Type': 'application/x-www-form-urlencoded',
  });
});
