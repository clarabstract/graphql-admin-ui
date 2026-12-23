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
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    audience: 'https://library.example/api',
    scope: 'library:read library:write',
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
  fetch(`${issuer.origin}/token`, {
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
    const broken: Record<string, string>[] = [{ code_challenge_method: 'plain' }, { scope: 'library:read' }, { audience: 'x' }];
    for (const extra of broken) {
      assert.equal(location(await authorize(request(extra))).searchParams.get('error'), 'invalid_request');
    }
  });

  it('has its knobs', async () => {
    const discovery = async () =>
      (await (await fetch(`${issuer.issuer}.well-known/openid-configuration`)).json()) as Record<string, string>;
    assert.equal((await discovery())['issuer'], issuer.issuer);
    issuer.knobs.endSession = 'none';
    issuer.knobs.elsewhere = ['token'];
    issuer.knobs.discoveryIssuer = 'https://other.example/';
    const changed = await discovery();
    assert.equal(changed['end_session_endpoint'], undefined);
    assert.notEqual(new URL(changed['token_endpoint']!).origin, issuer.origin);
    assert.equal(changed['issuer'], 'https://other.example/');
    issuer.knobs.authorizeError = 'access_denied';
    assert.equal(location(await authorize(request())).searchParams.get('error'), 'access_denied');
    issuer.knobs.authorizeError = null;
    issuer.knobs.endSession = 'returns';
    const out = await fetch(
      `${issuer.origin}/logout?client_id=library-admin&state=z&post_logout_redirect_uri=${encodeURIComponent(`${service.origin}/admin/`)}`,
      { redirect: 'manual' },
    );
    assert.equal(location(out).searchParams.get('state'), 'z');
  });
});
