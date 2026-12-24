import assert from 'node:assert/strict';
import { test } from 'node:test';
import { operationsByEntity } from '../../../src/records/operations-by-entity.ts';
import { library } from './library-fixture.ts';

test('operations are grouped by what they act on, or else return', () => {
  const groups = operationsByEntity(library).map(({ entity, operations }) => [entity, ...operations.map(({ name }) => name)]);
  assert.deepEqual(groups, [
    ['author', 'author'],
    ['book', 'book', 'renameBook', 'lendBook', 'takeBackBook', 'removeBook'],
    // What it returns has no record in it.
    [null, 'addAuthor'],
  ]);
});
