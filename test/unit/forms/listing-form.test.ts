import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FormEntry, FormState } from '../../../src/forms/form-state.ts';
import { openingVariables, startListing, takesValues, withCleared } from '../../../src/forms/listing-form.ts';
import { toVariables } from '../../../src/forms/to-variables.ts';
import { contextOf, input } from './library-service.ts';

const listing = (...args: Parameters<typeof input>[]) => contextOf(args.map((one) => input(...one)), { kind: 'query', idPath: null });
const typed = (text: string): FormEntry => ({ is: 'value', by: 'person', value: { kind: 'text', text } });

describe('what is entered beside a list to pick from', () => {
  it('sends a page size only where the query needs one', () => {
    const optional = listing(['first', 'Int'], ['after', 'Cursor']);
    assert.deepEqual(openingVariables(optional, startListing(optional)), {});
    const defaulted = listing(['first', 'Int!', { default: 10 }], ['after', 'Cursor']);
    assert.deepEqual(openingVariables(defaulted, startListing(defaulted)), {});
    const needed = listing(['first', 'Int!'], ['after', 'Cursor']);
    assert.deepEqual(openingVariables(needed, startListing(needed)), { first: 50 });
    assert.equal(takesValues(needed), false);
  });

  it('lists nothing before a needed value is there', () => {
    const context = listing(['first', 'Int'], ['after', 'Cursor'], ['name', 'String!']);
    assert.equal(takesValues(context), true);
    assert.equal(openingVariables(context, startListing(context)), null);
    assert.deepEqual(openingVariables(context, { ...startListing(context), name: typed('a') }), { name: 'a' });
  });

  it('leaves out a text that was cleared, and sends an empty one asked for', () => {
    const context = listing(['after', 'Cursor'], ['name', 'String'], ['must', 'String!']);
    const start = startListing(context);
    const filled: FormState = { ...start, name: typed('a'), must: typed('b') };
    const cleared = withCleared(context, filled, { ...filled, name: typed(''), must: typed('') });
    assert.equal(cleared['name']!.is, 'left-out');
    assert.equal(cleared['must']!.is, 'blank');
    const onPurpose = withCleared(context, start, { ...start, name: typed(''), must: typed('') });
    assert.deepEqual(toVariables(context, onPurpose), { variables: { name: '', must: '' } });
  });
});
