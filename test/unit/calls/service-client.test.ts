import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe as suite, it, mock } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { callFailure } from '../../../src/calls/call-failure.ts';
import { answerValue, callOperation } from '../../../src/calls/call-operation.ts';
import {
  DESCRIPTION_QUERY,
  descriptionFailure,
} from '../../../src/calls/description-query.ts';
import {
  freshIdempotencyKey,
  takesIdempotencyKey,
} from '../../../src/calls/idempotency-key.ts';
import {
  appendPage,
  listPageOf,
  nextCursor,
} from '../../../src/calls/list-page.ts';
import { operationDocument } from '../../../src/calls/operation-document.ts';
import { createServiceClient } from '../../../src/calls/service-client.ts';
import type { CallSignIn } from '../../../src/calls/sending-with-sign-in.ts';
import { settle } from '../../../src/calls/settle.ts';
import type { ResponseShape } from '../../../src/service/description.ts';
import { settled } from './fake-clock.ts';
import {
  argument,
  describe,
  fakeFetch,
  json,
  object,
  operation,
  OTHER_TENANT,
  output,
  refusal,
  scalar,
  type Sent,
  signedIn,
  TENANT,
} from './service-fixture.ts';

const ROOM = '01j0000000000000000000000a';

const rooms = operation({
  name: 'rooms',
  document:
    'query rooms($after: Cursor) { rooms(after: $after) { items { id name owner { id } price { amount } } next } }',
  arguments: [argument('after', 'Cursor')],
  returns: 'RoomPage!',
});
const addRoom = operation({
  name: 'addRoom',
  kind: 'mutation',
  document: 'mutation addRoom($name: String!) { addRoom(name: $name) { id } }',
});
const pageTypes = [
  object('RoomPage', [output('items', '[Room!]!'), output('next', 'Cursor')]),
];

const room = (n: number) => ({
  id: ROOM,
  name: `Room ${n}`,
  owner: n % 2 ? { id: ROOM } : null,
  price: { amount: '1.50' },
});

function client(
  answer: (sent: Sent, index: number) => Response | Promise<Response>,
  signIn: CallSignIn = signedIn('t'),
) {
  const { fetch, sent } = fakeFetch(answer);
  return {
    sent,
    client: createServiceClient({
      fetch,
      signIn,
    }),
  };
}

// Apollo says what is wrong with a cache write or read on the console.
const said: unknown[][] = [];
beforeEach(() => {
  said.length = 0;
  for (const level of ['log', 'warn', 'error', 'debug'] as const) {
    mock.method(console, level, (...words: unknown[]) => said.push(words));
  }
});
afterEach(() => {
  mock.restoreAll();
  assert.deepEqual(said, []);
});

suite('a call', () => {
  it('sends the ID and the variables, and never the query', async () => {
    const { client: c, sent } = client(() => json({ data: { addRoom: null } }));
    await callOperation(c, addRoom, { name: 'Harbour' }, TENANT);
    const [one] = sent;
    assert.equal(one!.url, '/graphql');
    assert.equal(one!.init.method, 'POST');
    assert.deepEqual(one!.body, {
      query: addRoom.document,
      variables: { name: 'Harbour' },
    });
    assert.equal(one!.headers.get('Tenant-Id'), TENANT);
    assert.equal(one!.headers.get('Authorization'), 'Bearer t');
    assert.equal(one!.headers.get('Content-Type'), 'application/json');
    assert.equal(one!.init.credentials, 'omit');
    assert.equal(one!.init.redirect, 'error');
    assert.equal(one!.init.referrerPolicy, 'no-referrer');
    assert.equal(one!.init.cache, 'no-store');
    assert.equal(one!.init.signal, null);
  });

  const unknown = { is: 'unknown' };
  const cases: [string, () => Response, unknown][] = [
    ['a value', () => json({ data: { addRoom: { id: ROOM } } }), { is: 'answered', value: { id: ROOM } }],
    ['null', () => json({ data: { addRoom: null } }), { is: 'answered', value: null }],
    ['BAD_USER_INPUT', () => refusal('BAD_USER_INPUT', 'Bad', 400), { is: 'refused', code: 'BAD_USER_INPUT', message: 'Bad' }],
    ['FORBIDDEN', () => refusal('FORBIDDEN', 'No', 200), { is: 'refused', code: 'FORBIDDEN', message: 'No' }],
    ['UNAUTHENTICATED', () => refusal('UNAUTHENTICATED', 'Who', 401), { is: 'not-sent', because: 'ended' }],
    ['INTERNAL_SERVER_ERROR', () => refusal('INTERNAL_SERVER_ERROR', 'x', 500), unknown],
    ['a code nobody knows', () => refusal('PERSISTED_QUERY_NOT_FOUND'), unknown],
    ['data without the operation', () => json({ data: {} }), unknown],
    ['a page of HTML', () => new Response('<html>', { status: 200 }), unknown],
    ['a 401 of something in between', () => new Response('', { status: 401 }), unknown],
    ['JSON of something else', () => json([1]), unknown],
    ['a name every object has', () => json({ data: {} }), unknown],
    ['no connection', () => { throw new TypeError('Failed to fetch'); }, unknown],
  ];
  for (const [name, answer, expected] of cases) {
    it(`answered with ${name}`, async () => {
      for (const kind of ['mutation', 'query'] as const) {
        const { client: c } = client(answer);
        const op = kind === 'mutation'
          ? addRoom
          : { ...addRoom, kind, document: addRoom.document.replace('mutation', 'query') };
        assert.deepEqual(
          await callOperation(c, op, { name: 'x' }, TENANT),
          expected,
        );
      }
    });
  }

  it('puts the fields of declared errors back under their names', () => {
    const shape: ResponseShape = {
      kind: 'object',
      nullable: false,
      type: 'AddRoomPayload',
      fields: [
        {
          name: 'errors',
          shape: {
            kind: 'errors',
            nullable: false,
            members: [
              { kind: 'object', type: 'Taken', fields: [{ name: 'by', shape: scalar('String') }] },
              { kind: 'object', type: 'TooMany', fields: [{ name: 'by', shape: scalar('Int') }] },
            ],
          },
        },
      ],
    };
    const aliased = {
      ...addRoom,
      responseShape: shape,
      aliases: [{ type: 'TooMany', field: 'by', responseKey: 'by_TooMany' }],
    };
    assert.deepEqual(
      answerValue(aliased, {
        addRoom: {
          errors: [
            { __typename: 'Taken', by: 'Ann' },
            { __typename: 'TooMany', by_TooMany: 3 },
          ],
        },
      }),
      {
        errors: [
          { __typename: 'Taken', by: 'Ann' },
          { __typename: 'TooMany', by: 3 },
        ],
      },
    );
    const data = { addRoom: { errors: [] } };
    assert.equal(answerValue(addRoom, data), data.addRoom);
  });
});

suite('the sign-in of a call', () => {
  const worked = () => json({ data: { addRoom: { id: ROOM } } });
  const variables = { name: 'Harbour', idempotencyKey: 'k' };

  it('is renewed once, and the call sent again as it was', async () => {
    for (const status of [200, 401]) {
      const refusals: unknown[] = [];
      const { client: c, sent } = client(
        (_, index) => (index === 0 ? refusal('UNAUTHENTICATED', 'Old.', status) : worked()),
        signedIn('old', ['new'], refusals),
      );
      const result = await callOperation(c, addRoom, variables, TENANT);
      assert.equal(result.is, 'answered');
      assert.deepEqual(refusals, [{ header: 'Bearer old', message: 'Old.', isLast: false }]);
      assert.deepEqual(sent.map(({ headers }) => headers.get('Authorization')), ['Bearer old', 'Bearer new']);
      assert.deepEqual(sent[1]!.body, sent[0]!.body);
      assert.equal(sent[1]!.headers.get('Tenant-Id'), TENANT);
    }
  });

  it('is never tried a third time', async () => {
    const refusals: { isLast: boolean }[] = [];
    const { client: c, sent } = client(() => refusal('UNAUTHENTICATED'), signedIn('a', ['b', 'c'], refusals));
    const result = await callOperation(c, addRoom, variables, TENANT);
    assert.deepEqual(result, { is: 'not-sent', because: 'not-renewed' });
    assert.equal(sent.length, 2);
    assert.deepEqual(refusals.map(({ isLast }) => isLast), [false, true]);
  });

  it('counts only by the first error, never by the status', async () => {
    const errors = ['INTERNAL_SERVER_ERROR', 'UNAUTHENTICATED'].map((code) => ({ message: '', extensions: { code } }));
    for (const answer of [() => json({ errors }, 401), () => json({ data: {} }, 401)]) {
      const { client: c, sent } = client(answer, signedIn('a', ['b']));
      assert.deepEqual(await callOperation(c, addRoom, variables, TENANT), { is: 'unknown' });
      assert.equal(sent.length, 1);
    }
  });

  it('sends nothing without one', async () => {
    for (const because of ['not-renewed', 'ended'] as const) {
      const none = { is: because };
      const { client: c, sent } = client(worked, { authorizationFor: async () => none, refused: async () => none });
      assert.deepEqual(await callOperation(c, addRoom, variables, TENANT), { is: 'not-sent', because });
      assert.equal(sent.length, 0);
    }
  });

  it('is asked for in vain when they have left meanwhile', async () => {
    let isHere = true;
    const { client: c, sent } = client(() => {
      isHere = false;
      return refusal('UNAUTHENTICATED');
    }, signedIn('a', ['b']));
    const result = await callOperation(c, addRoom, variables, TENANT, () => isHere);
    assert.deepEqual(result, { is: 'not-sent', because: 'left' });
    assert.equal(sent.length, 1);
  });

  it('leaves it unknown when the second sending breaks', async () => {
    const { client: c } = client((_, index) => {
      if (index === 0) return refusal('UNAUTHENTICATED');
      throw new TypeError('gone');
    }, signedIn('a', ['b']));
    assert.deepEqual(await callOperation(c, addRoom, variables, TENANT), { is: 'unknown' });
  });

  it('is renewed for the description on a 401', async () => {
    const d = describe();
    const { client: c, sent } = client(
      (_, index) => (index === 0 ? json({ message: 'Old.' }, 401) : json(d)),
      signedIn('a', ['b']),
    );
    const { data } = await c.query({ query: DESCRIPTION_QUERY, variables: { tenant: TENANT } });
    assert.deepEqual(data?.adminDescription, d);
    assert.equal(sent[1]!.headers.get('Tenant-Id'), TENANT);
  });
});

suite('the cache', () => {
  it('gives whole answers without asking again', async () => {
    const { client: c, sent } = client(() =>
      json({ data: { rooms: { items: [room(1), room(2)], next: null } } }),
    );
    const query = operationDocument(rooms, TENANT);
    const first = await c.query({ query, variables: {} });
    const again = await c.query({ query, variables: {}, fetchPolicy: 'cache-only' });
    assert.deepEqual(again.data, first.data);
    // Two items with one ID stay as the service sent each of them.
    assert.deepEqual(first.data, {
      rooms: { items: [room(1), room(2)], next: null },
    });
    const seen: unknown[] = [];
    const watching = c
      .watchQuery({ query, variables: {}, fetchPolicy: 'cache-first' })
      .subscribe((result) => seen.push(result));
    for (let i = 0; i < 20; i++) await settled();
    watching.unsubscribe();
    assert.equal(seen.length, 1);
    assert.equal((seen[0] as { dataState: string }).dataState, 'complete');
    assert.equal(sent.length, 1);
  });

  it('keeps an answer when another query says something else', async () => {
    const other = operation({
      name: 'room',
      document: 'query room { room { id name } }',
    });
    const { client: c } = client((_, index) =>
      index === 0
        ? json({ data: { rooms: { items: [room(1)], next: null } } })
        : json({ data: { room: { id: ROOM, name: 'New name' } } }),
    );
    const query = operationDocument(rooms, TENANT);
    const first = await c.query({ query, variables: {} });
    await c.query({ query: operationDocument(other, TENANT), variables: {} });
    const again = await c.query({ query, variables: {}, fetchPolicy: 'cache-only' });
    assert.deepEqual(again.data, first.data);
  });

  it('never shows one tenant the answer of another', async () => {
    const { client: c, sent } = client(({ headers }) =>
      json({ data: { rooms: { items: [], next: headers.get('Tenant-Id') } } }),
    );
    for (const tenant of [TENANT, OTHER_TENANT]) {
      const { data } = await c.query({
        query: operationDocument(rooms, tenant),
        variables: {},
      });
      assert.equal(nextCursor(answerValue(rooms, data)), tenant);
    }
    assert.equal(sent.length, 2);
  });

  it('holds declared errors of several types in a query', async () => {
    const withErrors = operation({
      name: 'check',
      document:
        'query check { check { errors { __typename ... on Taken { message by } ... on TooMany { message most } } } }',
    });
    const errors = [
      { __typename: 'Taken', message: 'a', by: 'Ann' },
      { __typename: 'TooMany', message: 'b', most: 3 },
    ];
    const { client: c } = client(() => json({ data: { check: { errors } } }));
    const query = operationDocument(withErrors, TENANT);
    await c.query({ query, variables: {} });
    const { data } = await c.query({ query, variables: {}, fetchPolicy: 'cache-only' });
    assert.deepEqual(data, { check: { errors } });
  });
});

suite("a query run through Apollo's own means", () => {
  it('gives its failure back', async () => {
    const { client: c } = client(() => refusal('FORBIDDEN', 'secret words'));
    const error = await c
      .query({ query: operationDocument(rooms, TENANT), variables: {} })
      .then(() => null, (e: unknown) => e);
    assert.deepEqual(callFailure(error), {
      is: 'refused',
      code: 'FORBIDDEN',
      message: 'secret words',
    });
    assert.doesNotMatch(String((error as Error).stack), /secret words/);
    assert.deepEqual(callFailure(new Error('other')), { is: 'unknown' });
  });

  it('adds pages after the ones there, and reads them back', async () => {
    const { client: c, sent } = client((_, index) =>
      json({
        data: { rooms: { items: [room(index)], next: index < 2 ? `c${index}` : null } },
      }),
    );
    const query = operationDocument(rooms, TENANT);
    const watched = c.watchQuery({ query, variables: {}, notifyOnNetworkStatusChange: false });
    const seen: unknown[] = [];
    const watching = watched.subscribe((result) => seen.push(result.data));
    await settled();
    await settled();
    for (const cursor of ['c0', 'c1']) {
      const value = answerValue(rooms, watched.getCurrentResult().data);
      assert.equal(nextCursor(value), cursor);
      await watched.fetchMore({
        variables: { after: cursor },
        updateQuery: appendPage(rooms),
      });
      // Apollo tells of a change to the cache from a timer.
      await delay(5);
    }
    assert.deepEqual(watched.getCurrentResult().data, {
      rooms: { items: [room(0), room(1), room(2)], next: null },
    });
    assert.deepEqual(sent.map(({ body }) => body.variables), [
      {},
      { after: 'c0' },
      { after: 'c1' },
    ]);
    assert.equal(seen.length, 3);
    watching.unsubscribe();
  });

  it('stops a query nobody waits for, and no mutation', async () => {
    const { client: c, sent } = client(() => new Promise<Response>(() => {}));
    const watching = c
      .watchQuery({ query: operationDocument(rooms, TENANT), variables: {} })
      .subscribe(() => {});
    await settled();
    watching.unsubscribe();
    assert.equal(sent[0]!.init.signal!.aborted, true);
    void callOperation(c, addRoom, { name: 'x' }, TENANT);
    await settled();
    assert.equal(sent[1]!.init.signal, null);
  });
});

suite('list queries', () => {
  it('page as the operation spec format has it', () => {
    const d = describe({ types: pageTypes, operations: [rooms] });
    assert.deepEqual(listPageOf(d, rooms), { after: 'after', items: 'items', next: 'next' });
    assert.equal(listPageOf(d, { ...rooms, arguments: [] }), null);
    assert.equal(
      listPageOf(d, { ...rooms, arguments: [argument('after', 'String')] }),
      null,
    );
    assert.equal(listPageOf(d, { ...rooms, kind: 'mutation' }), null);
    assert.equal(listPageOf(d, { ...rooms, returns: '[RoomPage!]!' }), null);
    assert.equal(listPageOf(describe(), rooms), null);
    for (const fields of [
      [output('items', 'Room'), output('next', 'Cursor')],
      [output('items', '[Room!]!')],
      [output('items', '[Room!]!'), output('next', 'String')],
    ]) {
      assert.equal(
        listPageOf(describe({ types: [object('RoomPage', fields)] }), rooms),
        null,
      );
    }
  });
});

suite('the description', () => {
  const read = (answer: () => Response, tenant: string | null = null) => {
    const made = client(answer);
    const result = made.client
      .query({ query: DESCRIPTION_QUERY, variables: { tenant } })
      .then(({ data }) => data?.adminDescription, descriptionFailure);
    return { ...made, result };
  };

  it('is read as itself, with the tenant when there is one', async () => {
    const d = describe({ operations: [rooms], types: pageTypes });
    const named = read(() => json(d), OTHER_TENANT);
    assert.deepEqual(await named.result, d);
    assert.equal(named.sent[0]!.url, '/admin/description.json');
    assert.equal(named.sent[0]!.headers.get('Tenant-Id'), OTHER_TENANT);
    const unnamed = read(() => json(d));
    await unnamed.result;
    assert.equal(unnamed.sent[0]!.headers.has('Tenant-Id'), false);
  });

  const unavailable = { is: 'unavailable' };
  const cases: [string, () => Response, unknown][] = [
    ['401', () => json({ message: 'Expired.' }, 401), { is: 'not-sent', because: 'ended' }],
    ['401 with no body', () => new Response(null, { status: 401 }), { is: 'not-sent', because: 'ended' }],
    ['403', () => json({ message: 'No.' }, 403), { is: 'refused', message: 'No.' }],
    ['400', () => json({ message: 'Bad ID.' }, 400), { is: 'refused', message: 'Bad ID.' }],
    ['400 with one tenant', () => json({ message: 'Which?', tenants: [TENANT] }, 400), { is: 'choose-tenant', message: 'Which?', tenants: [TENANT], tenantNames: {} }],
    [
      '400 with names',
      () => json({ message: 'Which?', tenants: [TENANT], tenantNames: { [TENANT]: 'Main', other: 7 } }, 400),
      { is: 'choose-tenant', message: 'Which?', tenants: [TENANT], tenantNames: { [TENANT]: 'Main' } },
    ],
    ['500', () => json({ message: 'Unexpected error.' }, 500), unavailable],
    ['404 without a body', () => new Response(null, { status: 404 }), unavailable],
    ['a page of HTML', () => new Response('<html>'), unavailable],
    ['other JSON', () => json({ name: 'x' }), unavailable],
    ['no connection', () => { throw new TypeError('x'); }, unavailable],
  ];
  for (const [name, answer, expected] of cases) {
    it(`answered with ${name}`, async () => {
      assert.deepEqual(await read(answer).result, expected);
    });
  }
});

suite('settle', () => {
  const entity = object('Room', [output('id', 'ID!')], { kind: 'entity', entity: 'room' });
  const payloadShape: ResponseShape = {
    kind: 'object',
    nullable: false,
    type: 'AddRoomPayload',
    fields: [{ name: 'errors', shape: { kind: 'errors', nullable: false, members: [] } }],
  };
  const d = describe({ types: [entity, object('AddRoomPayload', [])] });
  const direct = { ...addRoom, returns: 'Room' };
  const payload = { ...addRoom, returns: 'AddRoomPayload!', responseShape: payloadShape };
  const answered = (value: null | object) =>
    ({ is: 'answered', value: value as never }) as const;

  it('reads each answer', () => {
    assert.deepEqual(settle(direct, d, answered(null)), { is: 'not-found' });
    assert.deepEqual(settle(direct, d, answered({ id: ROOM })), { is: 'worked', value: { id: ROOM } });
    assert.equal(settle(payload, d, answered({ errors: [] })).is, 'worked');
    assert.equal(settle(payload, d, answered({ errors: [{}] })).is, 'declared-errors');
    assert.deepEqual(settle({ ...addRoom, returns: 'Boolean' }, d, answered(null)), { is: 'worked', value: null });
    assert.deepEqual(settle(direct, d, { is: 'unknown' }), { is: 'unknown' });
  });

  it('tells by its arguments whether a mutation takes a key', () => {
    assert.equal(takesIdempotencyKey({ ...addRoom, arguments: [] }), false);
    assert.equal(
      takesIdempotencyKey({ ...addRoom, arguments: [argument('idempotencyKey', 'String')] }),
      true,
    );
    assert.match(freshIdempotencyKey(), /^[0-9a-f]{32}$/);
    assert.notEqual(freshIdempotencyKey(), freshIdempotencyKey());
  });
});
