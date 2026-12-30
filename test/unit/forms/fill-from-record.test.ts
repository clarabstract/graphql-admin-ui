import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AdminInputField } from '../../../src/service/description.ts';
import { emptied } from '../../../src/forms/change-entry.ts';
import { fillFromRecord, type RecordSource } from '../../../src/forms/fill-from-record.ts';
import type { FormContext, FormEntry, FormState } from '../../../src/forms/form-state.ts';
import { listItems, withItemAdded, withItemRemoved } from '../../../src/forms/list-items.ts';
import { argumentPlaces } from '../../../src/forms/places.ts';
import { entryAt, fillId } from '../../../src/forms/record-id.ts';
import { versionOfRecord } from '../../../src/forms/record-version.ts';
import { startForm } from '../../../src/forms/start-form.ts';
import { toVariables } from '../../../src/forms/to-variables.ts';
import { AUTHOR, BOOK, OTHER_BOOK, contextOf, input, ofBook, record, typed, withEntry } from './library-service.ts';

const ID = input('id', 'ID!');
const tied = (name: string, type: string, property: string, more: Partial<AdminInputField> = {}) =>
  input(name, type, { refersTo: ofBook(property), ...more });
const opened = (context: FormContext, id = BOOK): FormState => fillId(context, startForm(context), context.operation.actsOn!.idPath, id, 'record');
const read = (source: RecordSource | null) => ({ read: source, startedFrom: null });
const sent = (context: FormContext, form: FormState) => {
  const result = toVariables(context, form);
  return 'variables' in result ? result.variables : assert.fail(JSON.stringify(result.problems));
};
/** What one tied argument starts as. */
const starts = (field: AdminInputField, value: Parameters<typeof record>[0]) => {
  const context = contextOf([ID, field]);
  const { form, unknown, outOfDate } = fillFromRecord(context, opened(context), read(record(value)));
  return { entry: form[field.name]!, unknown, outOfDate, context, form };
};

describe('starting as the record', () => {
  it('goes by what refers to the same property, never by a name', () => {
    const context = contextOf([ID, tied('newTitle', 'String', 'title'), input('title', 'String'), input('pages', 'Int', { default: 1 })]);
    const { form, unknown } = fillFromRecord(context, opened(context), read(record({ title: 'Dune', pages: 9 })));
    assert.deepEqual(sent(context, form), { id: BOOK, newTitle: 'Dune' });
    assert.deepEqual(unknown, []);
    assert.equal(form['newTitle']!.by, 'record');
  });
  it('sends every kind of value as it was read', () => {
    const context = contextOf([
      ID,
      tied('title', 'String!', 'title'),
      tied('pages', 'Int', 'pages'),
      tied('genre', 'Genre', 'genre'),
      tied('author', 'ID!', 'author'),
      tied('editors', '[ID!]!', 'editors'),
      tied('tags', '[String!]', 'tags'),
      tied('price', 'MoneyInput', 'price'),
      tied('publishedAt', 'DateTime', 'published-at'),
      tied('dueOn', 'Date', 'due-on'),
      tied('lendable', 'Boolean', 'lendable'),
    ]);
    const plain = {
      title: '',
      pages: 0,
      genre: 'POETRY',
      tags: ['b', 'a', ''],
      price: { amount: '0012.500', currency: 'CAD' },
      publishedAt: '2025-11-02T09:30:00.123456789Z',
      dueOn: '2025-01-31',
      lendable: false,
    };
    const { form, unknown, outOfDate } = fillFromRecord(
      context,
      opened(context),
      read(record({ ...plain, author: { id: AUTHOR }, editors: [{ id: AUTHOR }, { id: OTHER_BOOK }] })),
    );
    assert.deepEqual(sent(context, form), { id: BOOK, ...plain, author: AUTHOR, editors: [AUTHOR, OTHER_BOOK] });
    assert.deepEqual([unknown, outOfDate], [[], []]);
  });
  it('puts the current value before a default, null too', () => {
    assert.deepEqual(starts(tied('pages', 'Int', 'pages', { default: 5 }), { pages: null }).entry, { is: 'null', by: 'record' });
    const { context, form } = starts(tied('pages', 'Int!', 'pages', { default: 5 }), { pages: 7 });
    assert.equal(sent(context, form)['pages'], 7);
  });
  it('is blank when the record has null and the value can’t be', () => {
    for (const more of [{}, { default: 5 }]) {
      const { entry, unknown } = starts(tied('pages', 'Int!', 'pages', more), { pages: null });
      assert.deepEqual([entry.is, unknown], ['blank', []]);
    }
  });
  it('doesn’t know a link’s value for anything but an ID', () => {
    const { entry, unknown } = starts(tied('author', 'String', 'author'), { author: { id: AUTHOR } });
    assert.deepEqual([entry, unknown], [{ is: 'left-out', by: 'nobody' }, [['author']]]);
    const list = starts(tied('editors', '[BookRef!]!', 'editors'), { editors: [{ id: AUTHOR }] });
    assert.deepEqual([list.entry.is, list.unknown], ['blank', [['editors']]]);
  });
  it('doesn’t know an enum’s value when no choice has its name', () => {
    assert.deepEqual(starts(tied('genre', 'Genre!', 'genre', { default: 'NOVEL' }), { genre: 'ESSAY' }).unknown, [['genre']]);
  });
  it('matches the fields inside a tied value by name', () => {
    const { entry, unknown } = starts(tied('price', 'MoneyWithNote', 'price'), { price: { amount: '1', currency: 'CAD' } });
    assert.deepEqual(entry, {
      is: 'value',
      by: 'record',
      value: { kind: 'object', fields: { amount: { is: 'value', by: 'record', value: { kind: 'text', text: '1' } }, note: { is: 'left-out', by: 'nobody' } } },
    });
    assert.deepEqual(unknown, [['price', 'note']]);
  });
  it('adds an optional input object when a value in it is tied, and leaves the untied ones', () => {
    const context = contextOf([ID, input('change', 'BookChange'), input('ref', 'BookRef')]);
    const { form } = fillFromRecord(context, opened(context), read(record({ title: 'Dune', price: null })));
    assert.deepEqual(sent(context, form), { id: BOOK, change: { title: 'Dune', price: null } });
  });
  it('never touches the ID, a query, or a form without the ID', () => {
    const args = [tied('id', 'ID!', 'title'), tied('title', 'String', 'title')];
    const context = contextOf(args);
    const source = read(record({ title: 'Dune' }));
    assert.deepEqual(entryAt(fillFromRecord(context, opened(context), source).form, ['id']), entryAt(opened(context), ['id']));
    const query = contextOf(args, { kind: 'query' });
    assert.equal(sent(query, fillFromRecord(query, opened(query), source).form)['title'], undefined);
    const empty = startForm(context);
    assert.equal(fillFromRecord(context, empty, source).form, empty);
  });
});

describe('where the current values come from', () => {
  const context = contextOf([ID, tied('title', 'String', 'title', { default: 'x' }), tied('pages', 'Int!', 'pages'), tied('genre', 'Genre', 'genre')]);
  it('is the record they started from for what the read doesn’t hold, which may be out of date', () => {
    const { form, unknown, outOfDate } = fillFromRecord(context, opened(context), {
      read: record({ pages: 2 }),
      startedFrom: record({ pages: 1, title: 'Old' }),
    });
    assert.deepEqual(sent(context, form), { id: BOOK, title: 'Old', pages: 2 });
    assert.deepEqual([outOfDate, unknown], [[['title']], [['genre']]]);
  });
  it('is nowhere when neither has it: left out or blank, not the default', () => {
    const { form, unknown } = fillFromRecord(context, opened(context), read(null));
    assert.deepEqual([form['title']!.is, form['pages']!.is, form['genre']!.is], ['left-out', 'blank', 'left-out']);
    assert.deepEqual(unknown, [['title'], ['pages'], ['genre']]);
  });
  it('is never another record', () => {
    const other: RecordSource = { typeName: 'Book', value: { id: OTHER_BOOK, title: 'Emma' } };
    assert.equal(fillFromRecord(context, opened(context), { read: other, startedFrom: other }).unknown.length, 3);
    const upper: RecordSource = { typeName: 'Book', value: { id: BOOK.toUpperCase(), title: 'Emma' } };
    assert.equal(fillFromRecord(context, opened(context), read(upper)).unknown.length, 2);
  });
  it('never starts a needed list as empty when its value isn’t known', () => {
    const lists = contextOf([ID, tied('editors', '[ID!]!', 'editors')]);
    const { form } = fillFromRecord(lists, opened(lists), read(null));
    assert.ok('problems' in toVariables(lists, form));
  });
});

describe('reading the record again', () => {
  const context = contextOf([ID, tied('title', 'String', 'title'), tied('pages', 'Int', 'pages'), tied('price', 'MoneyInput', 'price'), tied('tags', '[String!]', 'tags')]);
  const first = fillFromRecord(
    context,
    opened(context),
    read(record({ title: 'Dune', pages: 1, price: { amount: '1', currency: 'CAD' }, tags: ['a', 'b'] })),
  ).form;
  const second = record({ title: 'Emma', pages: 2, price: { amount: '2', currency: 'USD' }, tags: ['c'] });

  it('replaces everything untouched', () => {
    const { form } = fillFromRecord(context, first, read(second));
    assert.deepEqual(sent(context, form), { id: BOOK, title: 'Emma', pages: 2, price: { amount: '2', currency: 'USD' }, tags: ['c'] });
  });
  it('replaces nothing the person entered, changed or emptied', () => {
    const pages = argumentPlaces(context).find((place) => place.name === 'pages')!;
    let form: FormState = { ...first, title: typed('Mine'), pages: emptied(pages, first['pages']!) };
    form = withEntry(form, ['price', 'amount'], typed('5'));
    form = fillFromRecord(context, form, read(second)).form;
    assert.deepEqual(sent(context, form), { id: BOOK, title: 'Mine', pages: null, price: { amount: '5', currency: 'USD' }, tags: ['c'] });
  });
  it('keeps what they entered in an object the record no longer has', () => {
    const form = withEntry(first, ['price', 'amount'], typed('5'));
    const after = fillFromRecord(context, form, read(record({ title: null, pages: null, price: null, tags: null }))).form;
    assert.deepEqual(entryAt(after, ['price', 'amount']), typed('5'));
    assert.equal(entryAt(after, ['price', 'currency'])!.is, 'blank');
  });
  it('keeps a list they changed whole', () => {
    const place = argumentPlaces(context).find((one) => one.name === 'tags')!;
    const tags = withItemAdded(context, place, withItemRemoved(first['tags']!, 'r0'));
    const after = fillFromRecord(context, { ...first, tags }, read(second)).form['tags']!;
    assert.deepEqual(listItems(after).map((item) => item.entry), listItems(tags).map((item) => item.entry));
    // 'b' isn't the record's second tag any more.
    assert.deepEqual(listItems(after).map((item) => item.key), ['x0', 'n0']);
  });
  it('says nothing is out of date or unknown of what the person entered', () => {
    const form: FormState = { ...first, title: typed('Mine'), tags: { is: 'left-out', by: 'person' } };
    const { unknown, outOfDate } = fillFromRecord(context, withEntry(form, ['price', 'amount'], typed('5')), {
      read: null,
      startedFrom: record({ title: 'Dune', price: { amount: '1', currency: 'CAD' } }),
    });
    assert.deepEqual([unknown, outOfDate], [[['pages']], [['price', 'currency']]]);
  });
  it('takes another record’s values, and none of the earlier one’s when there are none', () => {
    const other = fillId(context, first, ['id'], OTHER_BOOK, 'person');
    const { form, unknown } = fillFromRecord(context, other, read(null));
    assert.deepEqual(sent(context, form), { id: OTHER_BOOK });
    assert.equal(unknown.length, 4);
  });
  it('leaves an object the person took out where it is', () => {
    const nested = contextOf([ID, input('change', 'BookChange')]);
    const out: FormEntry = { is: 'left-out', by: 'person' };
    const { form, unknown } = fillFromRecord(nested, { ...opened(nested), change: out }, read(record({ title: 'Dune' })));
    assert.deepEqual([form['change'], unknown], [out, []]);
  });
});

describe('the version of an edit', () => {
  const VERSION = input('expectedVersion', 'Int!');
  const context = contextOf([ID, tied('title', 'String', 'title'), tied('pages', 'Int', 'pages'), VERSION]);
  const held = (title: string, version: number) => record({ title, pages: 9, version });

  it('is that of the read that filled in the rest, and follows the next one', () => {
    const { form, unknown } = fillFromRecord(context, opened(context), { read: held('Dune', 4), startedFrom: held('Old', 3) });
    assert.deepEqual([sent(context, form), unknown], [{ id: BOOK, title: 'Dune', pages: 9, expectedVersion: 4 }, []]);
    assert.equal(form['expectedVersion']!.by, 'record');
    const mine = { ...form, title: typed('Mine') };
    assert.deepEqual(sent(context, fillFromRecord(context, mine, read(held('Dune 2', 5))).form), { id: BOOK, title: 'Mine', pages: 9, expectedVersion: 5 });
  });
  it('is that of the record they started from when a value is from there', () => {
    const startedFrom = held('Old', 3);
    assert.equal(sent(context, fillFromRecord(context, opened(context), { read: null, startedFrom }).form)['expectedVersion'], 3);
    // The read holds the version and one value, not the other.
    const { form, outOfDate } = fillFromRecord(context, opened(context), { read: record({ title: 'Dune', version: 4 }), startedFrom });
    assert.deepEqual([outOfDate, sent(context, form)['expectedVersion']], [[['pages']], 3]);
  });
  it('is blank and not known when nothing holds it', () => {
    const { form, unknown } = fillFromRecord(context, opened(context), read(record({ title: 'Dune', pages: 9 })));
    assert.deepEqual([form['expectedVersion'], unknown], [{ is: 'blank', by: 'nobody' }, [['expectedVersion']]]);
  });
  it('stays as the person entered it', () => {
    const form = { ...opened(context), expectedVersion: typed('2') };
    assert.equal(sent(context, fillFromRecord(context, form, read(held('Dune', 4))).form)['expectedVersion'], 2);
  });
  it('is no matter of the record without an ID that it acts on', () => {
    const several = contextOf([input('ids', '[ID!]!'), input('expectedVersion', '[Int!]!')], { idPath: null });
    assert.equal(versionOfRecord(several), null);
    assert.equal(versionOfRecord(contextOf([ID, tied('title', 'String', 'title')])), null);
  });
});
