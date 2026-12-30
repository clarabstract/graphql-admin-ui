import assert from 'node:assert/strict';
import { describe as suite, it } from 'node:test';
import type {
  AdminInputField,
  AdminOperation,
  ResponseShape,
} from '../../../src/service/description.ts';
import {
  goesStraightToConfirm,
  isDestructive,
  needsOnlyTheId,
  variablesWithId,
} from '../../../src/records/id-only.ts';
import { offersFor, stateOf, type Offer } from '../../../src/records/offers.ts';
import {
  isRecord,
  recordsIn,
  sameRecord,
} from '../../../src/records/records-in-answer.ts';
import { valueText } from '../../../src/records/value-text.ts';
import { argument, describe, operation, scalar } from '../calls/service-fixture.ts';
import { book, fullBook, id, library, remove } from './library-fixture.ts';

suite('records in an answer', () => {
  it('are objects of an entity type with an id, and nothing else', () => {
    assert.equal(isRecord(library, 'Book', fullBook(1)), true);
    assert.equal(isRecord(library, 'Author', { id: id(1) }), true);
    assert.equal(isRecord(library, 'NoId', { name: 'x' }), false);
    assert.equal(isRecord(library, 'Plain', { id: id(1) }), false);
    assert.equal(isRecord(library, 'Book', null), false);
    assert.equal(isRecord(library, 'Nowhere', { id: id(1) }), false);
  });

  it('are found in lists, links and declared errors, in order', () => {
    const bookShape: ResponseShape = {
      kind: 'object',
      nullable: false,
      type: 'Book',
      fields: [
        { name: 'id', shape: scalar('ID') },
        { name: 'author', shape: { kind: 'link', type: 'Author', nullable: true } },
      ],
    };
    const shape: ResponseShape = {
      kind: 'object',
      nullable: false,
      type: 'Payload',
      fields: [
        { name: 'books', shape: { kind: 'list', nullable: true, item: bookShape } },
        {
          name: 'errors',
          shape: {
            kind: 'errors',
            nullable: false,
            members: [{ kind: 'object', type: 'Taken', fields: [{ name: 'book', shape: bookShape }] }],
          },
        },
      ],
    };
    const found = recordsIn(library, shape, {
      books: [
        { id: id(1), author: { id: id(50) } },
        { id: id(2), author: null },
      ],
      errors: [{ __typename: 'Taken', book: { id: id(3), author: null } }, { __typename: 'New' }],
    });
    assert.deepEqual(
      found.map(({ entity, id }) => [entity, id]),
      [['book', id(1)], ['author', id(50)], ['book', id(2)], ['book', id(3)]],
    );
    assert.deepEqual(recordsIn(library, shape, null), []);
  });

  it('are the same whatever the case of the ID', () => {
    const one = { entity: 'book', id: '01J0A' };
    assert.equal(sameRecord(one, { entity: 'book', id: '01j0a' }), true);
    assert.equal(sameRecord(one, { entity: 'author', id: '01j0a' }), false);
  });
});

suite('states and offers', () => {
  const names = (all: readonly Offer[]) => all.map(({ operation, placeName }) => (placeName === null ? operation.name : `${operation.name} as ${placeName}`));
  const offers = (value: Parameters<typeof offersFor>[2], shown: Parameters<typeof offersFor>[3] = null) => {
    const { offered, heldBack } = offersFor(library, 'Book', value, shown);
    return [names(offered), names(heldBack)];
  };

  it('reads the state in the first field that has it', () => {
    const state = (value: Parameters<typeof stateOf>[2]) => stateOf(library, 'Book', value, 'lending');
    assert.equal(state(fullBook(1)), 'on-shelf');
    // The next field that has it is no stand-in.
    for (const lending of [null, 'ODD', 'NEW_ONE']) {
      assert.equal(state(fullBook(1, { lending })), null);
    }
    assert.equal(state({ id: id(1) }), null);
    assert.equal(stateOf(library, 'Book', fullBook(1), 'other'), null);
    assert.equal(stateOf(library, 'Author', { id: id(1) }, 'lending'), null);
  });

  it('offers what the state allows, and says nothing of the rest', () => {
    assert.deepEqual(offers(fullBook(1)), [['book', 'renameBook', 'lendBook', 'removeBook'], []]);
    assert.deepEqual(offers(fullBook(1, { lending: 'LENT' })), [
      ['book', 'renameBook', 'takeBackBook', 'removeBook'],
      [],
    ]);
  });

  it('holds back what needs a state that cannot be read, as in a link', () => {
    assert.deepEqual(offers({ id: id(1) }), [
      ['book', 'renameBook', 'removeBook'],
      ['lendBook', 'takeBackBook'],
    ]);
  });

  it('leaves out the query being shown, for that record alone', () => {
    const shown = { query: 'book', records: [{ id: id(1).toUpperCase(), path: ['id'] }] };
    assert.equal(offers(fullBook(1), shown)[0]!.includes('book'), false);
    assert.equal(offers(fullBook(2), shown)[0]!.includes('book'), true);
  });

  it('offers an operation once for each place, and names it when there are several', () => {
    const swap: AdminOperation = {
      ...remove,
      name: 'swap',
      actsOn: { entity: 'book', idPath: ['id'], allowedIn: [{ lifecycle: 'lending', states: ['lent'] }] },
      recordIds: [
        { entity: 'book', path: ['id'], inList: false },
        { entity: 'author', path: ['by'], inList: false },
        { entity: 'book', path: ['input', 'with'], inList: false },
        { entity: 'book', path: ['also'], inList: true },
      ],
    };
    const on = (value: Parameters<typeof offersFor>[2], shown: Parameters<typeof offersFor>[3] = null) => {
      const { offered, heldBack } = offersFor({ ...library, operations: [swap] }, 'Book', value, shown);
      return [names(offered), names(heldBack)];
    };
    assert.deepEqual(on(fullBook(1, { lending: 'LENT' })), [['swap as id', 'swap as input.with'], []]);
    // The state matters in the place of the record acted on alone.
    assert.deepEqual(on(fullBook(1)), [['swap'], []]);
    assert.deepEqual(on({ id: id(1) }), [['swap as input.with'], ['swap as id']]);
    assert.deepEqual(offersFor({ ...library, operations: [swap] }, 'Author', { id: id(3) }, null).offered.map(({ path }) => path), [['by']]);
  });

  it('leaves the query being shown out in the place of the record alone', () => {
    const near: AdminOperation = {
      ...book,
      recordIds: [
        { entity: 'book', path: ['id'], inList: false },
        { entity: 'book', path: ['near'], inList: false },
      ],
    };
    const { offered } = offersFor({ ...library, operations: [near] }, 'Book', fullBook(1), {
      query: 'book',
      records: [{ id: id(1), path: ['near'] }],
    });
    assert.deepEqual(offered.map(({ path }) => path), [['id']]);
  });

  it('offers nothing on what is no record', () => {
    assert.deepEqual(offers(null), [[], []]);
  });

  it('does not hold back what a known state rules out anyway', () => {
    const both: AdminOperation = {
      ...remove,
      actsOn: {
        entity: 'book',
        idPath: ['id'],
        allowedIn: [
          { lifecycle: 'lending', states: ['lent'] },
          { lifecycle: 'unknown-one', states: ['x'] },
        ],
      },
    };
    const d = { ...library, operations: [both] };
    assert.deepEqual(offersFor(d, 'Book', fullBook(1), null), { offered: [], heldBack: [] });
    assert.equal(offersFor(d, 'Book', fullBook(1, { lending: 'LENT' }), null).heldBack.length, 1);
  });
});

suite('operations that take the ID', () => {
  const input = (fields: readonly AdminInputField[]) =>
    describe({
      types: [{ kind: 'input', name: 'In', description: null, refersTo: null, fields }],
    });
  const nested = operation({
    name: 'drop',
    kind: 'mutation',
    effect: 'DESTRUCTIVE',
    document: 'mutation drop { drop }',
    arguments: [argument('input', 'In!'), argument('idempotencyKey', 'String')],
    actsOn: { entity: 'book', idPath: ['input', 'id'], allowedIn: [] },
  });
  const idField = argument('id', 'ID!');

  it('go straight to confirming when they destroy and take nothing else', () => {
    assert.equal(isDestructive(nested), true);
    assert.equal(goesStraightToConfirm(input([idField]), nested, ['input', 'id']), true);
    assert.equal(goesStraightToConfirm(input([idField]), { ...nested, effect: 'WRITE' }, ['input', 'id']), false);
    assert.equal(goesStraightToConfirm(input([idField, argument('why', 'String')]), nested, ['input', 'id']), false);
    assert.equal(goesStraightToConfirm(input([idField]), { ...nested, actsOn: null }, ['input', 'id']), true);
    assert.equal(
      goesStraightToConfirm(library, { ...remove, arguments: [...remove.arguments, argument('force', 'Boolean')] }, ['id']),
      false,
    );
  });

  it('need only the ID when the rest may be left out', () => {
    assert.equal(needsOnlyTheId(input([idField, argument('why', 'String')]), nested), true);
    assert.equal(needsOnlyTheId(input([idField, argument('why', 'String!')]), nested), false);
    assert.equal(
      needsOnlyTheId(input([idField, { ...argument('why', 'String!'), default: 'x' }]), nested),
      true,
    );
  });

  it('get it where the path says', () => {
    assert.deepEqual(variablesWithId(['id'], 'x'), { id: 'x' });
    assert.deepEqual(variablesWithId(['a', 'b', 'id'], 'x'), { a: { b: { id: 'x' } } });
  });
});

suite('how a value reads', () => {
  const read = (value: Parameters<typeof valueText>[0], type = 'String', zone = 'Europe/Paris') =>
    valueText(value, type, library, zone, 'en-GB');
  const text = (words: string) => ({ is: 'text', text: words });

  it('tells no value, empty text and an empty list apart', () => {
    assert.deepEqual(read(null), { is: 'no-value' });
    assert.deepEqual(read(''), { is: 'empty-text' });
    assert.deepEqual(read([]), { is: 'empty-list' });
    assert.deepEqual(read(' '), text(' '));
  });

  it('shows everything but a date and time as sent', () => {
    assert.deepEqual(read('0012.500', 'Decimal'), text('0012.500'));
    assert.deepEqual(read('2026-12-23', 'Date'), text('2026-12-23'));
    assert.deepEqual(read('2026-12-23T10:00:00Z', 'String'), text('2026-12-23T10:00:00Z'));
    assert.deepEqual(read(0, 'Int'), text('0'));
    assert.deepEqual(read(false, 'Boolean'), text('false'));
    assert.deepEqual(read('ON_SHELF', 'Lending'), text('ON_SHELF'));
    assert.deepEqual(read('a\nb'), text('a\nb'));
  });

  it('shows a date and time in the zone, with its offset', () => {
    const at = (sent: string, zone?: string) => {
      const shown = read(sent, 'DateTime', zone);
      return shown.is === 'text' ? shown.text : shown.is;
    };
    assert.equal(at('2026-12-23T23:30:05Z'), '24 Dec 2026, 00:30:05 +01:00');
    assert.equal(at('2026-07-01T10:00:00.120+00:00'), '1 Jul 2026, 12:00:00.120 +02:00');
    assert.equal(at('2026-07-01T10:00:00.1234567891Z', 'Asia/Kolkata'), '1 Jul 2026, 15:30:00.1234567891 +05:30');
    // Both of the hours that happen twice can be told apart.
    assert.match(at('2026-10-25T00:30:00Z'), /02:30:00 \+02:00$/);
    assert.match(at('2026-10-25T01:30:00Z'), /02:30:00 \+01:00$/);
    for (const odd of ['soon', '2026-13-40T10:00:00Z', '2026-12-31T23:59:60Z', '2026-12-23T10:00:00']) {
      assert.equal(at(odd), odd);
    }
  });

  it('reads an object as its fields one after the other', () => {
    assert.deepEqual(read({ currency: 'EUR', amount: '9.90' }, 'Price'), text('9.90 EUR'));
  });
});
