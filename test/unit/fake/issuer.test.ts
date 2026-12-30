import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { startFakeIssuer, type FakeIssuer } from '../../fake/issuer.ts';
import { startFakeService, type FakeService } from '../../fake/service.ts';

let issuer: FakeIssuer;
let service: FakeService;
before(async () => {
  issuer = await startFakeIssuer();
  service = await startFakeService({ issuer });
});
after(async () => {
  await service.close();
  await issuer.close();
});

const verifier = 'v'.repeat(43);
const request = (extra: Record<string, string> = {}) =>
  new URLSearchParams({
    response_type: 'code',
    client_id: 'library-admin',
    redirect_uri: `${service.origin}/admin/`,
    state: 's1',
    nonce: 'n1',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    audience: 'https://library.example/api',
    scope: 'openid email library:read library:write library:admin offline_access',
    ...extra,
  }).toString();
const authorize = (query: string, cookie = '') =>
  fetch(`${issuer.origin}/authorize?${query}`, { redirect: 'manual', headers: { cookie } });
const login = () =>
  fetch(`${issuer.origin}/login`, {
    method: 'POST',
    redirect: 'manual',
    body: new URLSearchParams({ user: 'librarian', request: `?${request()}` }),
  });
const location = (response: Response) => new URL(response.headers.get('location')!);
const exchange = (code: string, code_verifier = verifier) =>
  fetch(`${issuer.origin}/oauth/token`, {
    method: 'POST',
    headers: { origin: service.origin },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      code_verifier,
      client_id: 'library-admin',
      redirect_uri: `${service.origin}/admin/`,
    }),
  });

describe('the fake issuer', () => {
  it('signs in, remembers, and gives a token the service takes, once per code', async () => {
    assert.match(await (await authorize(request())).text(), /value="reader"/);
    const signed = await login();
    const code = location(signed).searchParams.get('code')!;
    assert.equal(location(signed).searchParams.get('state'), 's1');
    const cookie = signed.headers.get('set-cookie')!.split(';')[0]!;
    assert.equal((await authorize(request(), cookie)).status, 302);
    assert.equal((await authorize(request({ prompt: 'login' }), cookie)).status, 200);

    const response = await exchange(code);
    assert.equal(response.headers.get('access-control-allow-origin'), service.origin);
    const { access_token } = (await response.json()) as { access_token: string };
    const described = await fetch(`${service.origin}/admin/description.json`, {
      headers: { authorization: `Bearer ${access_token}` },
    });
    assert.equal(described.status, 200);
    assert.equal((await exchange(code)).status, 400);
    const second = location(await login()).searchParams.get('code')!;
    assert.equal((await exchange(second, 'w'.repeat(43))).status, 400);
  });

  it('checks the authorization request', async () => {
    assert.equal((await authorize(request({ redirect_uri: `${service.origin}/admin` }))).status, 400);
    const broken: Record<string, string>[] = [{ code_challenge_method: 'plain' }, { scope: 'openid library:read' }, { audience: 'x' }];
    for (const extra of broken) {
      assert.equal(location(await authorize(request(extra))).searchParams.get('error'), 'invalid_request');
    }
  });

  it('renews with the newest refresh token only, and ends one', async () => {
    const renew = async (refresh_token: string) => {
      const response = await fetch(`${issuer.origin}/oauth/token`, {
        method: 'POST',
        headers: { origin: service.origin },
        body: new URLSearchParams({ grant_type: 'refresh_token', client_id: 'library-admin', refresh_token }),
      });
      return (await response.json()) as { access_token?: string; refresh_token?: string; error?: string };
    };
    const signIn = async () =>
      (await (await exchange(location(await login()).searchParams.get('code')!)).json()) as { refresh_token: string };
    const first = await signIn();
    const second = await renew(first.refresh_token);
    assert.ok(second.access_token && second.refresh_token && second.refresh_token !== first.refresh_token);
    // One used twice ends them all.
    assert.equal((await renew(first.refresh_token)).error, 'invalid_grant');
    assert.equal((await renew(second.refresh_token)).error, 'invalid_grant');

    const other = await signIn();
    assert.ok(issuer.isLive(other.refresh_token));
    const ended = await fetch(`${issuer.origin}/oauth/revoke`, {
      method: 'POST',
      body: new URLSearchParams({ client_id: 'library-admin', token: other.refresh_token }),
    });
    assert.deepEqual([ended.status, ended.headers.get('access-control-allow-origin')], [200, null]);
    assert.ok(!issuer.isLive(other.refresh_token));
    issuer.knobs.renewal = { status: 403, error: 'access_denied', error_description: 'No.' };
    assert.equal((await renew((await signIn()).refresh_token)).error, 'access_denied');
    issuer.knobs.renewal = 'ok';
  });

  it('has its knobs', async () => {
    issuer.knobs.authorizeError = 'access_denied';
    assert.equal(location(await authorize(request())).searchParams.get('error'), 'access_denied');
    issuer.knobs.authorizeError = null;
    const out = await fetch(
      `${issuer.origin}/v2/logout?client_id=library-admin&returnTo=${encodeURIComponent(`${service.origin}/admin/?state=z`)}`,
      { redirect: 'manual' },
    );
    assert.equal(location(out).searchParams.get('state'), 'z');
  });
});
