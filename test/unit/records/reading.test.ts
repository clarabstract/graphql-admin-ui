import assert from 'node:assert/strict';
import { describe as suite, it } from 'node:test';
import { createServiceClient } from '../../../src/calls/service-client.ts';
import { createLabelReader, type LabelReaderOptions } from '../../../src/records/labels.ts';
import { readCurrentRecord } from '../../../src/records/read-record.ts';
import { recordOf } from '../../../src/records/records-in-answer.ts';
import type { AdminDescription, JsonValue } from '../../../src/service/description.ts';
import { operationOf } from '../../fake/domain/describe.ts';
import { FakeClock, settled } from '../calls/fake-clock.ts';
import { argument, fakeFetch, json, object, output, property, refusal, signedIn, TENANT } from '../calls/service-fixture.ts';
import { entity, fullBook, id, library, part, propertyOf, text } from './library-fixture.ts';

type Answer = (query: string, id: string) => Response | JsonValue | Promise<Response>;

function service(answer: Answer) {
  const asked: string[] = [];
  const { fetch } = fakeFetch(({ body }) => {
    const query = operationOf(body.query);
    const asking = String(body.variables.id);
    asked.push(`${query} ${asking}`);
    const given = answer(query, asking);
    return given instanceof Response || given instanceof Promise
      ? given
      : json({ data: { [query]: given } });
  });
  return { asked, client: createServiceClient({ fetch, signIn: signedIn('t') }) };
}

function reader(answer: Answer, given: Partial<LabelReaderOptions> = {}) {
  const { asked, client } = service(answer);
  const labels = createLabelReader({
    client,
    description: library,
    tenantId: TENANT,
    timeZone: 'UTC',
    locale: 'en-GB',
    ...given,
  });
  return { asked, ...labels };
}

const inHand = (value: JsonValue, type = 'Book', d: AdminDescription = library) =>
  recordOf(d, type, value)!;
const ann = (query: string, asked: string): JsonValue =>
  query === 'author' ? { id: asked, name: 'Ann' } : fullBook(Number(asked.slice(-2)));

suite('a label', () => {
  it('comes from the record in hand, and its link from findById', async () => {
    const r = reader(ann);
    assert.equal(await r.labelOf('book', id(1), inHand(fullBook(1))), 'Book 1 by Ann');
    assert.deepEqual(r.asked, [`author ${id(50)}`]);
  });

  it('comes from findById for a link, asked once for each record', async () => {
    const r = reader(ann);
    const first = r.labelOf('book', id(1), inHand({ id: id(1) }));
    assert.equal(r.labelOf('book', id(1).toUpperCase()), first);
    assert.equal(await first, 'Book 1 by Ann');
    assert.equal(await r.labelOf('book', id(2)), 'Book 2 by Ann');
    assert.deepEqual(r.asked, [`book ${id(1)}`, `author ${id(50)}`, `book ${id(2)}`]);
  });

  it('of a link comes from the same record in full elsewhere', async () => {
    const r = reader(ann);
    r.hold([inHand({ id: id(1) }), inHand(fullBook(1))]);
    assert.equal(await r.labelOf('book', id(1)), 'Book 1 by Ann');
    assert.deepEqual(r.asked, [`author ${id(50)}`]);
  });

  it('is used only when the ID is the one asked for, whatever its case', async () => {
    const upper = reader((_, asked) => ({ id: asked.toUpperCase(), name: 'Ann' }));
    assert.equal(await upper.labelOf('author', '01j0000000000000000000000a'), 'Ann');
    const other = reader(() => ({ id: id(99), name: 'Ann' }));
    assert.equal(await other.labelOf('author', id(1)), null);
  });

  it('is null when it cannot be had, and never rejects', async () => {
    let refusals = 0;
    const onRefused = () => void (refusals += 1);
    for (const answer of [
      () => null,
      () => refusal('INTERNAL_SERVER_ERROR'),
      () => refusal('FORBIDDEN'),
      () => refusal('UNAUTHENTICATED'),
      () => Promise.reject(new TypeError('gone')),
      (_: string, asked: string) => ({ id: asked, name: null }),
      (_: string, asked: string) => ({ id: asked, name: ' \n ' }),
      (_: string, asked: string) => ({ id: asked }),
    ] as Answer[]) {
      assert.equal(await reader(answer, { onRefused }).labelOf('author', id(1)), null);
    }
    assert.equal(refusals, 1);
    assert.equal(await reader(ann).labelOf('nobody', id(1)), null);
    const without = {
      ...library,
      entities: library.entities.map((e) => ({ ...e, findById: null })),
    };
    const r = reader(ann, { description: without });
    assert.equal(await r.labelOf('author', id(1)), null);
    assert.deepEqual(r.asked, []);
  });

  it('shows the ID of a link whose own label is empty or missing', async () => {
    const r = reader(() => null);
    assert.equal(await r.labelOf('book', id(1), inHand(fullBook(1))), `Book 1 by ${id(50)}`);
  });

  it('keeps the text around an empty property, and tidies last', async () => {
    const r = reader(ann);
    const label = (n: number, given: Record<string, JsonValue>) =>
      r.labelOf('book', id(n), inHand(fullBook(n, given)));
    assert.equal(await label(1, { author: null }), 'Book 1 by');
    assert.equal(await label(2, { title: '  A\n\t tale ' }), 'A tale by Ann');
    assert.equal(await label(3, { title: '', author: null }), null);
  });

  it('counts zero and no as values, and shows dates as anywhere', async () => {
    const d: AdminDescription = {
      ...library,
      types: [
        object(
          'Slot',
          [
            output('id', 'ID!'),
            output('seats', 'Int', property('slot', 'seats')),
            output('open', 'Boolean', property('slot', 'open')),
            output('at', 'DateTime', property('slot', 'at')),
          ],
          { kind: 'entity', entity: 'slot' },
        ),
      ],
      entities: [
        entity('slot', [part('seats'), text(' / '), part('open'), text(' / '), part('at')], {
          properties: ['seats', 'open', 'at'].map((name) => propertyOf(name)),
        }),
      ],
    };
    const slot = { id: id(1), seats: 0, open: false, at: '2026-12-23T10:00:00.5Z' };
    assert.equal(
      await reader(ann, { description: d }).labelOf('slot', id(1), inHand(slot, 'Slot', d)),
      '0 / false / 23 Dec 2026, 10:00:00.5 +00:00',
    );
  });

  it('writes a value as its format says, and as anywhere when it cannot', async () => {
    const joined = { kind: 'property', property: 'joined-at', link: null, format: { type: 'date', style: '::yMMM' } } as const;
    const d: AdminDescription = {
      ...library,
      types: [
        object('Person', [output('id', 'ID!'), output('name', 'String', property('person', 'name')), output('joinedAt', 'DateTime', property('person', 'joined-at'))], { kind: 'entity', entity: 'person' }),
      ],
      entities: [
        entity('person', [part('name'), text(' (joined '), joined, text(')')], {
          properties: [propertyOf('name'), propertyOf('joined-at', { kind: 'built-in', type: 'date-time' })],
        }),
      ],
    };
    const r = reader(ann, { description: d });
    const labelOf = (n: number, joinedAt: JsonValue) => r.labelOf('person', id(n), inHand({ id: id(n), name: 'Clara', joinedAt }, 'Person', d));
    assert.equal(await labelOf(1, '2026-12-30T21:27:05Z'), 'Clara (joined Dec 2026)');
    assert.equal(await labelOf(2, 'long ago'), 'Clara (joined long ago)');
    assert.equal(await labelOf(3, null), 'Clara (joined )');
  });

  it('does not wait for itself when labels go round in a circle', async () => {
    const node = (name: string, link: string) =>
      object(name, [output('id', 'ID!'), output('to', link, property(name, 'to'))], {
        kind: 'entity',
        entity: name,
      });
    const circle = (name: string, link: string) =>
      entity(name, [text(`${name}-`), part('to', link)], {
        properties: [propertyOf('to', { kind: 'link', entity: link })],
      });
    const d: AdminDescription = {
      ...library,
      types: [node('a', 'b'), node('b', 'a')],
      entities: [circle('a', 'b'), circle('b', 'a')],
    };
    const r = reader(ann, { description: d });
    r.hold([inHand({ id: id(1), to: { id: id(2) } }, 'a', d), inHand({ id: id(2), to: { id: id(1) } }, 'b', d)]);
    assert.equal(await r.labelOf('a', id(1)), `a-${id(2)}`);
  });

  it('looks up only so many at once, and gets to all of them', async () => {
    let running = 0;
    let most = 0;
    const r = reader(
      async (_, asked) => {
        most = Math.max(most, ++running);
        await settled();
        running -= 1;
        return json({ data: { author: { id: asked, name: asked } } });
      },
      { atOnce: 3 },
    );
    const all = await Promise.all(Array.from({ length: 20 }, (_, n) => r.labelOf('author', id(n))));
    assert.deepEqual(all, Array.from({ length: 20 }, (_, n) => id(n)));
    assert.equal(most, 3);
  });
});

suite('reading a record as it is now', () => {
  const read = (answer: Answer, given: { description?: AdminDescription; clock?: FakeClock } = {}) => {
    const { asked, client } = service(answer);
    const result = readCurrentRecord({
      client,
      description: library,
      tenantId: TENANT,
      record: { entity: 'book', id: id(1) },
      clock: new FakeClock(),
      ...given,
    });
    return { asked, result };
  };

  it('tells what came of it', async () => {
    const got = await read(ann).result;
    assert.deepEqual(got.is === 'read' && got.record.value, fullBook(1));
    assert.deepEqual(await read(() => null).result, { is: 'not-found' });
    assert.deepEqual(await read(() => fullBook(2)).result, { is: 'failed', refused: false });
    assert.deepEqual(await read(() => refusal('INTERNAL_SERVER_ERROR')).result, { is: 'failed', refused: false });
    assert.deepEqual(await read(() => refusal('FORBIDDEN')).result, { is: 'failed', refused: true });
    assert.deepEqual(await read(() => refusal('UNAUTHENTICATED', 'Again.')).result, {
      is: 'failed',
      refused: false,
      notSent: 'ended',
    });
  });

  it('gives up after 10 seconds, and drops what comes later', async () => {
    const clock = new FakeClock();
    const late = Promise.withResolvers<Response>();
    const { result } = read(() => late.promise, { clock });
    let is = '';
    void result.then((r) => (is = r.is));
    await clock.pass(9_999);
    assert.equal(is, '');
    await clock.pass(1);
    assert.deepEqual(await result, { is: 'failed', refused: false });
    late.resolve(json({ data: { book: fullBook(1) } }));
    await settled();
    assert.equal(is, 'failed');
  });

  it('without findById takes the first query that needs only the ID', async () => {
    const entities = library.entities.map((e) => ({ ...e, findById: null }));
    const [book, ...rest] = library.operations;
    const needy = { ...book!, name: 'needy', arguments: [...book!.arguments, argument('why', 'String!')] };
    const optional = {
      ...book!,
      name: 'loose',
      document: 'query loose($id: ID!) { loose(id: $id) { id } }',
      arguments: [...book!.arguments, argument('why', 'String')],
    };
    const found = read(ann, {
      description: { ...library, entities, operations: [needy, optional, ...library.operations] },
    });
    assert.equal((await found.result).is, 'read');
    assert.deepEqual(found.asked, [`loose ${id(1)}`]);

    const none = read(ann, { description: { ...library, entities, operations: [needy, ...rest] } });
    assert.deepEqual(await none.result, { is: 'no-query' });
    assert.deepEqual(none.asked, []);
  });
});
