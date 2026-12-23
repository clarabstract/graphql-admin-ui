import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AdminInputField, AdminType } from '../../../src/service/description.ts';
import { followDescription } from '../../../src/forms/follow-description.ts';
import type { FormEntry, FormState } from '../../../src/forms/form-state.ts';
import { startForm } from '../../../src/forms/start-form.ts';
import { TYPES, contextOf, input, typed, withEntry } from './library-service.ts';

const follow = (before: AdminInputField[], after: AdminInputField[], change: (form: FormState) => FormState, types?: readonly AdminType[]) => {
  const old = contextOf(before);
  return followDescription(old, contextOf(after, types ? { types } : {}), change(startForm(old)));
};
const paths = (followed: ReturnType<typeof follow>) => followed.misfits.map(({ path }) => path);
const changeType = (name: string, change: (type: AdminType) => AdminType) => TYPES.map((type) => (type.name === name ? change(type) : type));

describe('when the operation has changed', () => {
  it('says nothing when it hasn’t', () => {
    const form = { a: typed('x') };
    const context = contextOf([input('a', 'String')]);
    assert.deepEqual(followDescription(context, contextOf([input('a', 'String')]), form), { form, changed: false, misfits: [] });
  });
  it('keeps what fits, and starts what is new', () => {
    const followed = follow([input('a', 'String')], [input('b', 'Int!'), input('a', 'String!')], () => ({ a: typed('x') }));
    assert.deepEqual(followed, { form: { b: { is: 'blank', by: 'nobody' }, a: typed('x') }, changed: true, misfits: [] });
  });
  it('names a value that has no place any more, with what it was', () => {
    const followed = follow([input('a', 'String'), input('b', 'String')], [input('b', 'String')], () => ({ a: typed('my words'), b: typed('') }));
    assert.deepEqual(paths(followed), [[]]);
    assert.match(followed.misfits[0]!.message, /\ba\b.*my words/);
  });
  it('names no value left out that has no place any more', () => {
    assert.deepEqual(follow([input('a', 'String')], [], (form) => form).misfits, []);
  });
  it('keeps a text that is now a number, and says it isn’t one', () => {
    const followed = follow([input('a', 'String')], [input('a', 'Int')], () => ({ a: typed('ten') }));
    assert.deepEqual(followed.form['a'], typed('ten'));
    assert.deepEqual(paths(followed), [['a']]);
  });
  it('names one left out or without a value that has to be there now', () => {
    const none: FormEntry = { is: 'null', by: 'person' };
    const followed = follow([input('a', 'String'), input('b', 'String')], [input('a', 'String!'), input('b', 'String!')], (form) => ({ ...form, b: none }));
    assert.deepEqual(paths(followed), [['a'], ['b']]);
    assert.equal(followed.form['b']!.is, 'blank');
  });
  it('sees a change in a type below, and names the field', () => {
    const types = changeType('BookRef', (type) => (type.kind === 'input' ? { ...type, fields: [input('id', 'ID!'), input('because', 'String')] } : type));
    const followed = follow([input('ref', 'BookRef!')], [input('ref', 'BookRef!')], (form) => withEntry(form, ['ref', 'why'], typed('so')), types);
    assert.equal(followed.changed, true);
    assert.deepEqual(paths(followed), [['ref']]);
    assert.match(followed.misfits[0]!.message, /why.*so/);
  });
  it('names a choice that is gone, and keeps showing it', () => {
    const types = changeType('Genre', (type) => (type.kind === 'enum' ? { ...type, values: type.values.slice(0, 1) } : type));
    const poetry: FormEntry = { is: 'value', by: 'person', value: { kind: 'enum', name: 'POETRY' } };
    const followed = follow([input('a', 'Genre')], [input('a', 'Genre')], () => ({ a: poetry }), types);
    assert.deepEqual(followed.form['a'], poetry);
    assert.deepEqual(paths(followed), [['a']]);
  });
  it('goes through the items of a list, and refuses one where there was a single value', () => {
    const list: FormEntry = { is: 'value', by: 'person', value: { kind: 'list', items: [{ key: 'n0', entry: typed('1') }, { key: 'n1', entry: typed('x') }] } };
    const followed = follow([input('a', '[String!]')], [input('a', '[Int!]')], () => ({ a: list }));
    assert.deepEqual([followed.form['a'], paths(followed)], [list, [['a', 'n1']]]);
    assert.deepEqual(paths(follow([input('a', 'String')], [input('a', '[String!]')], () => ({ a: typed('x') }))), [['a']]);
  });
  it('keeps a needed list blank that was blank', () => {
    const blank: FormEntry = { is: 'blank', by: 'nobody' };
    const followed = follow([input('a', '[String!]!')], [input('a', '[String!]!'), input('b', 'Int')], () => ({ a: blank }));
    assert.deepEqual(followed.form['a'], blank);
  });
});
