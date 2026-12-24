import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { withValue } from '../../../src/forms/change-entry.ts';
import { enteredValues, putBackEntered } from '../../../src/forms/entered-values.ts';
import { fillFromRecord } from '../../../src/forms/fill-from-record.ts';
import type { FormContext, FormState } from '../../../src/forms/form-state.ts';
import { withItemAdded, withItemPlaced, withItemRemoved } from '../../../src/forms/list-items.ts';
import { argumentPlaces } from '../../../src/forms/places.ts';
import { fillId, recordIdIn } from '../../../src/forms/record-id.ts';
import { startForm } from '../../../src/forms/start-form.ts';
import { toVariables } from '../../../src/forms/to-variables.ts';
import { BOOK, contextOf, input, ofBook, record, typed, withEntry } from './library-service.ts';

const context = contextOf([
  input('id', 'ID!'),
  input('title', 'String', { refersTo: ofBook('title') }),
  input('price', 'MoneyInput', { refersTo: ofBook('price') }),
  input('tags', '[String!]', { refersTo: ofBook('tags') }),
  input('note', 'String'),
  input('at', 'DateTime'),
  input('ref', 'BookRef'),
]);
const SECRET = { title: 'secret title', price: { amount: '77.77', currency: 'SECRETS' }, tags: ['secret a', 'secret b', 'secret c'] };
const opened = (value: Parameters<typeof record>[0]) =>
  fillFromRecord(context, fillId(context, startForm(context), ['id'], BOOK, 'nobody'), { read: record(value), startedFrom: null }).form;
const place = (name: string) => argumentPlaces(context).find((one) => one.name === name)!;
/** Through storage as text, and over the record read again. */
const comeBack = (form: FormState, value: Parameters<typeof record>[0] = SECRET, into: FormContext = context) => {
  const stored = JSON.stringify(enteredValues(form));
  assert.ok(!/secret/i.test(stored) && !stored.includes('77.77'), stored);
  return putBackEntered(into, opened(value), JSON.parse(stored));
};

describe('what is kept for the trip to the issuer', () => {
  it('is nothing of a form the person left alone', () => assert.deepEqual(enteredValues(opened(SECRET)), {}));
  it('brings back a form that is the same when the record is', () => {
    let form = opened(SECRET);
    const tags = withItemPlaced(withItemAdded(context, place('tags'), withItemRemoved(form['tags']!, 'r1')), 'n0', 0);
    form = { ...form, tags, title: { is: 'null', by: 'person', wasRecord: true }, note: typed(''), ref: withValue(context, place('ref'), form['ref']!) };
    form = withEntry(form, ['tags', 'n0'], typed('mine'));
    form = withEntry(form, ['price', 'amount'], { ...typed('5'), wasRecord: true });
    form = withEntry(form, ['ref', 'id'], typed(BOOK));
    form = { ...form, at: { is: 'value', by: 'person', value: { kind: 'date-time', date: '2025-11-02', time: '01:30', offset: '-08:00', asRead: null } } };
    const back = comeBack(form);
    assert.deepEqual(back.form, form);
    assert.deepEqual([back.toCheck, back.misfits], [[['tags']], []]);
    assert.ok('variables' in toVariables(context, back.form));
  });
  it('takes everything left alone from the record as it is now', () => {
    const form = withEntry(opened(SECRET), ['price', 'amount'], typed('5'));
    const back = comeBack(form, { title: 'New', price: { amount: '9', currency: 'EUR' }, tags: [] });
    assert.deepEqual(toVariables(context, back.form), { variables: { id: BOOK, title: 'New', price: { amount: '5', currency: 'EUR' }, tags: [] } });
  });
  it('brings back an object only something in was changed in, also when the record has none now', () => {
    const back = comeBack(withEntry(opened(SECRET), ['price', 'amount'], typed('5')), { ...SECRET, price: null });
    assert.ok('problems' in toVariables(context, back.form));
    assert.deepEqual(back.misfits, []);
  });
  it('gives the ID typed before the record is read', () => {
    const form = fillId(context, startForm(context), ['id'], BOOK, 'person');
    assert.equal(recordIdIn(context, putBackEntered(context, startForm(context), enteredValues(form)).form), BOOK);
  });
});

describe('a list the person changed', () => {
  it('that only had an item changed keeps the others as the record has them now', () => {
    const back = comeBack(withEntry(opened(SECRET), ['tags', 'r1'], typed('mine')), { ...SECRET, tags: ['x', 'y', 'z', 'w'] });
    const result = toVariables(context, back.form);
    assert.deepEqual('variables' in result && result.variables['tags'], ['x', 'mine', 'z', 'w']);
    assert.deepEqual(back.toCheck, [['tags']]);
  });
  it('says when an item can’t be found again, and loses nothing typed', () => {
    const form = opened(SECRET);
    const tags = withItemRemoved(form['tags']!, 'r0');
    const back = comeBack(withEntry({ ...form, tags }, ['tags', 'r2'], typed('mine')), { ...SECRET, tags: ['only'] });
    const result = toVariables(context, back.form);
    assert.deepEqual('variables' in result && result.variables['tags'], ['mine']);
    assert.deepEqual(back.misfits.map(({ path }) => path), [['tags']]);
  });
  it('doesn’t take items of an earlier read for the record’s own', () => {
    let form = opened(SECRET);
    form = { ...form, tags: withItemRemoved(form['tags']!, 'r0') };
    form = fillFromRecord(context, form, { read: record({ ...SECRET, tags: ['n', 'e', 'w'] }), startedFrom: null }).form;
    const back = comeBack(form, { ...SECRET, tags: ['n', 'e', 'w'] });
    assert.deepEqual(back.form['tags'], { is: 'value', by: 'person', wasRecord: true, value: { kind: 'list', items: [] } });
    assert.match(back.misfits[0]!.message, /2 items/);
  });
});

describe('putting back into an operation that has changed', () => {
  it('names what no longer fits and keeps the rest', () => {
    const form = { ...opened(SECRET), title: typed('mine'), note: typed('gone'), at: typed('x') };
    const next = contextOf([input('id', 'ID!'), input('title', 'String'), input('at', '[Int!]')]);
    const back = putBackEntered(next, startForm(next), enteredValues(form));
    assert.deepEqual(back.form['title'], typed('mine'));
    assert.deepEqual(back.misfits.map(({ path }) => path), [[], ['at']]);
  });
});
