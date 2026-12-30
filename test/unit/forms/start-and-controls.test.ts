import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { emptied, withValue } from '../../../src/forms/change-entry.ts';
import { controlFor, entityOfId } from '../../../src/forms/control-kind.ts';
import { defaultText } from '../../../src/forms/default-text.ts';
import type { FormEntry } from '../../../src/forms/form-state.ts';
import { keepLineEnds } from '../../../src/forms/line-ends.ts';
import { withItemAdded, withItemPlaced, withItemRemoved, listItems } from '../../../src/forms/list-items.ts';
import type { JsonValue } from '../../../src/service/description.ts';
import { needsNoTyping } from '../../../src/forms/needs-no-typing.ts';
import { argumentPlaces, fieldPlaces } from '../../../src/forms/places.ts';
import { fillId, recordIdIn } from '../../../src/forms/record-id.ts';
import { startForm } from '../../../src/forms/start-form.ts';
import { stepNumber } from '../../../src/forms/step-number.ts';
import { toVariables } from '../../../src/forms/to-variables.ts';
import { isTouched } from '../../../src/forms/who-gave.ts';
import { BOOK, contextOf, input, ofBook, text, typed } from './library-service.ts';

const leftOut = { is: 'left-out', by: 'nobody' };
const blank = { is: 'blank', by: 'nobody' };

describe('how a form opens', () => {
  it('leaves out what may be left out, a needed one with a default included', () => {
    const form = startForm(contextOf([input('a', 'String'), input('b', 'Int!', { default: 3 }), input('c', 'String!')]));
    assert.deepEqual(form, { a: leftOut, b: leftOut, c: blank });
  });
  it('starts a needed input object with its fields and a needed list without items', () => {
    const form = startForm(contextOf([input('ref', 'BookRef!'), input('tags', '[String!]!'), input('change', 'BookChange')]));
    assert.deepEqual(form, {
      ref: { is: 'value', by: 'nobody', value: { kind: 'object', fields: { id: blank, why: leftOut } } },
      tags: { is: 'value', by: 'nobody', value: { kind: 'list', items: [] } },
      change: leftOut,
    });
  });
  it('has no idempotencyKey for a mutation, but does for a query', () => {
    const args = [input('id', 'ID!'), input('idempotencyKey', 'String!')];
    assert.deepEqual(Object.keys(startForm(contextOf(args))), ['id']);
    assert.deepEqual(Object.keys(startForm(contextOf(args, { kind: 'query' }))), ['id', 'idempotencyKey']);
  });
  it('holds nothing the person entered', () => {
    const context = contextOf([input('id', 'ID!'), input('ref', 'BookRef!')]);
    assert.equal(Object.values(startForm(context)).some(isTouched), false);
    assert.equal(Object.values(fillId(context, startForm(context), ['id'], BOOK, 'nobody')).some(isTouched), false);
    assert.equal(Object.values(fillId(context, startForm(context), ['ref', 'id'], BOOK, 'person')).some(isTouched), true);
  });
});

describe('the record’s ID', () => {
  it('goes where idPath says, adding objects on the way', () => {
    const context = contextOf([input('ref', 'BookRef')], { idPath: ['ref', 'id'] });
    const form = fillId(context, startForm(context), ['ref', 'id'], BOOK, 'record');
    assert.equal(recordIdIn(context, form), BOOK);
    assert.deepEqual(toVariables(context, form), { variables: { ref: { id: BOOK } } });
  });
  it('is read in lower case without white space around it, and only when it is one', () => {
    const context = contextOf([input('id', 'ID!')]);
    const read = (typed: string) => recordIdIn(context, fillId(context, startForm(context), ['id'], typed, 'person'));
    assert.equal(read(` ${BOOK.toUpperCase()}\n`), BOOK);
    assert.equal(read(BOOK.slice(1)), null);
    assert.equal(recordIdIn(context, startForm(context)), null);
  });
  it('changes nothing when the path leads nowhere', () => {
    const context = contextOf([input('id', 'ID!')]);
    const form = startForm(context);
    assert.equal(fillId(context, form, ['input', 'id'], BOOK, 'record'), form);
  });
});

describe('a query that runs by itself', () => {
  const runs = (args: Parameters<typeof contextOf>[0], fill = false) => {
    const context = contextOf(args, { kind: 'query' });
    const form = startForm(context);
    return needsNoTyping(context, fill ? fillId(context, form, ['id'], BOOK, 'nobody') : form);
  };
  it('needs no value, or has them all from the address', () => {
    assert.equal(runs([]), true);
    assert.equal(runs([input('after', 'Cursor'), input('limit', 'Int!', { default: 5 })]), true);
    assert.equal(runs([input('id', 'ID!')]), false);
    assert.equal(runs([input('id', 'ID!')], true), true);
    assert.equal(runs([input('id', 'ID!'), input('at', 'Date!')], true), false);
  });
  it('isn’t one with a needed list, which opens empty', () => assert.equal(runs([input('ids', '[ID!]!')]), false));
  it('is never a mutation', () => assert.equal(needsNoTyping(contextOf([]), {}), false));
});

describe('emptying a control that isn’t text', () => {
  const [optional, needed, withDefault] = argumentPlaces(
    contextOf([input('a', 'Int'), input('b', 'Int!'), input('c', 'Int!', { default: 1 })]),
  );
  const fromRecord: FormEntry = { is: 'value', by: 'record', value: text('3') };
  it('makes the record’s value null if it can be', () => {
    assert.deepEqual(emptied(optional!, fromRecord), { is: 'null', by: 'person', wasRecord: true });
    assert.equal(emptied(needed!, fromRecord).is, 'blank');
  });
  it('still does after the person changed it on the way to nothing', () => {
    assert.equal(emptied(optional!, { ...typed('1'), wasRecord: true }).is, 'null');
  });
  it('leaves any other out if it can be', () => {
    assert.deepEqual(emptied(optional!, typed('3')), { is: 'left-out', by: 'person' });
    assert.equal(emptied(withDefault!, typed('3')).is, 'left-out');
    assert.equal(emptied(needed!, typed('3')).is, 'blank');
  });
  it('never puts a default in the place of the record’s value unasked', () => {
    assert.equal(emptied(withDefault!, fromRecord).is, 'blank');
  });
});

describe('asking for a value', () => {
  const context = contextOf([
    input('a', 'String'),
    input('b', '[Genre!]', { default: ['NOVEL'] }),
    input('c', 'Date'),
    input('d', 'MoneyWithNote'),
  ]);
  const start = startForm(context);
  const added = argumentPlaces(context).map((place) => withValue(context, place, start[place.name]!));
  it('gives an empty text, the default, one to fill in or the object’s fields', () => {
    assert.deepEqual(added[0], typed(''));
    assert.deepEqual(listItems(added[1]!).map((item) => item.entry), [{ is: 'value', by: 'person', value: { kind: 'enum', name: 'NOVEL' } }]);
    assert.deepEqual(added[2], { is: 'blank', by: 'person' });
    assert.deepEqual(added[3], { is: 'value', by: 'person', value: { kind: 'object', fields: { amount: blank, note: leftOut } } });
  });
});

describe('the items of a list', () => {
  const context = contextOf([input('tags', '[String!]!')]);
  const [place] = argumentPlaces(context);
  const keys = (entry: FormEntry) => listItems(entry).map((item) => item.key);
  it('are added, moved and removed, their keys staying theirs', () => {
    let list = startForm(context)['tags']!;
    for (let i = 0; i < 3; i++) list = withItemAdded(context, place!, list);
    assert.deepEqual(keys(list), ['n0', 'n1', 'n2']);
    assert.deepEqual(keys(withItemPlaced(list, 'n2', 1)), ['n0', 'n2', 'n1']);
    assert.equal(withItemPlaced(list, 'n0', 0), list);
    assert.deepEqual(keys(withItemAdded(context, place!, withItemRemoved(list, 'n0'))), ['n1', 'n2', 'n3']);
  });
});

describe('stepping a number', () => {
  it('is exact however long it is, and keeps the decimals', () => {
    const cases: [string, 1 | -1, string, string | null][] = [
      ['', 1, 'Int', '1'],
      ['', -1, 'Decimal', '-1'],
      ['12345678901234567890.10', 1, 'Decimal', '12345678901234567891.10'],
      ['0.50', -1, 'Decimal', '-0.50'],
      ['-0.25', 1, 'Decimal', '0.75'],
      ['0.0', -1, 'Float', '-1.0'],
      ['2147483647', 1, 'Int', null],
      ['-2147483648', -1, 'Int', null],
      ['1.5', 1, 'Int', null],
      ['1e5', 1, 'Float', null],
      ['abc', 1, 'Int', null],
    ];
    for (const [from, by, type, to] of cases) assert.equal(stepNumber(from, by, type), to, `${from} by ${by}`);
  });
});

describe('the control for a type', () => {
  const context = contextOf([input('id', 'ID!'), input('author', 'ID', { refersTo: ofBook('author') }), input('other', 'ID')]);
  it('goes by the type, and by the property for a long text', () => {
    const kinds = ['Int', 'Float', 'Decimal', 'Date', 'DateTime', 'Boolean', 'Genre', 'ID', 'String', 'Cursor', 'ShelfMark', 'MoneyInput'].map(
      (type) => controlFor(context, type, null),
    );
    assert.deepEqual(kinds, ['number', 'number', 'number', 'date', 'date-time', 'boolean', 'enum', 'id', 'text', 'text', 'text', 'object']);
    assert.equal(controlFor(context, 'String', ofBook('blurb')), 'long-text');
    assert.equal(controlFor(context, 'String', ofBook('title')), 'text');
    assert.equal(controlFor(context, 'ShelfMark', ofBook('blurb')), 'text');
  });
  it('knows whose record an ID names', () => {
    const named = contextOf([input('id', 'ID!'), input('author', 'ID'), input('many', '[ID!]!'), input('other', 'ID', { refersTo: ofBook('author') })], {
      recordIds: [
        { entity: 'author', path: ['author'], inList: false },
        { entity: 'shelf', path: ['many'], inList: true },
      ],
    });
    assert.equal(entityOfId(named, ['id']), 'book');
    assert.equal(entityOfId(named, ['author']), 'author');
    assert.equal(entityOfId(named, ['many', 'n0']), 'shelf');
    // Only what the description says counts.
    assert.equal(entityOfId(named, ['other']), null);
  });
});

describe('a default in words', () => {
  it('tells no value, an empty text and an empty list apart', () => {
    const shown = (type: string, value: JsonValue) => {
      const context = contextOf([input('a', type, { default: value })]);
      return defaultText(context, argumentPlaces(context)[0]!);
    };
    assert.equal(shown('String', null), 'no value');
    assert.equal(shown('String', ''), 'an empty text');
    assert.equal(shown('[String!]', []), 'an empty list');
    assert.equal(shown('[Genre!]', ['NOVEL', 'POETRY']), 'NOVEL, POETRY');
    assert.equal(shown('Boolean', false), 'no');
    assert.equal(shown('MoneyInput', { amount: '1.50', currency: 'CAD' }), '(amount 1.50, currency CAD)');
    assert.equal(shown('DateTime', '2026-07-01T12:00:00Z'), '2026-07-01 05:00:00 -07:00');
  });
  it('is null without one', () => {
    const context = contextOf([input('a', 'BookRef!')]);
    assert.equal(defaultText(context, fieldPlaces(context, argumentPlaces(context)[0]!)[1]!), null);
  });
});

describe('line ends', () => {
  it('stay \\r\\n in a text that had them throughout', () => {
    assert.equal(keepLineEnds('a\r\nb', 'a\nb\nc'), 'a\r\nb\r\nc');
    assert.equal(keepLineEnds('a\nb', 'a\nc'), 'a\nc');
    assert.equal(keepLineEnds('a\r\nb\nc', 'a\nb'), 'a\nb');
  });
});
