import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, afterEach, describe, it } from 'node:test';
import { IDS } from '../../fake/domain/store.ts';
import { startFakeIssuer, type FakeIssuer } from '../../fake/issuer.ts';
import { startFakeService, type FakeService } from '../../fake/service.ts';
import { TENANTS, type UserName } from '../../fake/users.ts';

// Answers are read as loosely as the page reads them.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

let pageDir: string;
let issuer: FakeIssuer;
let service: FakeService;
before(async () => {
  pageDir = await mkdtemp(path.join(tmpdir(), 'fake-page-'));
  await writeFile(path.join(pageDir, 'index.html'), '<!doctype html>page');
  await writeFile(path.join(pageDir, 'main.js'), '1');
});
after(() => rm(pageDir, { recursive: true, force: true }));
beforeEach(async () => {
  issuer = await startFakeIssuer();
  service = await startFakeService({ issuer, pageDir });
});
afterEach(async () => {
  await service.close();
  await issuer.close();
});

const get = async (at: string, user?: UserName, headers: Record<string, string> = {}, method = 'GET') =>
  fetch(service.origin + at, {
    method,
    headers: { ...headers, ...(user ? { authorization: `Bearer ${await service.tokenFor(user)}` } : {}) },
  });

const documentFor = (operation: string) =>
  service.describe('librarian').operations.find((o) => o.name === operation)?.document;

async function call(operation: string, variables: object = {}, user: UserName = 'librarian', headers: Record<string, string> = {}) {
  const response = await fetch(`${service.origin}/graphql`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${await service.tokenFor(user)}`, ...headers },
    body: JSON.stringify({ variables, query: documentFor(operation) }),
  });
  const body = (await response.json()) as { data?: Record<string, Json>; errors?: { message: string; extensions: { code: string } }[] };
  return { status: response.status, data: body.data?.[operation] as Json, code: body.errors?.[0]?.extensions.code };
}

describe('the admin paths', () => {
  it('serve files and addresses inside the page with every header', async () => {
    for (const at of ['/admin', '/admin/', '/admin/mutations/markLost?tenant=x']) {
      const response = await get(at);
      assert.equal(await response.text(), '<!doctype html>page', at);
      assert.equal(
        response.headers.get('content-security-policy'),
        "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; " +
          `connect-src 'self' ${issuer.origin}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
      );
      assert.equal(response.headers.get('x-frame-options'), 'DENY');
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
      assert.equal(response.headers.get('cross-origin-opener-policy'), 'same-origin');
      assert.equal(response.headers.get('cross-origin-resource-policy'), 'same-origin');
      assert.equal(response.headers.get('cache-control'), 'no-store');
    }
    assert.equal((await get('/admin/main.js')).headers.get('content-type'), 'text/javascript; charset=utf-8');
    assert.equal((await get('/admin/nothing.js')).status, 401);
    assert.equal((await get('/admin/nothing.js', 'librarian')).status, 404);
    const post = await get('/admin/', 'librarian', {}, 'POST');
    assert.deepEqual([post.status, post.headers.get('allow')], [405, 'GET, HEAD']);
  });

  it('give the sign-in details to anyone', async () => {
    assert.deepEqual(await (await get('/admin/sign-in.json')).json(), {
      app: { issuer: issuer.issuer, clientId: 'library-admin', audience: 'https://library.example/api', scopes: ['library:read', 'library:write', 'library:admin', 'offline_access'] },
      tokenByHand: false,
    });
    const byHand = await startFakeService({ pageDir });
    const response = await fetch(`${byHand.origin}/admin/sign-in.json`);
    assert.deepEqual(await response.json(), { app: null, tokenByHand: true });
    assert.match(response.headers.get('content-security-policy')!, /connect-src 'self'; /);
    const token = await byHand.tokenFor('reader');
    const described = await fetch(`${byHand.origin}/admin/description.json`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(described.status, 200);
    await byHand.close();
  });

  it('refuse the description as the token check would', async () => {
    const status = async (response: Response) => [response.status, ((await response.json()) as { tenants?: string[] }).tenants];
    const none = await get('/admin/description.json');
    assert.equal(none.headers.get('www-authenticate'), 'Bearer');
    assert.deepEqual(await status(none), [401, undefined]);
    const expired = await service.tokenFor('librarian', { exp: Math.floor(Date.now() / 1000) - 5 });
    assert.equal((await get('/admin/description.json', undefined, { authorization: `Bearer ${expired}` })).status, 401);
    assert.deepEqual(await status(await get('/admin/description.json', 'outsider')), [403, undefined]);
    assert.deepEqual(await status(await get('/admin/description.json', 'librarian', { 'tenant-id': 'nope' })), [400, undefined]);
    assert.deepEqual(await status(await get('/admin/description.json', 'roamer')), [400, [TENANTS.main, TENANTS.annex]]);
    assert.equal((await get('/admin/description.json', 'roamer', { 'tenant-id': TENANTS.annex })).status, 200);
    service.next('description.json', { kind: 'error', code: 'INTERNAL_SERVER_ERROR' });
    assert.equal((await get('/admin/description.json', 'librarian')).status, 500);
    assert.equal((await get('/admin/description.json', 'librarian')).status, 200);
  });
});

describe('/graphql', () => {
  it('runs every query', async () => {
    assert.equal((await call('book', { id: IDS.bookFull })).data.shelf.id, IDS.shelfFiction);
    assert.equal((await call('book', { id: IDS.memberAda })).data, null);
    const first = (await call('books')).data;
    assert.equal(first.items.length, 10);
    assert.equal((await call('books', { after: first.next })).data.items.length, 10);
    assert.deepEqual((await call('books', { states: ['LOST'] })).data.items.map((b: Json) => b.id), [IDS.bookLost]);
    assert.equal((await call('shelf', { id: IDS.shelfFiction.toUpperCase() })).data.code, 'A1');
    assert.equal((await call('shelves')).data.length, 4);
    const filter = { price: { min: { amount: '20', currency: 'CAD' } } };
    assert.equal((await call('searchBooks', { filter })).data.length, 1);
    assert.ok((await call('shelfReport')).data[0].books.length > 0);
    assert.equal((await call('books', {}, 'librarian', { 'tenant-id': TENANTS.annex })).data.items.length, 2);
  });

  it('runs every mutation and changes the records', async () => {
    const id = IDS.bookFull;
    const lend = async (book: string, memberId: string) => (await call('lendBook', { input: { id: book, memberId } })).data;
    assert.deepEqual((await lend(id, IDS.memberFull)).errors, [
      { __typename: 'LimitReached', message: 'They have as many as they may.', LimitReached_current: 3, limit: 3 },
    ]);
    assert.equal((await lend(id, IDS.memberAda)).book.state, 'LENT');
    assert.equal((await lend(id, IDS.memberHostile)).errors[0].current, 'LENT');
    assert.equal((await call('deleteBook', { id })).data.errors[0].__typename, 'BookUnavailable');
    assert.equal((await call('returnBook', { id })).data.book.state, 'ON_SHELF');
    assert.equal((await call('markLost', { id })).data.book.state, 'LOST');
    assert.equal((await call('markLost', { id })).data.errors.length, 0);
    // Lent, returned and lost since it was version 1.
    const edited = (await call('updateBook', { id, changes: { pages: null, rating: '4.000' }, expectedVersion: 4 })).data.book;
    assert.deepEqual([edited.rating, edited.version], ['4.000', 5]);
    assert.equal(service.data().books[0]!.pages, null);
    const amount = { amount: '2.5', currency: 'CAD' };
    assert.equal((await call('chargeFine', { id, amount })).data.book.finesOwed.amount, '2.50');
    const created = (await call('createBook', { input: { title: 'New', shelfId: IDS.shelfFiction } })).data.book;
    assert.deepEqual([created.signed, created.format, created.tags], [false, 'PAPERBACK', []]);
    const again = (await call('createBook', { input: { title: 'New', shelfId: IDS.shelfFiction } })).data;
    assert.equal(again.errors[0].existing.id, created.id);
    assert.equal((await call('deleteBook', { id })).data.deletedId, id);
    assert.equal((await call('withdrawShelf', { id: IDS.shelfFiction, reason: 'damp' })).data.errors[0].__typename, 'ShelfNotEmpty');
    const moved = await call('withdrawShelf', { id: IDS.shelfFiction, moveBooksTo: IDS.shelfUnnamed, reason: 'damp' });
    assert.ok(moved.data.movedCount > 0);
    assert.equal((await call('renameShelf', { id: IDS.shelfMarkup, name: '', expectedVersion: 1 })).data.name, '');
    assert.equal((await call('renameShelf', { id: IDS.shelfFiction, name: 'x', expectedVersion: 1 })).data, null);
  });

  it('refuses an edit of another version, and changes nothing', async () => {
    const edit = { id: IDS.bookFull, changes: { title: 'New' } };
    assert.equal((await call('updateBook', edit)).code, 'BAD_USER_INPUT');
    assert.equal((await call('updateBook', { ...edit, expectedVersion: 2 })).code, 'CONFLICT');
    assert.equal(service.data().books[0]!.version, 1);
    assert.equal((await call('updateBook', { ...edit, expectedVersion: 1 })).data.book.version, 2);
    assert.equal((await call('updateBook', { ...edit, expectedVersion: 1 })).code, 'CONFLICT');
    assert.equal(service.ranCount('updateBook'), 1);
  });

  it('takes values as the runner does', async () => {
    const changes = { rating: '+004.50', lastSeenAt: '2026-03-01T01:00:00.1200+02:00' };
    const { data } = await call('updateBook', { id: IDS.bookFull.toUpperCase(), changes, expectedVersion: 1 });
    assert.deepEqual([data.book.rating, data.book.lastSeenAt], ['4.50', '2026-02-28T23:00:00.12Z']);
  });

  it('honours idempotency keys', async () => {
    const variables = { id: IDS.bookFull, amount: { amount: '1.00', currency: 'CAD' }, idempotencyKey: 'k1' };
    const first = await call('chargeFine', variables);
    const second = await call('chargeFine', variables);
    assert.deepEqual(second.data, first.data);
    assert.equal(service.ranCount('chargeFine'), 1);
    assert.equal((await call('chargeFine', { ...variables, note: 'other' })).code, 'BAD_USER_INPUT');
  });

  it('refuses what the service would', async () => {
    assert.equal((await call('book', { id: 'short' })).code, 'BAD_USER_INPUT');
    assert.equal((await call('books', { acquiredAfter: '2026-02-30' })).code, 'BAD_USER_INPUT');
    assert.equal((await call('book', {})).code, 'BAD_USER_INPUT');
    assert.equal((await call('markLost', { id: IDS.bookFull }, 'reader')).code, 'FORBIDDEN');
    const bad = await call('book', { id: IDS.bookFull }, 'librarian', { authorization: 'Bearer no' });
    assert.deepEqual([bad.status, bad.code], [401, 'UNAUTHENTICATED']);
    assert.equal(service.ranCount('markLost'), 0);
    const withQuery = await fetch(`${service.origin}/graphql`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: '{ shelves { id } }' }),
    });
    assert.equal(withQuery.status, 400);
  });

  it('does as scripted', async () => {
    const id = IDS.bookFull;
    service.next('markLost', { kind: 'drop' });
    await assert.rejects(call('markLost', { id }));
    assert.equal(service.ranCount('markLost'), 0);
    service.next('markLost', { kind: 'drop', when: 'after' });
    await assert.rejects(call('markLost', { id }));
    assert.equal(service.ranCount('markLost'), 1);
    service.next('markLost', { kind: 'error', code: 'INTERNAL_SERVER_ERROR', when: 'after' });
    assert.equal((await call('markLost', { id })).code, 'INTERNAL_SERVER_ERROR');
    assert.equal(service.ranCount('markLost'), 2);
    for (const code of ['BAD_USER_INPUT', 'FORBIDDEN', 'UNAUTHENTICATED'] as const) {
      service.next('markLost', { kind: 'error', code });
      assert.equal((await call('markLost', { id })).code, code);
    }
    assert.equal(service.ranCount('markLost'), 2);
    service.next('markLost', { kind: 'answer', as: 'html' });
    await assert.rejects(call('markLost', { id }), SyntaxError);

    const held = service.next('markLost', { kind: 'hold', when: 'after' });
    let answered = false;
    const pending = call('markLost', { id }).then((r) => ((answered = true), r));
    await held.reached;
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(answered, false);
    held.release();
    assert.equal((await pending).data.book.state, 'LOST');

    service.next('markLost', { kind: 'delay', ms: 40 });
    const started = Date.now();
    await call('markLost', { id });
    assert.ok(Date.now() - started >= 30);
    service.next('markLost', { kind: 'hold' });
    void call('markLost', { id }).catch(() => {});
    assert.equal(service.requests.at(-1)?.method, 'POST');
  });

  it('changes mid-session', async () => {
    service.change({ operation: 'markLost', renameArgument: { from: 'id', to: 'bookId' } });
    assert.equal((await call('markLost', { id: IDS.bookFull })).code, 'BAD_USER_INPUT');
    assert.equal((await call('markLost', { bookId: IDS.bookFull })).data.book.state, 'LOST');
    service.change({ removeOperation: 'markLost' });
    assert.equal((await call('markLost', { bookId: IDS.bookFull })).code, 'BAD_USER_INPUT');
    assert.ok(!service.describe('librarian').operations.some((o) => o.name === 'markLost'));
  });
});
