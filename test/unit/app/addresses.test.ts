import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { operationAddress, recordInAddress } from '../../../src/app/addresses.ts';
import { openedForm } from '../../../src/app/visits/start-visit.ts';
import { entryAt } from '../../../src/forms/record-id.ts';
import { contextOf, input } from '../forms/library-service.ts';

const TENANT = '01j00000000000000000000001';
const ID = '01j00000000000000000000002';
const context = contextOf([input('id', 'ID!'), input('from', 'ID'), input('all', '[ID!]')], {
  recordIds: [
    { entity: 'book', path: ['from'], inList: false },
    { entity: 'book', path: ['all'], inList: true },
  ],
});
const { operation } = context;
const search = (rest: string) => `?tenant=${TENANT}${rest}`;

describe('the record in an address', () => {
  it('goes where the operation acts on it, or in the place named', () => {
    assert.deepEqual(recordInAddress(operation, search(`&record=${ID.toUpperCase()}`)), { id: ID, path: ['id'] });
    assert.deepEqual(recordInAddress(operation, search(`&record=${ID}&place=from`)), { id: ID, path: ['from'] });
  });

  it('is left out where it is no ID or the place is none', () => {
    for (const rest of ['', '&record=x', `&record=${ID}&place=`, `&record=${ID}&place=all`, `&record=${ID}&place=nowhere`, '&place=from']) {
      assert.equal(recordInAddress(operation, search(rest)), null, rest);
    }
    assert.equal(recordInAddress({ ...operation, actsOn: null }, search(`&record=${ID}`)), null);
  });

  it('is read back from the address made for it', () => {
    for (const path of [['id'], ['from']]) {
      const address = operationAddress(operation, TENANT, { id: ID, path });
      assert.deepEqual(recordInAddress(operation, address.slice(address.indexOf('?'))), { id: ID, path });
    }
  });

  it('is the person’s own value in any place but the record’s', () => {
    const by = (path: string[]) => entryAt(openedForm(context, { id: ID, path }), path)?.by;
    assert.equal(by(['id']), 'record');
    // Else reading the record would put its own value in the place of what was picked.
    assert.equal(by(['from']), 'person');
  });
});
